'use strict';

const DEFAULT_BASE_URL = 'http://127.0.0.1:8899/plugin.ws-inspector';

class WsInspectorApiError extends Error {
  constructor(message, { status = 0, code = 'API_ERROR', details = null } = {}) {
    super(message);
    this.name = 'WsInspectorApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function normalizeBaseUrl(value = DEFAULT_BASE_URL, { allowRemote = false } = {}) {
  const url = new URL(value);
  const loopback = ['127.0.0.1', '::1', 'localhost'].includes(url.hostname);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new TypeError('WS_INSPECTOR_BASE_URL must use HTTP or HTTPS.');
  if (!loopback && !allowRemote) throw new TypeError('WS_INSPECTOR_BASE_URL must be loopback unless WS_INSPECTOR_MCP_ALLOW_REMOTE=1.');
  url.pathname = url.pathname.replace(/\/$/, '');
  url.search = '';
  url.hash = '';
  return url.toString().replace(/\/$/, '');
}

class WsInspectorApiClient {
  constructor({ baseUrl, token, allowRemote = false, fetchImpl = globalThis.fetch, timeoutMs = 10000 } = {}) {
    if (typeof fetchImpl !== 'function') throw new TypeError('A fetch implementation is required.');
    this.baseUrl = normalizeBaseUrl(baseUrl, { allowRemote });
    this.token = token || '';
    this.explicitToken = Boolean(token);
    this.fetch = fetchImpl;
    this.timeoutMs = Math.max(100, Math.min(Number(timeoutMs) || 10000, 120000));
  }

  async accessToken() {
    if (this.token) return this.token;
    const access = await this.request('/api/v1/access', { authenticated: false });
    if (!access?.token) throw new WsInspectorApiError('The local API did not return an access token.', { code: 'TOKEN_UNAVAILABLE' });
    this.token = access.token;
    return this.token;
  }

  async request(pathname, { method = 'GET', body, query, authenticated = true, timeoutMs, retryingToken = false } = {}) {
    const url = new URL(`${this.baseUrl}${pathname}`);
    for (const [key, value] of Object.entries(query || {})) if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
    const headers = { accept: 'application/json' };
    if (authenticated) headers.authorization = `Bearer ${await this.accessToken()}`;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const longPollTimeout = query?.waitMs == null ? 0 : Number(query.waitMs || 0) + 5000;
    const requestTimeout = Math.max(this.timeoutMs, Number(timeoutMs) || 0, longPollTimeout);
    let response;
    try {
      response = await this.fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(requestTimeout) });
    } catch (error) {
      if (error.name === 'AbortError' || error.name === 'TimeoutError') {
        throw new WsInspectorApiError(`ws-inspector request timed out after ${requestTimeout} ms.`, { code: 'REQUEST_TIMEOUT' });
      }
      throw new WsInspectorApiError(`Cannot reach ws-inspector at ${this.baseUrl}.`, { code: 'CONNECTION_FAILED', details: { cause: error.message } });
    }
    const text = await response.text();
    let payload = null;
    if (text) {
      try { payload = JSON.parse(text); } catch { payload = { text }; }
    }
    if (!response.ok) {
      if (response.status === 401 && authenticated && !this.explicitToken && !retryingToken) {
        this.token = '';
        return this.request(pathname, { method, body, query, authenticated, timeoutMs, retryingToken: true });
      }
      const error = payload?.error || {};
      throw new WsInspectorApiError(error.message || `ws-inspector returned HTTP ${response.status}.`, {
        status: response.status,
        code: error.code || 'HTTP_ERROR',
        details: payload
      });
    }
    return payload || { ok: true };
  }
}

function clientFromEnvironment(env = process.env) {
  return new WsInspectorApiClient({
    baseUrl: env.WS_INSPECTOR_BASE_URL || DEFAULT_BASE_URL,
    token: env.WS_INSPECTOR_API_TOKEN,
    allowRemote: env.WS_INSPECTOR_MCP_ALLOW_REMOTE === '1',
    timeoutMs: env.WS_INSPECTOR_MCP_TIMEOUT_MS
  });
}

module.exports = { DEFAULT_BASE_URL, WsInspectorApiClient, WsInspectorApiError, clientFromEnvironment, normalizeBaseUrl };
