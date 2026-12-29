export function embeddingRequest(input, env = process.env) {
  const { AZURE_OPENAI_ENDPOINT: endpoint, AZURE_OPENAI_KEY: key,
    AZURE_OPENAI_EMBEDDING_DEPLOYMENT: deployment } = env;
  const headers = new Headers({ 'Content-Type': 'application/json' });
  let url = 'https://api.openai.com/v1/embeddings';
  let model = 'text-embedding-3-small';
  if (endpoint || key || deployment) {
    if (!endpoint?.trim() || !key?.trim() || !deployment?.trim()) throw new Error('Azure embedding configuration is incomplete');
    const base = new URL(endpoint.trim());
    if (base.protocol !== 'https:' || base.username || base.password || base.search || base.hash ||
      !/\.(openai|services\.ai)\.azure\.com$/.test(base.hostname) || !/^\/(?:openai\/v1\/?|)?$/.test(base.pathname)) {
      throw new Error('Invalid Azure OpenAI v1 endpoint');
    }
    url = `${base.origin}/openai/v1/embeddings`;
    headers.set('api-key', key.trim());
    model = deployment.trim();
  } else {
    if (!env.OPENAI_API_KEY?.trim()) throw new Error('OPENAI_API_KEY is required');
    headers.set('Authorization', `Bearer ${env.OPENAI_API_KEY.trim()}`);
  }
  return { url, headers, body: JSON.stringify({ model, input }) };
}
