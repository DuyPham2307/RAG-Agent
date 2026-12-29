import { embeddingRequest } from '../chat/embedding.mjs';

async function azure(input: string[]) {
  if (!process.env.AZURE_OPENAI_ENDPOINT?.trim()) throw new Error('Azure required');
  const {url,...options} = embeddingRequest(input);
  const response = await fetch(url,{...options,method:'POST',redirect:'error',signal:AbortSignal.timeout(30000)});
  if (!response.ok) throw new Error('Embedding failed');
  return (await response.json()).data;
}

export async function patientChunks(note: string, attachment: string | null, embed = azure) {
  const chunks: {source:string,body:string,embedding?:number[]}[] = [];
  for (const [source,text] of Object.entries({note,attachment})) {
    for (const body of text?.match(/.{1,1500}/gsu) ?? []) {
      if (body.trim()) chunks.push({source,body});
    }
  }
  for (let i=0;i<chunks.length;i+=32) {
    const batch = chunks.slice(i,i+32);
    const data = await embed(batch.map(c => c.body));
    if (!Array.isArray(data) || data.length !== batch.length) throw new Error('Incomplete embeddings');
    for (const {index,embedding} of data) {
      if (!Number.isInteger(index) || !batch[index] || batch[index].embedding || !Array.isArray(embedding) || embedding.length !== 1536 || !embedding.every(n => Number.isFinite(n) && Number.isFinite(Math.fround(n))) || !embedding.some(n => Math.fround(n)!==0)) throw new Error('Invalid embedding');
      batch[index].embedding = embedding;
    }
  }
  return chunks;
}
