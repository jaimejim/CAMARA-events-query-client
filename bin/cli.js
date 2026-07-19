#!/usr/bin/env node

// © Copyright 2026 CAMARA Events Query Client Contributors
// SPDX-License-Identifier: Apache-2.0

import {
  getToken, query, ENDPOINTS, DEFAULT_BASE,
} from '../src/events-query.js';

const ENDPOINT_KEYS = Object.keys(ENDPOINTS);

const HELP = `
Events Query CLI for the CAMARA Sandbox

Usage:
  npx camara-query [options]

Global Options:
  --endpoint <name>      Resource to QUERY. One of:
                           ${ENDPOINT_KEYS.join(' | ')}
                                                          (default sim-swap-check)
  --phone <number>       Phone number to subscribe.       (default +34600000001)
  --base <url>           Sandbox base URL.                (default ${DEFAULT_BASE})
  -h, --help             Show this help and exit.

Query Specific Options:
  --mode <mode>          "stream" (a stream of notifications) or "long-poll"
                         (a single notification).          (default stream)
  --duration <seconds>   Events duration hint. 0 means "no preference" — the
                         server decides.                   (default 0)
  --representation [mt]  Request the current representation first (stream mode
                         only; ignored in long-poll mode).
                           --representation            -> state:{}     (default type)
                           --representation=<media-type> -> state:{accept:<mt>}
                         Omit the flag entirely to receive no representation.
  --notify-format <mt>   Notification format. Omitted by default, letting the server choose.
  --carrier-format <fmt> Stream carrier preference (stream mode only). A short
                         name (jsonp | jsonl | multipart) or a full media type.
                         Omitted by default, letting the server choose.

Test phone numbers: +34600000001  +34600000002  +447661113308  +155500015

Examples:
  npx camara-query --endpoint sim-swap-check --mode long-poll --phone +34600000001
  npx camara-query --endpoint roaming-status --duration 5 --representation
  npx camara-query --endpoint reachability-status --duration 4 \\
              --carrier-format multipart --notify-format application/ld+json
`;

// Response headers worth showing; everything else is filtered out.
const RESPONSE_HEADERS = new Set([
  'accept-query', 'connection', 'content-type', 'date',
  'events', 'incremental', 'transfer-encoding',
]);

const DOT = '○'; // white dot marking the end of a request/response

/** Title-Case an HTTP header name: "content-type" -> "Content-Type". */
function capitalize(name) {
  return name.replace(/(^|-)([a-z])/g, (_, sep, ch) => sep + ch.toUpperCase());
}

/**
 * Format headers as HTTP/1.1 header lines, terminated by an empty line.
 * Accepts a Headers instance or a plain object; Authorization is hidden.
 * When `filter` is set, only allow-listed names are shown and capitalized
 * (used for response headers).
 */
function stringifyHeaders(headers, { filter = false } = {}) {
  const entries = headers instanceof Headers ? [...headers] : Object.entries(headers);
  return entries
    .filter(([k]) => !filter || RESPONSE_HEADERS.has(k.toLowerCase()))
    .map(([k, v]) => {
      const name = filter ? capitalize(k) : k;
      const value = k.toLowerCase() === 'authorization' ? 'Bearer <hidden>' : v;
      return `${name}: ${value}\r\n`;
    })
    .join('') + '\r\n';
}

function parseArgs(argv) {
  const opts = {
    endpoint: 'sim-swap-check',
    phoneNumber: '+34600000001',
    mode: 'stream',
    duration: 0,
    representation: undefined,
    notifyFormat: undefined,
    carrierFormat: undefined,
    base: DEFAULT_BASE,
    help: false,
  };
  const valueFlags = {
    '--endpoint': 'endpoint',
    '--phone': 'phoneNumber',
    '--mode': 'mode',
    '--duration': 'duration',
    '--notify-format': 'notifyFormat',
    '--carrier-format': 'carrierFormat',
    '--base': 'base',
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const eq = arg.indexOf('=');
    const name = eq === -1 ? arg : arg.slice(0, eq);
    const inlineValue = eq === -1 ? undefined : arg.slice(eq + 1);

    if (name === '--help' || name === '-h') {
      opts.help = true;
      return opts; // stop parsing; nothing else matters once help is requested
    } else if (name === '--representation') {
      const next = argv[i + 1];
      if (inlineValue !== undefined) opts.representation = inlineValue;
      else if (next !== undefined && !next.startsWith('-')) opts.representation = argv[++i];
      else opts.representation = true;
    } else if (valueFlags[name]) {
      const value = inlineValue !== undefined ? inlineValue : argv[++i];
      if (value === undefined) throw new Error(`Missing value for ${name}`);
      opts[valueFlags[name]] = name === '--duration' ? Number(value) : value;
    } else {
      throw new Error(`Unknown option: ${arg}  (try --help)`);
    }
  }

  if (!ENDPOINTS[opts.endpoint]) {
    throw new Error(`Invalid --endpoint "${opts.endpoint}"\n  expected one of: ${ENDPOINT_KEYS.join(', ')}`);
  }
  if (!['stream', 'long-poll'].includes(opts.mode)) {
    throw new Error(`Invalid --mode "${opts.mode}" (expected stream or long-poll)`);
  }
  if (!Number.isFinite(opts.duration) || opts.duration < 0) {
    throw new Error(`Invalid --duration "${opts.duration}" (expected a non-negative number)`);
  }
  return opts;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) return void console.log(HELP);

  let token;
  try {
    token = await getToken({ base: opts.base });
  }
  catch(error) {
    console.log("FATAL: Could not fetch token");
    process.exit(1);
  }

  // All the information needed to construct the request is available now.
  const {url, req, res} = query(token, opts);

  process.stdout.write(`
QUERY ${url} HTTP/1.1
${stringifyHeaders(req.headers)}${req.body}
${DOT}
`);

  const response = await res;

  // Request + response head, HTTP/1.1 formatted, in a single write.
  process.stdout.write(`
HTTP/1.1 ${response.status} ${response.statusText}
${stringifyHeaders(response.headers, { filter: true })}`
  );

  // Stream the response body to the console verbatim as it arrives.
  for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
    process.stdout.write(chunk);
  }
  process.stdout.write(`${DOT}\r\n`);
}

try {
  await main();
} catch (err) {
  console.error('FATAL: ' + err.message);
  process.exit(1);
}
