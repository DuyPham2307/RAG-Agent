export function generationReady(env = process.env) {
  try { generationRequest({ instructions: '', input: '', schema: {} }, env); return true; } catch { return false; }
}

export function generationRequest(input, env = process.env) {
  const base = env.LLM_BASE_URL, key = env.LLM_API_KEY, model = env.LLM_MODEL;
  if (!base?.trim() || !key?.trim() || !model?.trim()) throw new Error('LLM_BASE_URL, LLM_API_KEY and LLM_MODEL are required');
  const url = new URL(base.trim());
  if (url.username || url.password || url.search || url.hash || !(url.protocol === 'https:' || url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) throw new Error('Invalid LLM endpoint');
  return {
    url: `${url.href.replace(/\/+$/, '')}/chat/completions`, headers: { Authorization: `Bearer ${key.trim()}`, 'Content-Type': 'application/json' }, body: JSON.stringify({
      model: model.trim(), messages: [{
        role: 'system', content: `${input.instructions}
Return only a JSON object matching this schema: ${JSON.stringify(input.schema)}`
      }, { role: 'user', content: input.input }], stream: false, response_format: { type: 'json_object' }, max_tokens: 2400
    })
  };
}
