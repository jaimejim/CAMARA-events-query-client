// © Copyright 2026 CAMARA Events Query Client Contributors
// SPDX-License-Identifier: Apache-2.0

/**
 * HTTP Events Query protocol client for the CAMARA Sandbox
 *
 * Sandbox: https://camara.jaime.win
 * Draft: https://cxres.github.io/events-query/draft-gupta-httpapi-events-query.html
 */

export const DEFAULT_BASE = 'https://camara.jaime.win';

/**
 * Named endpoints -> live sandbox resource paths.
 * (Keys are the values accepted by the CLI's --endpoint flag.)
 */
export const ENDPOINTS = {
  'sim-swap-check': '/sim-swap/v1/check',
  'sim-swap-retrieve-date': '/sim-swap/v1/retrieve-date',
  location: '/location-retrieval/v1/retrieve',
  'roaming-status': '/device-roaming-status/v1/retrieve',
  'reachability-status': '/device-reachability-status/v1/retrieve',
};

/**
 * Obtain a client_credentials bearer token from the sandbox OAuth endpoint.
 * @param {object} [opts]
 * @param {string} [opts.base]         Base URL of the sandbox.
 * @param {string} [opts.clientId]     OAuth client id (default "sandbox").
 * @param {string} [opts.clientSecret] OAuth client secret (default "sandbox").
 * @returns {Promise<string>} the access token.
 */
export async function getToken({
  base = DEFAULT_BASE,
  clientId = 'sandbox',
  clientSecret = 'sandbox',
} = {}) {
  const res = await fetch(`${base}/oauth2/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: clientId,
      client_secret: clientSecret,
    }).toString(),
  });
  if (!res.ok) {
    throw new Error(`Token request failed: HTTP ${res.status} ${await res.text()}`);
  }
  const json = await res.json();
  return json.access_token;
}

/**
 * Build the QUERY request headers.
 *
 * @param {object} options
 * @param {string} options.token       Bearer token.
 * @param {number} [options.duration]  Events duration hint in seconds. 0 means "no
 *                                     preference" — the server decides (default 0).
 * @param {string} [options.accept]    Optional Accept preference.
 * @returns {Record<string,string>}
 */
function buildHeaders({ token, duration = 0, accept } = {}) {
  const headers = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/events+json',
    Events: `duration=${duration}`,
  };
  if (accept !== undefined) headers.Accept = accept;
  return headers;
}

/**
 * Build the QUERY request body from high-level options.
 *
 * `mode` selects single vs. stream, which the draft ties to whether the body
 * expresses interest in a stream of notifications:
 *   - 'long-poll' -> a single notification: the body omits the `events` key.
 *   - 'stream'    -> a stream: the body includes an `events` property whose
 *                    `accept` is the requested notification format.
 *
 * A representation (`state`) is only meaningful for a stream, so `representation`
 * is ignored in long-poll mode. When mode is 'stream', `representation` mirrors
 * the CLI --representation flag:
 *   - undefined            -> no `state` key (no representation requested)
 *   - true (or "true")     -> `state: {}`            (default representation)
 *   - a media type string  -> `state: { accept: mt }` (negotiated representation)
 *
 * @param {object} options
 * @param {string} options.phoneNumber
 * @param {'stream'|'long-poll'} [options.mode]  Default 'stream'.
 * @param {boolean|string} [options.representation]  Stream mode only; ignored otherwise.
 * @param {string} [options.notifyFormat]  Notification format. In stream mode it
 *                                   becomes events.accept; ignored in long-poll
 *                                   (there it is the Accept header instead).
 * @returns {string} the request body, serialized as pretty JSON.
 */
function buildBody({ phoneNumber, mode = 'stream', representation, notifyFormat } = {}) {
  const body = { phoneNumber };
  // A single notification (long-poll) carries no representation or events; only
  // a stream expresses interest via the body.
  if (mode === 'stream') {
    if (representation !== undefined) {
      body.state =
        representation === true || representation === 'true' ? {} : { accept: representation };
    }
    // Interest in a stream of notifications is expressed by the `events`
    // property; an empty object opts into server defaults, `accept` negotiates
    // the notification format.
    body.events = notifyFormat ? { accept: notifyFormat } : {};
  }
  return JSON.stringify(body, null, 2);
}

/**
 * Short names for the stream carrier accepted by --carrier-format.
 */
export const CARRIERS = {
  jsonp: 'application/json-seq',
  jsonl: 'application/x-ndjson',
  multipart: 'multipart/mixed',
};

/**
 * Resolve a --carrier-format value to a media type: a known short name expands,
 * a full media type (anything containing "/") passes through, anything else is
 * rejected.
 * @param {string} [carrierFormat]
 * @returns {string|undefined}
 */
function resolveCarrier(carrierFormat) {
  if (carrierFormat === undefined) return undefined;
  if (carrierFormat in CARRIERS) return CARRIERS[carrierFormat];
  if (carrierFormat.includes('/')) return carrierFormat;
  throw new Error(
    `Invalid carrier "${carrierFormat}" (expected ${Object.keys(CARRIERS).join(' | ')} or a media type)`,
  );
}

/**
 * Send an Events Query. Assembles the request (url, headers, body) from the
 * high-level CLI options and issues a fetch with method=QUERY.
 *
 * The `Accept` header is derived by mode: in long-poll it carries the
 * notification format (`notifyFormat`); in stream it carries the stream carrier
 * (`carrierFormat`, resolved from a short name). The notification format for a
 * stream travels in the body (events.accept) instead, which buildBody derives
 * from the same options.
 *
 * @param {string} token  Bearer token from getToken.
 * @param {object} opts   options: { endpoint, phoneNumber, mode, duration,
 *                        representation, notifyFormat, carrierFormat, base }.
 * @returns {{ url: string, req: { headers: Record<string,string>, body: string },
 *            res: Promise<Response> }}
 *          `url` and `req` describe the request sent; `res` resolves to the Response.
 */
export function query(token, opts) {
  const url = opts.base + ENDPOINTS[opts.endpoint];
  const accept = opts.mode === 'long-poll'
    ? opts.notifyFormat
    : resolveCarrier(opts.carrierFormat);
  const headers = buildHeaders({ token, duration: opts.duration, accept });
  const body = buildBody(opts);

  return {
    url,
    req: { headers, body },
    res: fetch(url, { method: 'QUERY', headers, body }),
  };
}
