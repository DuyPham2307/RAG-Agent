import assert from 'node:assert/strict';
import test from 'node:test';
const { POST } = await import('../app/api/chat/route.ts');

test('legacy counseling endpoint is retired', async () => {
 const response = await POST(new Request('https://example.com/api/chat', {method:'POST'}));
 assert.equal(response.status, 410);
 assert.match(response.headers.get('cache-control'), /no-store/);
});
