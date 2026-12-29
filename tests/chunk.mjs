import test from 'node:test';
import assert from 'node:assert/strict';
import { chunkDocument } from '../lib/knowledge/chunk.ts';

test('exact UTF16 slices, bounded same-section context', () => {
  const text = '# Một\r\n' + '🙂'.repeat(3500) + '\n# Hai\nEnd';
  const result = chunkDocument(text);
  assert.deepEqual(result, chunkDocument(text));
  assert.equal(result.text, text);
  assert.equal(result.chunks.map(c => c.body).join(''), text);
  let offset = 0;
  for (const [i,c] of result.chunks.entries()) {
    assert.equal(c.ordinal, i);
    assert.equal(c.start, offset);
    assert.equal(c.body, text.slice(offset, c.end));
    assert.ok(c.body.isWellFormed() && c.body.length <= 2400 && c.body.length);
    assert.ok(c.input.isWellFormed() && c.input.endsWith(c.body));
    offset = c.end;
  }
  assert.equal(result.chunks[1].input, 'Một\n' + '🙂'.repeat(100) + result.chunks[1].body);
  assert.equal(result.chunks.at(-1).input, '# Hai\nEnd');
});

test('overlap skips a split emoji rather than exceeding 200 UTF16 units', () => {
  const {chunks} = chunkDocument('a'.repeat(999) + '🙂' + 'b'.repeat(1600));
  assert.equal(chunks[1].input, 'b'.repeat(199) + chunks[1].body);
});

test('prefer nearby sentence break', () => {
  const first = 'a'.repeat(1150) + '! ';
  assert.equal(chunkDocument(first + 'b'.repeat(1800)).chunks[0].body, first);
});
