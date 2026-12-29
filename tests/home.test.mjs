import test from 'node:test';
import assert from 'node:assert/strict';
test('expert workspace homepage is Vietnamese and links to public help', async () => {
 const url = process.env.TEST_URL ?? 'http://localhost:3000';
 const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
 assert.equal(response.status, 200, `Start An Yên at ${url} before running HTTP tests`);
 const html = await response.text();
 assert.match(html, /lang="vi"/);
 assert.match(html, /Tra cứu tri thức/);
 assert.match(html, /href="\/tro-giup"/);
});
