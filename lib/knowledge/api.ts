import { createHash } from 'node:crypto';
import { requireKnowledgeAdmin } from '@/lib/knowledge/admin';
import { getAdminClient } from '@/lib/supabase/server';
import { chunkDocument } from '@/lib/knowledge/chunk';
import { embeddingRequest } from '@/lib/chat/embedding.mjs';

export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}
export const json = (body: object, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
export const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
export const sha = (value: string | ArrayBuffer) => createHash('sha256').update(typeof value === 'string' ? value : Buffer.from(value)).digest('hex');

export async function adminRequest(req: Request, handler: (actor: string) => Promise<Response>) {
  try {
    const user = await requireKnowledgeAdmin();
    if (!user) throw new ApiError(403, 'Admin access required.');
    if (req.method === 'POST') {
      const site = process.env.SITE_URL;
      if (!site) throw new ApiError(503, 'Site is not configured.');
      if (req.headers.get('origin') !== new URL(site).origin) throw new ApiError(403, 'Invalid request origin.');
    }
    return await handler(user.id);
  } catch (error) {
    return error instanceof ApiError ? json({ error: error.message }, error.status) : json({ error: 'Knowledge request failed.' }, 500);
  }
}

export async function boundedBody(req: Request, limit: number) {
  if (Number(req.headers.get('content-length')) > limit) throw new ApiError(413, 'Request is too large.');
  if (!req.body) throw new ApiError(400, 'Request body is required.');
  const reader = req.body.getReader();
  const parts: ArrayBuffer[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        void reader.cancel().catch(() => {});
        throw new ApiError(413, 'Request is too large.');
      }
      parts.push(Uint8Array.from(value).buffer);
    }
  } finally { reader.releaseLock(); }
  return new Response(new Blob(parts), { headers: { 'content-type': req.headers.get('content-type') ?? '' } });
}

export function metadata(get: (key: string) => unknown) {
  function field(key: string, max: number, required = false) {
    const value = get(key);
    if (!required && (value == null || (typeof value === "string" && !value.trim()))) return "";
    if (typeof value !== 'string' || !value.trim() || value.length > max || /[\u0000-\u001f\u007f]/.test(value)) throw new ApiError(400, `Invalid ${key}.`);
    return value.trim().normalize('NFC');
  }
  return {url: sourceUrl(get('url')), title: field('title', 512, true), author: field('author', 512), topic: field('topic', 256, true)};
}

export function sourceUrl(value: unknown) {
  if (value == null || (typeof value === 'string' && !value.trim())) return '';
  if (typeof value !== 'string' || value.length > 2048 || /[\u0000-\u001f\u007f]/.test(value)) throw new ApiError(400, 'Invalid url.');
  let url = value.trim().normalize('NFC');
  if (url) try {
    if (!/^https:\/\/[^\s@\\]+$/u.test(url)) throw new Error();
    const parsed = new URL(url);
    if (!parsed.hostname || parsed.username || parsed.password) throw new Error();
    url = parsed.href;
  } catch { throw new ApiError(400, 'Use a valid HTTPS source URL.'); }
  return url;
}

export function preparedChunks(text: string) {
  if (!text.trim() || text.includes('\0') || /[\uD800-\uDFFF]/u.test(text)) throw new ApiError(422, 'Document contains no valid readable text.');
  const { chunks } = chunkDocument(text);
  if (!chunks.length || chunks.length > 64) throw new ApiError(422, 'Split the document into smaller files (maximum 64 chunks).');
  let end = 0;
  for (const [i, chunk] of chunks.entries()) {
    if (chunk.ordinal !== i || chunk.start !== end || chunk.end <= end || chunk.end > text.length || chunk.body !== text.slice(end, chunk.end) || chunk.body.length > 2400 || Array.from(chunk.body).length < 10) throw new ApiError(422, 'Document cannot be split into valid chunks.');
    end = chunk.end;
  }
  if (end !== text.length) throw new ApiError(422, 'Document chunk coverage is incomplete.');
  return chunks;
}

async function embeddings(input: string[]) {
  const { AZURE_OPENAI_ENDPOINT, AZURE_OPENAI_KEY, AZURE_OPENAI_EMBEDDING_DEPLOYMENT } = process.env;
  if (![AZURE_OPENAI_ENDPOINT, AZURE_OPENAI_KEY, AZURE_OPENAI_EMBEDDING_DEPLOYMENT].every(value => value?.trim())) throw new ApiError(503, 'Azure embeddings are not configured.');
  try {
    const {url, ...options} = embeddingRequest(input);
    const response = await fetch(url, {...options, method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30_000)});
    if (!response.ok) throw new Error();
    const {data} = await response.json();
    if (!Array.isArray(data) || data.length !== input.length) throw new Error();
    const vectors: number[][] = [];
    for (const item of data) {
      const {index, embedding} = item;
      if (!Number.isInteger(index) || index < 0 || index >= input.length || vectors[index] || !Array.isArray(embedding) || embedding.length !== 1536 || !embedding.every(value => Number.isFinite(value) && Number.isFinite(Math.fround(value)))) throw new Error();
      vectors[index] = embedding;
    }
    return vectors;
  } catch { throw new ApiError(502, 'Could not generate Azure embeddings.'); }
}

export async function stage(actor: string, details: ReturnType<typeof metadata>, text: string, chunks: ReturnType<typeof preparedChunks>, documentId?: string, original?: File) {
  const digest = sha(JSON.stringify([details.url || details.title, text]));
  const vectors = await embeddings(chunks.map(chunk => chunk.input));
  const db = getAdminClient();
  const payload = {...details, documentId, text, digest, actor, chunks: chunks.map(({body, ordinal, start, end, section}, i) => ({body, ordinal, start, end, section, embedding: vectors[i]}))};
  const {data, error} = original
    ? await db.rpc("stage_admin_original", {payload, filename: original.name, original_base64: Buffer.from(await original.arrayBuffer()).toString("base64")})
    : await db.rpc("stage_admin_evidence", {payload});
  if (error?.code === '23505') throw new ApiError(409, 'This source text already exists. No version was added.');
  if (error || typeof data !== 'string') {
    const code = error?.code;
    const diagnostic = typeof code === 'string' && /^(?:[0-9A-Z]{5}|PGRST\d{3})$/.test(code) ? code : 'NO_DB_CODE';
    console.error('[knowledge-stage]', { rpc: original ? 'stage_admin_original' : 'stage_admin_evidence', code: diagnostic });
    throw new ApiError(502, `Could not stage the pending version. Check the library before retrying. (${diagnostic})`);
  }
  return json({versionId: data, status: 'pending'}, 201);
}
