import { Unzip, UnzipInflate } from 'fflate';
import { SaxesParser } from 'saxes';
import { getResolvedPDFJS } from 'unpdf';

const MAX_BYTES = 10 * 1024 * 1024;
const MAX_TEXT = 1_000_000;
const MAX_XML = 8 * 1024 * 1024;
const MAX_PAGES = 500;
const WORD_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

class DocumentError extends Error {}

function collector() {
  const parts: string[] = [];
  let size = 0;
  return {
    add(value: string) {
      size += value.length;
      if (size > MAX_TEXT) throw new DocumentError('Document has too much text. Split it into smaller files.');
      if (value) parts.push(value);
    },
    text: () => parts.join(''),
  };
}

async function pdfText(data: Uint8Array) {
  if (new TextDecoder().decode(data.subarray(0, 5)) !== '%PDF-') throw new Error('Invalid PDF signature');
  const { getDocument } = await getResolvedPDFJS();
  const task = getDocument({ data, stopAtErrors: true, useSystemFonts: false, disableFontFace: true });
  const timeout = setTimeout(() => { void task.destroy().catch(() => {}); }, 15_000);
  try {
    const pdf = await task.promise;
    if (pdf.numPages > MAX_PAGES) throw new DocumentError('PDF exceeds 500 pages. Split it into smaller files.');
    const out = collector();
    let hasText = false;
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      if (i > 1) out.add('\n\n');
      for await (const { items } of page.streamTextContent()) {
        for (const item of items) {
          if (!('str' in item)) continue;
          out.add(item.str);
          if (item.hasEOL) out.add('\n');
          if (item.str.trim()) hasText = true;
        }
      }
      page.cleanup();
    }
    if (!hasText) throw new DocumentError('PDF has no readable text layer. OCR is not supported; upload a text-based PDF or DOCX.');
    return out.text();
  } finally {
    clearTimeout(timeout);
    await task.destroy();
  }
}

function wordText(data: Uint8Array) {
  const out = collector();
  const parser = new SaxesParser({ xmlns: true });
  const isWord = (uri: string) => uri === 'http://schemas.openxmlformats.org/wordprocessingml/2006/main' || uri === 'http://purl.oclc.org/ooxml/wordprocessingml/main';
  let depth = 0, body = 0, text = 0;
  parser.on('doctype', () => { throw new Error('Unexpected XML doctype'); });
  parser.on('opentag', tag => {
    depth++;
    if (depth === 1 && (!isWord(tag.uri) || tag.local !== 'document')) throw new Error('Invalid Word root');
    if (!isWord(tag.uri)) return;
    if (depth === 2 && tag.local === 'body') body = depth;
    if (!body) return;
    if (tag.local === 't') text = depth;
    if (tag.local === 'tab') out.add(' ');
    if (tag.local === 'br' || tag.local === 'cr') out.add('\n');
  });
  parser.on('text', value => { if (text === depth) out.add(value); });
  parser.on('closetag', tag => {
    if (body && isWord(tag.uri) && tag.local === 'p') out.add('\n\n');
    if (text === depth) text = 0;
    if (body === depth) body = 0;
    depth--;
  });
  let found = false, done = false, size = 0;
  const unzip = new Unzip(file => {
    if (file.name !== 'word/document.xml') return;
    if (found) throw new Error('Duplicate Word body');
    found = true;
    const decoder = new TextDecoder('utf-8', { fatal: true });
    file.ondata = (error, bytes, final) => {
      if (error) throw error;
      size += bytes.length;
      if (size > MAX_XML) throw new DocumentError('DOCX contents exceed extraction limits. Split the document.');
      parser.write(decoder.decode(bytes, { stream: !final }));
      if (final) { parser.close(); done = true; }
    };
    file.start();
  });
  unzip.register(UnzipInflate);
  // Feed small compressed blocks; never inflate unrelated ZIP entries.
  for (let i = 0; i < data.length; i += 1024) unzip.push(data.subarray(i, i + 1024), i + 1024 >= data.length);
  if (!done) throw new Error('Missing Word body');
  return out.text();
}

export async function extractDocument(file: File): Promise<string> {
  const name = file.name.toLowerCase();
  const pdf = name.endsWith('.pdf');
  if ((!pdf && !name.endsWith('.docx')) || (file.type && file.type !== (pdf ? 'application/pdf' : WORD_MIME))) {
    throw new DocumentError('Upload a text-based PDF or DOCX with a matching file type.');
  }
  if (!file.size || file.size > MAX_BYTES) throw new DocumentError('Upload a non-empty file no larger than 10 MiB.');
  try {
    const data = new Uint8Array(await file.arrayBuffer());
    const text = (pdf ? await pdfText(data) : wordText(data)).normalize('NFC')
      .replace(/\r\n?/g, '\n').replace(/[^\S\r\n\v\f\u2028\u2029]+/gu, ' ').replace(/^ +| +$/gm, '').trim();
    if (!text) throw new DocumentError('Document contains no readable text.');
    if (text.length > MAX_TEXT) throw new DocumentError('Document has too much text. Split it into smaller files.');
    return text;
  } catch (error) {
    if (error instanceof DocumentError) throw error;
    throw new DocumentError(`Could not read ${pdf ? 'PDF' : 'DOCX'}. Re-export a valid, unencrypted file and try again.`);
  }
}
