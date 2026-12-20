// Shared helper for any OpenAI-compatible /chat/completions endpoint
// (DeepSeek, and most other hosted or local model servers). A plugin for one of
// them is a few lines: see deepseek.mjs.

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

function completionUrl(base) {
  let url;
  try { url = new URL(base); }
  catch { throw new Error("configure a valid OpenAI-compatible base URL"); }
  if (url.username || url.password || url.search || url.hash ||
      (url.protocol !== "https:" && (url.protocol !== "http:" || !LOOPBACK.has(url.hostname)))) {
    throw new Error("use an HTTPS or loopback HTTP URL without credentials, query or fragment");
  }
  const path = url.pathname.replace(/\/+$/, "");
  if (!path.endsWith("/chat/completions")) {
    url.pathname = `${path}/chat/completions`;
  } else {
    url.pathname = path;
  }
  return url.href;
}

export function openAICompatible({ name, describe, baseUrl, keyEnv, defaultModel,
  optionalKey = false, maxTokensField = "max_tokens" }) {
  // Static and resolved base URLs use the same validated, redacted path.
  const resolveBase = typeof baseUrl === "function" ? baseUrl : () => baseUrl;
  const modelFor = (env, model) => model || env.QOS_AI_MODEL || defaultModel;
  function unavailable(env, model) {
    if (keyEnv && !optionalKey && !env[keyEnv]) return `${keyEnv} is not set`;
    try { completionUrl(resolveBase(env)); }
    catch (error) { return error.message; }
    return modelFor(env, model) ? null : "set --ai-model or QOS_AI_MODEL";
  }

  return {
    name, describe, keyEnv, defaultModel, unavailable,
    async complete({ system, prompt, maxTokens, model, timeoutMs = 45_000, env, fetchImpl = fetch }) {
      const key = keyEnv && env[keyEnv];
      try {
        const error = unavailable(env, model);
        if (error) return { error };
        const endpoint = completionUrl(resolveBase(env));
        const headers = { "content-type": "application/json" };
        if (key) headers.authorization = "Bearer " + key;
        const res = await fetchImpl(endpoint, {
          method: "POST",
          headers,
          redirect: "error",
          body: JSON.stringify({
            model: modelFor(env, model),
            [maxTokensField]: maxTokens,
            messages: [{ role: "system", content: system }, { role: "user", content: prompt }],
          }),
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (!res.ok) return { error: `${name} HTTP ${res.status}` };
        const j = await res.json();
        const content = j?.choices?.[0]?.message?.content;
        if (typeof content !== "string" || !content.trim()) {
          return { error: `${name} returned no completion text` };
        }
        return { text: content.trim() };
      } catch (error) {
        const timedOut = error?.name === "TimeoutError" || error?.name === "AbortError";
        return { error: `${name} ${timedOut ? "timed out" : "transport error"}` };
      }
    },
  };
}
