// © Copyright 2026 CAMARA Events Query Client Contributors
// SPDX-License-Identifier: Apache-2.0

/**
 * Tests for the Events Query CAMARA CLI , using the built-in node:test runner
 * and node:assert/strict. Run with:  npm test
 *
 * The public surface is getToken and query; buildHeaders/buildBody are internal
 * and exercised through query. Unit tests stub the global `fetch` (the module
 * uses Node's built-in fetch), so they are deterministic and offline. Live
 * integration tests against the real CAMARA Sandbox run only when EQ_LIVE=1:
 *   EQ_LIVE=1 npm test        (bash)
 *   $env:EQ_LIVE=1; npm test  (PowerShell)
 */

import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import {
  getToken,
  query,
  ENDPOINTS,
  DEFAULT_BASE,
} from './events-query.js';

import {
  RS,
  delimiterFor,
  parseJsonSeq,
} from './helpers.js';
// ---------------------------------------------------------------------------
// Mock helpers — the module calls the global fetch, so we stub globalThis.fetch.
// ---------------------------------------------------------------------------

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

/** Build a fake Response-like object with just what the module consumes. */
function mockResponse({ ok = true, status = 200, headers = {}, json, text } = {}) {
  const lower = {};
  for (const [k, v] of Object.entries(headers)) lower[k.toLowerCase()] = v;
  return {
    ok,
    status,
    headers: { get: (h) => (h.toLowerCase() in lower ? lower[h.toLowerCase()] : null) },
    json: async () => (typeof json === 'function' ? json() : json),
    text: async () => (typeof text === 'function' ? text() : text ?? ''),
  };
}

/**
 * Install a global fetch stub that records calls and returns `response`
 * (a value or an (url, init) => response function). Returns the calls array.
 */
function installFetch(response) {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init });
    return typeof response === 'function' ? response(url, init) : response;
  };
  return calls;
}

/** Yield an encoded string as an async byte stream, optionally in fixed chunks. */
function byteStream(text, { chunkSize } = {}) {
  const bytes = new TextEncoder().encode(text);
  const size = chunkSize ?? (bytes.length || 1);
  return (async function* () {
    for (let i = 0; i < bytes.length; i += size) {
      yield bytes.slice(i, i + size);
    }
  })();
}

/** Encode records as an RFC 7464 json-seq byte stream (RS + JSON + LF). */
function jsonSeqStream(records, opts = {}) {
  return byteStream(records.map((r) => RS + JSON.stringify(r) + '\n').join(''), opts);
}

/** Encode records as an NDJSON byte stream (JSON + LF, no RS). */
function ndjsonStream(records, opts = {}) {
  return byteStream(records.map((r) => JSON.stringify(r) + '\n').join(''), opts);
}

// ---------------------------------------------------------------------------
// query — assembles the request and issues it as method=QUERY
//
// buildHeaders/buildBody are internal, so we assert their output through query:
// `run(opts)` stubs fetch, calls query, and returns the query result plus the
// url/init that fetch actually received and the parsed request body.
// ---------------------------------------------------------------------------

function run(opts, { token = 'T', base = DEFAULT_BASE, endpoint = 'sim-swap-check', phoneNumber = '+1' } = {}) {
  const calls = installFetch(mockResponse());
  const result = query(token, { base, endpoint, phoneNumber, ...opts });
  const { url, init } = calls[0];
  return { result, url, init, sentBody: JSON.parse(init.body) };
}

test('query: returns url, req and a res promise; fetch uses method=QUERY', async () => {
  const res = mockResponse({ status: 200 });
  const calls = installFetch(res);
  const result = query('T', { base: 'https://x', endpoint: 'sim-swap-check', phoneNumber: '+1' });

  assert.equal(result.url, 'https://x/sim-swap/v1/check');
  assert.equal(result.req.headers.Authorization, 'Bearer T');
  assert.equal(typeof result.req.body, 'string'); // body is serialized JSON
  assert.equal(await result.res, res);            // res resolves to the Response
  assert.equal(calls[0].init.method, 'QUERY');
  assert.equal(calls[0].url, 'https://x/sim-swap/v1/check');
});

