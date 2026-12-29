import test from 'node:test';
import assert from 'node:assert/strict';
import { zipSync, strToU8 } from 'fflate';
import { extractDocument } from '../lib/knowledge/extract.ts';

function word(value) {
  const xml = `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${value}</w:t></w:r></w:p></w:body></w:document>`;
  return new File([zipSync({ 'word/document.xml': strToU8(xml) })], 'test.docx', { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
}

test('Word XML entities, Unicode and bounds', async () => {
  assert.equal(await extractDocument(word('Ye\u0302n   &amp; vui')), 'Yên & vui');
  for (const value of [' ', '<', 'a'.repeat(1000001)]) await assert.rejects(extractDocument(word(value)));
});

test('reject wrong type, invalid files and oversized input', async () => {
  for (const file of [new File(['bad'], 'a.pdf', { type: 'text/plain' }), new File(['bad'], 'a.docx'), new File([new Uint8Array(10485761)], 'a.pdf', { type: 'application/pdf' })]) await assert.rejects(extractDocument(file));
});

function pdf(content) {
  let data = '%PDF-1.4\n';
  let refs = '0000000000 65535 f \n';
  const objects = ['/Type /Catalog /Pages 2 0 R', '/Type /Pages /Kids [3 0 R] /Count 1', '/Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << /Font << /F 4 0 R >> >> /Contents 5 0 R', '/Type /Font /Subtype /Type1 /BaseFont /Helvetica', `/Length ${content.length}`];
  objects.forEach((obj, i) => {
    refs += String(data.length).padStart(10, '0') + ' 00000 n \n';
    data += `${i + 1} 0 obj\n<< ${obj} >>\n` + (i === 4 ? `stream\n${content}\nendstream\n` : '') + 'endobj\n';
  });
  data += `xref\n0 6\n${refs}trailer\n<< /Root 1 0 R /Size 6 >>\nstartxref\n${data.length}\n%%EOF`;
  return new File([data], 'test.pdf', { type: 'application/pdf' });
}

test('PDF text layer required', async () => {
  assert.equal(await extractDocument(pdf('BT /F 12 Tf 10 100 Td (Hello) Tj ET')), 'Hello');
  await assert.rejects(extractDocument(pdf('0 0 100 100 re f')), /OCR/);
});
