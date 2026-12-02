// Two tiny helpers instead of an HTTP library: one for JSON over HTTPS with
// retries, one for JSON-RPC to a Solana node. Both honour the optional CG_PROXY
// prefix so the tool still works from networks that cannot reach Coingecko.

const RETRY_STATUS = new Set([408, 425, 429, 500, 502, 503, 504]);

function sleep(ms) {
  return new Promise((done) => setTimeout(done, ms));
}

function proxied(url, proxy) {
  if (!proxy) return url;
  // A plain prefix proxy (r.jina.ai style) takes the target URL verbatim.
  if (proxy.endsWith('=') || proxy.endsWith('/?')) return proxy + encodeURIComponent(url);
  if (proxy.endsWith('/')) return proxy + url;
  return proxy + '/' + url;
}

// The r.jina.ai style proxy wraps JSON in a markdown envelope. Unwrap it so the
// caller always gets the raw upstream body.
function unwrapProxyBody(text) {
  const marker = 'Markdown Content:';
  const at = text.indexOf(marker);
  if (at === -1) return text;
  return text.slice(at + marker.length).trim();
}

// Newer relay responses are their own JSON document:
//   { code: 200, status: 20000, data: { content: "<upstream body as a string>" } }
// Peel that until the payload looks like the API we asked for.
function unwrapEnvelope(value, depth = 0) {
  if (depth > 4 || value == null || typeof value !== 'object') return value;
  const content = value.data?.content;
  if (typeof content === 'string') {
    try {
      return unwrapEnvelope(JSON.parse(content), depth + 1);
    } catch {
      return value;
    }
  }
  return value;
}

export async function getJson(url, { headers = {}, proxy = '', timeoutMs = 20000, attempts = 4 } = {}) {
  let lastError;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const res = await fetch(proxied(url, proxy), {
        headers: { accept: 'application/json', 'user-agent': 'soltoken-check/0.1', ...headers },
        signal: controller.signal,
      });
      const text = await res.text();

      if (!res.ok) {
        const error = new Error(`HTTP ${res.status} for ${url}`);
        error.status = res.status;
        error.body = text.slice(0, 300);
        if (RETRY_STATUS.has(res.status) && attempt < attempts) {
          lastError = error;
          await sleep(400 * attempt * attempt);
          continue;
        }
        throw error;
      }

      const body = unwrapProxyBody(text);
      try {
        return unwrapEnvelope(JSON.parse(body));
      } catch {
        throw new Error(`expected JSON from ${url}, got: ${body.slice(0, 120)}`);
      }
    } catch (error) {
      lastError = error;
      if (attempt >= attempts) break;
      await sleep(400 * attempt * attempt);
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastError;
}

export async function rpcCall(rpcUrl, method, params, { timeoutMs = 20000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(rpcUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      signal: controller.signal,
    });

    if (!res.ok) throw new Error(`Solana RPC HTTP ${res.status}`);
    const payload = await res.json();

    if (payload.error) throw new Error(`Solana RPC error: ${payload.error.message}`);
    return payload.result;
  } finally {
    clearTimeout(timer);
  }
}