test('query: resolves the endpoint name against the base URL', () => {
  const { url } = run({}, { base: 'https://x', endpoint: 'roaming-status' });
  assert.equal(url, 'https://x' + ENDPOINTS['roaming-status']);
});

test('query: default headers — duration=0, no Accept', () => {
  const { init } = run({});
  assert.equal(init.headers.Authorization, 'Bearer T');
  assert.equal(init.headers['Content-Type'], 'application/events+json');
  assert.equal(init.headers.Events, 'duration=0');
  assert.equal('Accept' in init.headers, false); // Accept is a preference, omitted by default
});

test('query: duration is reflected in the Events header', () => {
  assert.equal(run({ duration: 5 }).init.headers.Events, 'duration=5');
});

test('query: stream carrier-format media type becomes the Accept header', () => {
  assert.equal(run({ carrierFormat: 'multipart/mixed' }).init.headers.Accept, 'multipart/mixed');
});

test('query: stream carrier-format short names expand', () => {
  assert.equal(run({ carrierFormat: 'jsonp' }).init.headers.Accept, 'application/json-seq');
  assert.equal(run({ carrierFormat: 'jsonl' }).init.headers.Accept, 'application/x-ndjson');
  assert.equal(run({ carrierFormat: 'multipart' }).init.headers.Accept, 'multipart/mixed');
});

test('query: unknown carrier-format (no "/") is rejected', () => {
  assert.throws(
    () => query('T', { base: DEFAULT_BASE, endpoint: 'sim-swap-check', phoneNumber: '+1', carrierFormat: 'bogus' }),
    /Invalid carrier "bogus"/,
  );
});

test('query: stream notify-format is NOT the Accept header (it goes in the body)', () => {
  const { init } = run({ notifyFormat: 'application/ld+json' });
  assert.equal('Accept' in init.headers, false);
});

test('query: long-poll notify-format becomes the Accept header', () => {
  assert.equal(
    run({ mode: 'long-poll', notifyFormat: 'application/ld+json' }).init.headers.Accept,
    'application/ld+json',
  );
});

test('query: long-poll ignores carrier-format (no Accept)', () => {
  const { init } = run({ mode: 'long-poll', carrierFormat: 'application/json-seq' });
  assert.equal('Accept' in init.headers, false);
});

test('query: default mode (stream) sends an empty events object, no state', () => {
  const { sentBody } = run({ phoneNumber: '+34600000001' });
  assert.deepEqual(sentBody, { phoneNumber: '+34600000001', events: {} });
});

test('query: stream notify-format sets events.accept in the body', () => {
  assert.deepEqual(run({ notifyFormat: 'application/activity+json' }).sentBody.events, {
    accept: 'application/activity+json',
  });
});

test('query: long-poll mode omits the events key', () => {
  const { sentBody } = run({ mode: 'long-poll' });
  assert.equal('events' in sentBody, false);
  assert.deepEqual(sentBody, { phoneNumber: '+1' });
});

test('query: long-poll mode ignores representation (no state, no error)', () => {
  const { sentBody } = run({ mode: 'long-poll', representation: true });
  assert.equal('state' in sentBody, false);
  assert.deepEqual(sentBody, { phoneNumber: '+1' });
});

test('query: representation true -> state:{}', () => {
  assert.deepEqual(run({ representation: true }).sentBody.state, {});
});

test('query: representation media-type -> state:{accept:mt}', () => {
  assert.deepEqual(run({ representation: 'text/html' }).sentBody.state, { accept: 'text/html' });
});

// ---------------------------------------------------------------------------
// delimiterFor
// ---------------------------------------------------------------------------

test('delimiterFor: json-seq and default use RS', () => {
  assert.equal(delimiterFor('application/json-seq'), RS);
  assert.equal(delimiterFor(''), RS);
  assert.equal(delimiterFor('multipart/mixed'), RS);
});

test('delimiterFor: ndjson uses LF', () => {
  assert.equal(delimiterFor('application/x-ndjson'), '\n');
  assert.equal(delimiterFor('application/x-ndjson; charset=utf-8'), '\n');
});

// ---------------------------------------------------------------------------
// parseJsonSeq
// ---------------------------------------------------------------------------

