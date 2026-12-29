import test from 'node:test';
import assert from 'node:assert/strict';
import * as pipeline from '../lib/chat/pipeline.ts';

test('pipeline exports expert RAG service functions, no legacy safety keyword gate', () => {
  assert.equal('safety' in pipeline,false);
  // HTTP authorization stays in the route adapter; retrieval is private to answer().
  assert.equal(typeof pipeline.answer,'function');
  assert.equal(typeof pipeline.missing,'function');
});

test('missing describes only the searched scope', () => {
  assert.doesNotMatch(pipeline.missing(false,false), /hồ sơ/);
  assert.doesNotMatch(pipeline.missing(true,false), /tài liệu/);
  assert.match(pipeline.missing(true,true), /hồ sơ.*tài liệu/);
});
