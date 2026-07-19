// © Copyright 2026 CAMARA Events Query Client Contributors
// SPDX-License-Identifier: Apache-2.0

export const RS = String.fromCharCode(0x1e); // record separator for json-seq (RFC 7464)

/**
 * Choose the record delimiter for a stream carrier media type.
 *   application/json-seq  -> RS (0x1E), per RFC 7464
 *   application/x-ndjson  -> LF, per NDJSON
 * Defaults to json-seq framing.
 * @param {string} [contentType]
 */
export function delimiterFor(contentType = '') {
  return /x-ndjson|ndjson/i.test(contentType) ? '\n' : RS;
}

/**
 * Parse a delimited JSON stream (json-seq or ndjson) into JSON records.
 * Splits on `delimiter`, tolerates a leading RS on each json-seq record, and
 * buffers partial chunks across reads. Non-JSON segments are surfaced as
 * `{ _raw: text }` rather than dropped.
 *
 * @param {AsyncIterable<Uint8Array>|ReadableStream} body
 * @param {(rec: object) => void} onRecord
 * @param {string} [delimiter]  Record separator (default RS for json-seq).
 */
export async function parseJsonSeq(body, onRecord, delimiter = RS) {
  const decoder = new TextDecoder();
  let buf = '';
  const flush = (segment) => {
    // A json-seq record may itself begin with RS; strip any stray separators.
    const text = segment.replaceAll(RS, '').trim();
    if (!text) return;
    try {
      onRecord(JSON.parse(text));
    } catch {
      onRecord({ _raw: text });
    }
  };
  for await (const chunk of body) {
    buf += decoder.decode(chunk, { stream: true });
    const segments = buf.split(delimiter);
    buf = segments.pop(); // retain incomplete trailing segment
    for (const seg of segments) flush(seg);
  }
  buf += decoder.decode();
  flush(buf);
}