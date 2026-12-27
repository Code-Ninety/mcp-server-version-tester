# mcp-server-version-tester

One command tells which versions of the Model Context Protocol your MCP server speaks (2026-07-28 and older), which clients can connect, and what to change. A list of servers gives a table.

**Users:** people who run or publish an MCP server and need to know, before clients update, whether it still works; teams with many servers in one settings file; CI.

**Official tools:** the [Inspector](https://github.com/modelcontextprotocol/inspector) lets you try a server out, and the [conformance tests](https://github.com/modelcontextprotocol/conformance) check one server address in far more depth, for one chosen version. We send people there for that and copy nothing from them.

## Ways in
```
mcp-server-version-tester <address> [--header "Name: value"]...
mcp-server-version-tester [options] -- <command> [argument]...
mcp-server-version-tester --list <file or -> [--run-commands] [--parallel 1-32, default 4]
mcp-server-version-tester mcp            tool check_mcp_server {url}: an address only, never a command
Options: --quick  --timeout <seconds, up to 600, default 10>  --json (always an array)  -h  -v
```
Exit code: 0 speaks 2026-07-28 without errors, 1 checked and something is an error, 2 not checked or wrong use; a list gives the highest. Library: `checkServer`, `checkServers`, `parseList`, and the types in `src/core/types.ts`, which define the report. A wrong target throws a `TypeError`; nothing a server does throws.

## What is asked
1. `server/discover` for 2026-07-28 and `initialize` for 2025-11-25. HTTP: at the same time. stdio: discover first; if that gives no result, `initialize` in the same process (`fallback`), and if that fails too, in a new one. After a discover result `initialize` always gets its own process.
2. Not with `--quick`: if 2026-07-28 is among `supportedVersions`: version `1900-01-01`, a wrong `Mcp-Method` header (HTTP), an unknown method, and `tools/list` if tools are announced. If `initialize` gave a version: the older versions not yet known, each in its own process on stdio.
3. HTTP: sessions that were opened are closed with DELETE. If neither question gave a result or JSON-RPC error and `initialize` got 400, 404 or 405: one GET; first event `endpoint` means the transport of 2024-11-05 (`http+sse`). That address is never called.

Never: call a tool, read a resource, get a prompt, follow a redirect, send anything elsewhere.

## How it is judged
**An answer** is the message with our id, else the first with `result` or a numeric `error.code`.
**New** (modern): `supportedVersions`, or `error.data.supported` of -32022, names 2026-07-28 or later; or discover is refused with -32020 or -32021. **Old**: `initialize` gives a text `protocolVersion`, or `http+sse`. Both: `dual`.
**Without either:** `locked` if a status is 401 or 403; `unreachable` if both questions ended in timeout, `closed`, 404, 410 or 5xx; else `unreadable`. `reason` says why in our words: the HTTP status, the time limit, a code of the system such as `ECONNREFUSED`, or the exit code.
**Versions:** of the named ones the first 20 that match `[\w.-]{1,40}`, plus every one `initialize` gave. An older one that is named but was refused when asked is left out (`versions.not-served`); one that was not asked stays.

| Finding | Level | When |
|---|---|---|
| `version.missing` | error | checked, but 2026-07-28 is not spoken |
| `discover.` / `tools.` + field | error | missing or of the wrong type by the schema: `resultType` text, `ttlMs` whole number from 0, `cacheScope` public or private, `capabilities` object, `supportedVersions` list of texts, `tools` list. Inside capabilities and tools nothing is checked |
| `discover.serverInfo` | warning, error if malformed | in `_meta`; name and version are texts |
| `discover.refused` | error | our right question got -32020 or -32021; a proxy may drop `Mcp-*` headers |
| `tools.unanswered` | error | tools announced, `tools/list` without result |
| `unknown-version` | error | not -32022 with `supported` and `requested`, HTTP 400 (also for discover answered with -32022) |
| `wrong-header`, `unknown-method` | error | not -32020 with 400; not -32601 with 404 (stdio: the code alone) |
| `draft-code` | error, replaces the one above | -32004 or -32001, numbers of a draft |
| `answer.id`, `answer.jsonrpc`, `answer.content-type` | error | on a result or -32022; an error may lack the id; no `Content-Type` at all counts too |
| `answer.status`, `answer.both` | error | a result with an HTTP status outside 2xx, or 202; `error` beside `result`, even null |
| `session-id` | warning | `Mcp-Session-Id` on a new result |
| `initialize-refusal` | warning | new only, and the error to `initialize` names none of its new versions; not for 401, 403 |
| `initialize.` + `protocolVersion`, `capabilities`, `serverInfo` | error | missing or of the wrong type; a version that is none of the four older ones or 2024-10-07, which the official clients still take |
| `versions.not-served` | warning | see above |
| `fallback` | HTTP: error; 3xx and stdio: warning | a client that speaks both cannot fall back: discover got 401, 403, 5xx, silence, a cut, 2xx without JSON-RPC, or 2xx with a `Content-Type` that clients do not read. stdio: `initialize` works only in a new process |
| `fallback.slow` | warning | stdio: silence to discover, every such client waits |
| `stdout`, `shutdown` | error, warning | a line that is no message; process goes on after its input closed |
| `redirect` | error | 3xx and nothing else: give the new address |
| `change.*` | advice | only `legacy`: always `discover`, `requests`, `results`, `input`; HTTP `headers`; when seen `session`, `logging`, `tasks`, `subscriptions` (`listChanged` or `subscribe` true), `transport` (`http+sse`) |

**Clients** (measured with the official client 2.6.0, `test/official.test.ts`). `new`: fails without a usable discover result (version, capabilities, `answer.*`) or with any `tools.*`; unclear with another `discover.*` error; else works. `old`: works with `initialize` and no error in it; `http+sse` unclear. `both`: as `new` if discover showed new versions; else as `old`, but fails or unclear with `fallback` (3xx and stdio unclear), and unclear after `discover.refused`.

Each finding: what was seen, what to change, a link into the official text. Our own words, each once, errors first. `redirect` names the target without its query values.

## Limits against hostile input
- 1,000,000 bytes for each answer (stdio: for each process), then `too-large`. Standard error is thrown away. HTTP: at most four time limits a server. stdio: closed input, one second, SIGTERM, one second, SIGKILL, with all children (Windows: `taskkill /T /F`). After 1,000 broken messages a process is not read further. When our own command is stopped, the servers it started end too; one that belongs to another user is left behind after one more second.
- Text of the server reaches the report only as versions and as `server.name` and `version`: control and format characters removed, 100 characters. Its error texts are never shown; an assistant may read the report.
- Commands start without a shell. Commands in a list run only with `--run-commands`: a settings file from a stranger must not start programs. `${...}` is not filled in; the entry is skipped.
- Header values, query values and arguments are never printed, nor a header name that is written wrong. The path of an address is printed. A header given twice is refused. Our own headers cannot be replaced. User names in an address are refused.
- A list: 10 MB, 100,000 servers. One host is never asked about two servers at once.

## The count over the registry (written, not run)
```sh
node scripts/registry.ts list https://registry.modelcontextprotocol.io servers.txt
node scripts/registry.ts check servers.txt results.jsonl   # quick; goes on where it stopped (name and target)
node scripts/registry.ts count results.jsonl
```
Active servers, each address once, none with `{variables}`. Not part of the package. It contacts servers of other people, so it is only ever started by hand.

## What it does not do
No login flow, no ports that `fetch` refuses (such as 6000; the report says `bad port`), no `.cmd` file on Windows without `cmd /c` before it (such as `npx`), no test of tools, resources or prompts, no security test, no deep schema check, no WebSocket, no change to your code. "Works" means: can connect and list tools.
