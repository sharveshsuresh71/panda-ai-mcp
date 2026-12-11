// AI provider adapters (Groq, Gemini). Keys are read from server-side env only
// and are never returned or logged. Ollama is not required.

const TIMEOUT_MS = 20000;
const DEFAULTS = { groq: 'llama-3.3-70b-versatile', gemini: 'gemini-2.0-flash' };

export function providerStatus(env = process.env) {
  return {
    groq: { configured: Boolean(env.GROQ_API_KEY), model: env.GROQ_MODEL || DEFAULTS.groq },
    gemini: { configured: Boolean(env.GEMINI_API_KEY), model: env.GEMINI_MODEL || DEFAULTS.gemini },
  };
}

export function configuredOrder(env = process.env) {
  const status = providerStatus(env);
  return (env.PANDA_AI_PROVIDER_ORDER || 'groq,gemini')
    .split(',').map((s) => s.trim())
    .filter((p) => status[p]?.configured);
}

async function callGroq(prompt, env) {
  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${env.GROQ_API_KEY}` },
    body: JSON.stringify({
      model: env.GROQ_MODEL || DEFAULTS.groq,
      messages: [{ role: 'user', content: prompt }],
      temperature: 0.4,
      response_format: { type: 'json_object' },
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  return data.choices?.[0]?.message?.content ?? '';
}

async function callGemini(prompt, env) {
  const model = env.GEMINI_MODEL || DEFAULTS.gemini;
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { responseMimeType: 'application/json', temperature: 0.4 },
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  return data.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
}

const ADAPTERS = { groq: callGroq, gemini: callGemini };

export function extractJSON(text) {
  const m = /\{[\s\S]*\}/.exec(text);
  if (!m) throw new Error('no JSON object in response');
  return JSON.parse(m[0]);
}

// Tries configured providers in order; returns { ok, provider, data } or { ok:false, reason, errors }.
export async function completeJSON(prompt, env = process.env) {
  const order = configuredOrder(env);
  if (!order.length) return { ok: false, reason: 'no_provider_configured', errors: [] };
  const errors = [];
  for (const name of order) {
    try {
      const text = await ADAPTERS[name](prompt, env);
      return { ok: true, provider: name, data: extractJSON(text) };
    } catch (err) {
      errors.push(`${name}: ${err.name === 'TimeoutError' ? 'timeout' : err.message}`);
    }
  }
  return { ok: false, reason: 'all_providers_failed', errors };
}
