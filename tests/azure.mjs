import test from 'node:test';
import assert from 'node:assert/strict';
import * as api from '../lib/chat/embedding.mjs';
test('Azure embedding uses deployment and dedicated key; partial config never falls back',()=>{
 const env={AZURE_OPENAI_ENDPOINT:'https://test.services.ai.azure.com/openai/v1/',AZURE_OPENAI_KEY:'fixture',AZURE_OPENAI_EMBEDDING_DEPLOYMENT:'custom'};
 const r=api.embeddingRequest(['text'],env);
 assert.equal(r.url,'https://test.services.ai.azure.com/openai/v1/embeddings');
 assert.equal(r.headers.get('api-key'),'fixture');
 assert.equal(r.headers.has('Authorization'),false);
 assert.deepEqual(JSON.parse(r.body),{model:'custom',input:['text']});
 assert.throws(()=>api.embeddingRequest('text',{...env,AZURE_OPENAI_KEY:'',OPENAI_API_KEY:'other'}),/incomplete/);
 assert.throws(()=>api.embeddingRequest('text',{...env,AZURE_OPENAI_ENDPOINT:'https://example.org'}),/Invalid/);
});