test('parseJsonSeq: decodes multiple json-seq records', async () => {
  const out = [];
  await parseJsonSeq(jsonSeqStream([{ a: 1 }, { b: 2 }, { c: 3 }]), (r) => out.push(r));
  assert.deepEqual(out, [{ a: 1 }, { b: 2 }, { c: 3 }]);
});

test('parseJsonSeq: reassembles records split across chunk boundaries', async () => {
  const out = [];
  await parseJsonSeq(jsonSeqStream([{ hello: 'world' }, { n: 42 }], { chunkSize: 1 }),
    (r) => out.push(r));
  assert.deepEqual(out, [{ hello: 'world' }, { n: 42 }]);
});

test('parseJsonSeq: surfaces non-JSON segments as _raw', async () => {
  const out = [];
  await parseJsonSeq(byteStream(RS + 'not json' + '\n'), (r) => out.push(r));
  assert.deepEqual(out, [{ _raw: 'not json' }]);
});

test('parseJsonSeq: ignores empty segments', async () => {
  const out = [];
  await parseJsonSeq(byteStream(RS + RS + JSON.stringify({ ok: true }) + '\n'), (r) => out.push(r));
  assert.deepEqual(out, [{ ok: true }]);
});

test('parseJsonSeq: parses NDJSON when given the LF delimiter', async () => {
  const out = [];
  await parseJsonSeq(ndjsonStream([{ a: 1 }, { b: 2 }]), (r) => out.push(r), '\n');
  assert.deepEqual(out, [{ a: 1 }, { b: 2 }]);
});

test('parseJsonSeq: NDJSON records split across chunks reassemble', async () => {
  const out = [];
  await parseJsonSeq(ndjsonStream([{ hi: 'there' }, { n: 7 }], { chunkSize: 1 }),
    (r) => out.push(r), '\n');
  assert.deepEqual(out, [{ hi: 'there' }, { n: 7 }]);
});

// ---------------------------------------------------------------------------
// getToken
// ---------------------------------------------------------------------------

test('getToken: posts client_credentials and returns access_token', async () => {
  const calls = installFetch(mockResponse({ json: { access_token: 'tok-123' } }));
  const token = await getToken({ base: 'https://x' });
  assert.equal(token, 'tok-123');

  const { url, init } = calls[0];
  assert.equal(url, 'https://x/oauth2/token');
  assert.equal(init.method, 'POST');
  assert.match(init.body, /grant_type=client_credentials/);
  assert.match(init.body, /client_id=sandbox/);
});

test('getToken: throws on non-ok response', async () => {
  installFetch(mockResponse({ ok: false, status: 401, text: 'nope' }));
  await assert.rejects(() => getToken(), /HTTP 401/);
});

// ---------------------------------------------------------------------------
// Live integration tests (opt-in): EQ_LIVE=1 node --test src/
// These use the real global fetch (the afterEach restore is a no-op for them).
// ---------------------------------------------------------------------------

const live = process.env.EQ_LIVE === '1';

/** Collect all records from a live Response body, framed by its content-type. */
async function collect(response) {
  const records = [];
  const delimiter = delimiterFor(response.headers.get('content-type') ?? '');
  await parseJsonSeq(response.body, (r) => records.push(r), delimiter);
  return records;
}

/**
 * Send a live QUERY the way the CLI does: fetch a token, then query.
 * Returns { req, response } so tests can assert on what was sent too.
 */
async function send(endpoint, opts) {
  const token = await getToken();
  const { req, res } = query(token, { base: DEFAULT_BASE, endpoint, ...opts });
  return { req, response: await res };
}

test('LIVE: long-poll with no Accept returns 200 + a notification', { skip: !live }, async () => {
  // No Accept header, no events in the body, large duration — the server must
  // still pick a notification media type and return a single notification.
  const { req, response } = await send('sim-swap-check', {
    phoneNumber: '+34600000001', mode: 'long-poll', duration: 10,
  });
  assert.equal('Accept' in req.headers, false, 'no Accept preference sent');
  assert.equal(response.ok, true);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('accept-query'), 'application/events+json');
  // Server chose the notification media type itself.
  assert.equal(response.headers.get('content-type'), 'application/ld+json');
  const notification = await response.json();
  assert.equal(notification.phoneNumber, '+34600000001');
});

