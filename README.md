# CAMARA Events Query Client

A small Node.js and command-line client for exercising the **HTTP Events Query** protocol against the CAMARA Sandbox.

- **Sandbox:** <https://camara.jaime.win>
- **Draft:** [draft-gupta-httpapi-events-query](https://cxres.github.io/events-query/draft-gupta-httpapi-events-query.html)

The client issues an HTTP `QUERY` request (per [RFC 10008](https://www.rfc-editor.org/rfc/rfc10008)) to an observable resource and prints the request and response in HTTP/1.1 form, streaming the response body to the console as it arrives.

## Install

```sh
git clone <repo>
cd CAMARA-query-cli
```

## Usage

```sh
<npx|yarn|bunx|pnpm> camara-query [options]
# or, via the script:
<yarn|bun|pnpm> start [options]
npm start -- [options]
# or, from the source tree:
node bin/cli.js [options]
# or, using Deno:
deno run --allow-net bin/cli.js [options]
```

Show help:

```sh
<npx|yarn|bun|pnpm> camara-query --help
```

### Modes

The request **mode** determines whether you get one notification or a stream:

| Mode | Result |
| --- | --- |
| `long-poll` | the server holds the request open and returns a **single** notification if an event occurs within the `--duration` |
| `stream` (default) | the server returns a **stream** of notifications for up to the period of `--duration` |

### Options

**Global**

| Flag | Description | Default |
| --- | --- | --- |
| `--endpoint <name>` | Resource to query (see [Endpoints](#endpoints)) | `sim-swap-check` |
| `--phone <number>` | Phone number to subscribe | `+34600000001` |
| `--base <url>` | Sandbox base URL | `https://camara.jaime.win` |
| `-h`, `--help` | Show help and exit | |

**Query-specific**

| Flag | Description | Default |
| --- | --- | --- |
| `--mode <mode>` | `stream` or `long-poll` | `stream` |
| `--duration <seconds>` | Events duration hint; `0` means "no preference" (server decides) | `0` |
| `--representation [mt]` | Request the current representation first (stream only; ignored in long-poll). Bare → `state:{}`; `=<media-type>` → `state:{accept:<mt>}` | off |
| `--notify-format <mt>` | Notification format. In **long-poll** it is the `Accept` header; in **stream** it is `events.accept` in the body | server chooses |
| `--carrier-format <name>` | Stream carrier (**stream only**; ignored in long-poll). A short name or a full media type — see below | server chooses |

### Carrier short names

`--carrier-format` accepts a short name or a full media type. Short names expand;
any value containing `/` is treated as a media type and passed through; anything
else is rejected.

| Short name | Media type |
| --- | --- |
| `jsonp` | `application/json-seq` (RFC 7464 JSON sequences) |
| `jsonl` | `application/x-ndjson` (newline-delimited JSON) |
| `multipart` | `multipart/mixed` |

### Endpoints

| Name | Path |
| --- | --- |
| `sim-swap-check` | `/sim-swap/v1/check` |
| `sim-swap-retrieve-date` | `/sim-swap/v1/retrieve-date` |
| `location` | `/location-retrieval/v1/retrieve` |
| `roaming-status` | `/device-roaming-status/v1/retrieve` |
| `reachability-status` | `/device-reachability-status/v1/retrieve` |

**Test phone numbers:** `+34600000001`, `+34600000002`, `+447661113308`, `+155500015`

## Examples

Long-poll a single SIM-swap notification:

```sh
node bin/cli.js --endpoint sim-swap-check --mode long-poll --phone +34600000001
```

Stream roaming-status updates for 5 seconds, with the current state first:

```sh
node bin/cli.js --endpoint roaming-status --duration 5 --representation
```

Stream reachability-status, negotiating both the carrier and the notification format:

```sh
node bin/cli.js --endpoint reachability-status --duration 4 \
  --carrier-format multipart --notify-format application/ld+json
```

## Output

The client prints the request it sent (with `Authorization` hidden),and the response streamed from the end-point (some header fields are suppressed). For example:

```
QUERY https://camara.jaime.win/sim-swap/v1/check HTTP/1.1
Authorization: Bearer <hidden>
Content-Type: application/events+json
Events: duration=0
Accept: application/ld+json

{
  "phoneNumber": "+34600000001"
}
○

HTTP/1.1 200 OK
Accept-Query: application/events+json
Content-Type: application/ld+json
Events: duration=5
Incremental: ?1

{
  "type": "sim-swap:check",
  "phoneNumber": "+34600000001",
  "swapped": true,
  "timestamp": "2026-01-02T10:11:12.345Z"
}
○
```

## Tests

Deterministic unit tests stub the global `fetch`, so they run offline:

```sh
npm test
```

Live integration tests hit the real sandbox and run only when `EQ_LIVE=1` is set:

```sh
EQ_LIVE=1 npm test          # bash
$env:EQ_LIVE=1; npm test    # PowerShell
```

## Copyright and License

© Copyright 2026 CAMARA Events Query Client contributors

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.
