import { embeddingRequest } from '../lib/chat/embedding.mjs';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

function prepare(input) {
  if (!input || typeof input !== 'object') throw new Error('Expected a JSON object');
  const url = new URL(input.url);
  if (url.protocol !== 'https:' || url.username || url.password || url.hash) throw new Error('Only clean HTTPS source URLs are accepted');
  for (const key of ['title', 'author']) if (typeof input[key] !== 'string' || !input[key].trim()) throw new Error(`Missing ${key}`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.published) || Number.isNaN(Date.parse(input.published))) throw new Error('Invalid publication date');
  if (!Array.isArray(input.chunks) || !input.chunks.length || input.chunks.length > 64 || input.chunks.some(x => typeof x !== 'string' || x.trim().length < 10 || x.length > 2400)) throw new Error('Invalid chunks');
  return {
    url: url.href, title: input.title.trim(), author: input.author.trim(), published: input.published,
    digest: createHash('sha256').update(JSON.stringify(input.chunks)).digest('hex'),
    chunks: input.chunks.map((body, i) => ({ body: body.trim(), ordinal: i + 1 }))
  };
}

async function main(file) {
  const data = prepare(JSON.parse(await readFile(file, 'utf8')));
  const key = process.env.SUPABASE_SECRET_KEY, endpoint = process.env.SUPABASE_URL;
  if (!key?.startsWith('sb_secret_') || !endpoint) throw new Error('SUPABASE_URL and SUPABASE_SECRET_KEY are required');

  // Kiểm tra xem digest này đã tồn tại chưa để tránh tốn quota OpenAI
  const checkUrl = new URL(`${endpoint}/rest/v1/document_versions`);
  checkUrl.searchParams.set('digest', `eq.${data.digest}`);
  checkUrl.searchParams.set('select', 'id,status,documents!inner(url)');
  checkUrl.searchParams.set('documents.url', `eq.${data.url}`);
  const check = await fetch(checkUrl, { headers: { apikey: key } });
  if (!check.ok) throw new Error(`Supabase duplicate check failed (${check.status})`);
  {
    const existing = await check.json();
    if (existing.length > 0) {
      console.log(`Document version already exists (${existing[0].status}). Skipping embedding.`);
      return;
    }
  }

  const { url, headers, body } = embeddingRequest(data.chunks.map(c => c.body));
  const result = await fetch(url, { method: 'POST', redirect: 'error', headers, body, signal: AbortSignal.timeout(30000) });
  if (!result.ok) throw new Error(`Embedding failed (${result.status})`);
  const { data: vectors } = await result.json();
  const byIndex = new Map(vectors.map(v => [v.index, v.embedding]));
  const items = data.chunks.map(({ body }, index) => {
    const embedding = byIndex.get(index);
    if (!Array.isArray(embedding) || embedding.length !== 1536 || !embedding.every(Number.isFinite)) throw new Error('Invalid embedding');
    return { body, embedding };
  });
  const response = await fetch(`${endpoint}/rest/v1/rpc/stage_evidence`, { method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(30000), body: JSON.stringify({ doc: { ...data, chunks: undefined }, items }) });
  if (!response.ok) throw new Error(`Supabase ingestion failed (${response.status})`);
  console.log('Evidence staged pending expert review.');
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv[2]).catch(error => { console.error(error.message); process.exitCode = 1; });
export { prepare };