test('LIVE: stream with no Accept still streams (server picks carrier)', { skip: !live }, async () => {
  // events in the body makes it a stream; no Accept preference is sent, so the
  // server chooses the carrier itself.
  const { req, response } = await send('roaming-status', {
    phoneNumber: '+447661113308', duration: 3,
  });
  assert.equal('Accept' in req.headers, false, 'no Accept preference sent');
  assert.equal(response.ok, true);
  assert.equal(response.headers.get('events'), 'duration=3');
  const text = await response.text();
  assert.ok(text.includes('roaming:update'), 'body should contain streamed events');
});

test('LIVE: duration=0 means "server chooses" — streams and echoes a non-zero duration', { skip: !live }, async () => {
  // duration=0 is the client default and, per the draft, means "no preference,
  // the server decides". The server must pick a real window (not 0): it should
  // stream at least one notification and echo back a non-zero Events duration.
  const { req, response } = await send('roaming-status', {
    phoneNumber: '+34600000001', duration: 0, carrierFormat: 'application/x-ndjson',
  });
  assert.equal(req.headers.Events, 'duration=0', 'client sends the no-preference value');
  assert.equal(response.ok, true);
  const echoed = response.headers.get('events');
  assert.match(echoed, /^duration=\d+$/, 'server echoes an Events duration');
  const seconds = Number(echoed.match(/duration=(\d+)/)[1]);
  assert.ok(seconds > 0, `server must not return duration=0 (got "${echoed}")`);
  const records = await collect(response);
  assert.ok(records.length >= 1, 'server-chosen duration should still stream events');
});

test('LIVE: long-poll duration=0 does not echo duration=0', { skip: !live }, async () => {
  // Same rule for the single-notification path: the server picks its own window
  // and must not echo the client's no-preference duration=0 straight back.
  const { req, response } = await send('sim-swap-check', {
    phoneNumber: '+34600000001', mode: 'long-poll', duration: 0,
  });
  assert.equal(req.headers.Events, 'duration=0');
  assert.equal(response.ok, true);
  const echoed = response.headers.get('events');
  assert.match(echoed, /^duration=\d+$/);
  assert.ok(Number(echoed.match(/duration=(\d+)/)[1]) > 0,
    `server must not return duration=0 (got "${echoed}")`);
});

test('LIVE: stream with explicit json-seq carrier parses records', { skip: !live }, async () => {
  const { response } = await send('roaming-status', {
    phoneNumber: '+447661113308', duration: 3, carrierFormat: 'application/json-seq',
  });
  assert.equal(response.ok, true);
  assert.equal(response.headers.get('content-type'), 'application/json-seq');
  const records = await collect(response);
  assert.ok(records.length >= 1, 'expected at least one streamed record');
});

test('LIVE: x-ndjson carrier parses individual records', { skip: !live }, async () => {
  const { response } = await send('reachability-status', {
    phoneNumber: '+34600000002', duration: 3, carrierFormat: 'application/x-ndjson',
  });
  assert.equal(response.ok, true);
  assert.equal(response.headers.get('content-type'), 'application/x-ndjson');
  const records = await collect(response);
  assert.ok(records.length >= 1, 'expected at least one streamed record');
  for (const r of records) {
    assert.equal(r.type, 'reachability:update');
    assert.equal('_raw' in r, false);
  }
});

test('LIVE: multipart/mixed returns MIME parts', { skip: !live }, async () => {
  const { response } = await send('roaming-status', {
    phoneNumber: '+447661113308', duration: 3, carrierFormat: 'multipart/mixed', representation: true,
  });
  assert.equal(response.ok, true);
  const ctype = response.headers.get('content-type');
  assert.match(ctype, /^multipart\/mixed; boundary=/);
  const boundary = ctype.match(/boundary="?([^";]+)"?/)[1];
  const text = await response.text();
  assert.ok(text.includes(`--${boundary}`), 'body should contain the MIME boundary');
  assert.ok(text.includes('roaming:update'), 'body should contain event parts');
});
