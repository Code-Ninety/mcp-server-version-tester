import type { Finding, Level } from './types.ts';

/** One thing a check saw: an id of the table, what to put in its message, and another level. */
export interface Seen {
  id: FindingId;
  what?: string;
  level?: Level;
}

const SPEC = 'https://modelcontextprotocol.io/specification/2026-07-28/';
const VERSIONING = 'basic/versioning#protocol-version-negotiation';
const OLDER_CLIENTS = 'basic/versioning#backward-compatibility-with-initialization-based-versions';
const DISCOVER = 'server/discover#response';
const TOOLS = 'server/tools#listing-tools';
const TTL = 'server/utilities/caching#time-to-live-ttl-field';
const SCOPE = 'server/utilities/caching#cache-scope-field';
const HEADERS = 'basic/transports/streamable-http#server-validation';
const HTTP_OLD = 'basic/transports/streamable-http#backward-compatibility';
const CHANGES = 'changelog#major-changes';
const RESPONSES = 'basic/index#result-responses';
const CODES = 'basic/index#error-codes';

type Entry = readonly [level: Level, message: string, fix: string, spec: string];

/** A required field of a result. `{what}` is not needed: the id names the field. */
const field = (method: string, name: string, type: string, spec: string): Entry => [
  'error',
  `The result of \`${method}\` has no \`${name}\`, or it is not ${type}.`,
  `Send \`${name}\` as ${type} in every result of \`${method}\`.`,
  spec,
];

/** Every finding there is, each once. */
export const FINDINGS = {
  'version.missing': [
    'error',
    'The server does not speak 2026-07-28.',
    'Add 2026-07-28: update your MCP library or answer `server/discover` yourself.',
    VERSIONING,
  ],
  'discover.resultType': field('server/discover', 'resultType', 'a text', DISCOVER),
  'discover.ttlMs': field('server/discover', 'ttlMs', 'a whole number from 0', TTL),
  'discover.cacheScope': field('server/discover', 'cacheScope', '"public" or "private"', SCOPE),
  'discover.capabilities': field('server/discover', 'capabilities', 'an object', DISCOVER),
  'discover.supportedVersions': field(
    'server/discover',
    'supportedVersions',
    'a list of texts',
    DISCOVER,
  ),
  'discover.serverInfo': [
    'warning',
    'The result of `server/discover` does not name the server with a name and a version.',
    'Put `name` and `version` into `_meta["io.modelcontextprotocol/serverInfo"]`.',
    DISCOVER,
  ],
  'discover.refused': [
    'error',
    'A rightly written `server/discover` was refused with error {what}.',
    'Check that your server, and every proxy before it, passes the `Mcp-*` headers on.',
    HEADERS,
  ],
  'tools.resultType': field('tools/list', 'resultType', 'a text', TOOLS),
  'tools.tools': field('tools/list', 'tools', 'a list', TOOLS),
  'tools.ttlMs': field('tools/list', 'ttlMs', 'a whole number from 0', TTL),
  'tools.cacheScope': field('tools/list', 'cacheScope', '"public" or "private"', SCOPE),
  'tools.unanswered': [
    'error',
    'The server announces tools, but `tools/list` gave no result.',
    'Answer `tools/list`, or take `tools` out of the capabilities.',
    TOOLS,
  ],
  'unknown-version': [
    'error',
    'A request with an unknown version was not refused the prescribed way.',
    'Answer it with error -32022, `data.supported` and `data.requested`, and on HTTP status 400.',
    VERSIONING,
  ],
  'wrong-header': [
    'error',
    'A request whose `Mcp-Method` header does not fit its body was not refused the prescribed way.',
    'Compare the headers with the body and answer with HTTP 400 and error -32020.',
    HEADERS,
  ],
  'unknown-method': [
    'error',
    'An unknown method was not refused the prescribed way.',
    'Answer it with error -32601, and on HTTP with status 404.',
    CODES,
  ],
  'draft-code': [
    'error',
    'The server uses error {what}, a number of a draft of the specification.',
    'Use -32022 for an unknown version and -32020 for a wrong header.',
    CODES,
  ],
  'answer.id': [
    'error',
    'An answer does not carry the id of its request.',
    'Copy the id of the request into the answer, with the same type.',
    RESPONSES,
  ],
  'answer.jsonrpc': [
    'error',
    'An answer does not say `"jsonrpc": "2.0"`.',
    'Send `"jsonrpc": "2.0"` in every message.',
    RESPONSES,
  ],
  'answer.both': [
    'error',
    'An answer holds both `result` and `error`.',
    'Send one of the two. A right answer has no `error` at all, not even null.',
    RESPONSES,
  ],
  'answer.status': [
    'error',
    'A result came with HTTP status {what}, so clients do not read it.',
    'Send results with HTTP status 200.',
    'basic/transports/streamable-http#receiving-messages',
  ],
  'answer.content-type': [
    'error',
    'An answer came with a `Content-Type` that clients do not read.',
    'Send `application/json` or `text/event-stream`.',
    'basic/transports/streamable-http#receiving-messages',
  ],
  'session-id': [
    'warning',
    'A result of 2026-07-28 carries an `Mcp-Session-Id`.',
    'Send no session id to clients of 2026-07-28: the protocol has no sessions any more.',
    CHANGES,
  ],
  'initialize-refusal': [
    'warning',
    'The refusal of `initialize` does not name a version that the server speaks.',
    'Name your versions in the error, so that older clients can tell their users why.',
    OLDER_CLIENTS,
  ],
  'initialize.protocolVersion': field(
    'initialize',
    'protocolVersion',
    'a version before 2026-07-28',
    OLDER_CLIENTS,
  ),
  'initialize.capabilities': field('initialize', 'capabilities', 'an object', OLDER_CLIENTS),
  'initialize.serverInfo': field(
    'initialize',
    'serverInfo',
    'an object with `name` and `version`',
    OLDER_CLIENTS,
  ),
  'versions.not-served': [
    'warning',
    'The server names version {what}, but refused it when asked.',
    'Name only the versions that you answer.',
    VERSIONING,
  ],
  fallback: [
    'error',
    'A client that speaks both cannot fall back to `initialize`: `server/discover` ended in {what}.',
    'Answer the unknown `server/discover` with a JSON-RPC error, such as -32601.',
    OLDER_CLIENTS,
  ],
  'fallback.slow': [
    'warning',
    'The server stays silent to `server/discover`, so every client that speaks both has to wait.',
    'Answer an unknown method at once with error -32601.',
    'basic/transports/stdio#backward-compatibility',
  ],
  stdout: [
    'error',
    'Standard output holds a line that is no MCP message.',
    'Write logs to standard error; standard output is for messages only.',
    'basic/transports/stdio#receiving-messages',
  ],
  shutdown: [
    'warning',
    'The process goes on after its input was closed.',
    'End the process when standard input closes.',
    'basic/transports/stdio#shutdown',
  ],
  redirect: [
    'error',
    'The server moved the address to {what}.',
    'Give users the new address: clients need not follow a redirect.',
    'basic/transports/streamable-http#security-%26-endpoint',
  ],
  'change.discover': [
    'advice',
    'Change for 2026-07-28: there is no `initialize` handshake any more.',
    'Implement `server/discover`, and keep `initialize` for older clients.',
    CHANGES,
  ],
  'change.requests': [
    'advice',
    'Change for 2026-07-28: every request carries its version and the capabilities of the client.',
    'Read them from `_meta` of each request instead of keeping them from the handshake.',
    CHANGES,
  ],
  'change.results': [
    'advice',
    'Change for 2026-07-28: results have new required fields.',
    'Add `resultType` to results, and `ttlMs` and `cacheScope` to lists and `server/discover`.',
    CHANGES,
  ],
  'change.headers': [
    'advice',
    'Change for 2026-07-28: HTTP requests carry `MCP-Protocol-Version` and `Mcp-Method` headers.',
    'Check them against the body, and let proxies and CORS rules pass them.',
    'basic/transports/streamable-http#standard-request-headers',
  ],
  'change.input': [
    'advice',
    'Change for 2026-07-28: a server no longer sends requests of its own to the client.',
    'Ask for input by returning a result that says which input is required.',
    CHANGES,
  ],
  'change.session': [
    'advice',
    'Change for 2026-07-28: there are no sessions and no `Mcp-Session-Id`.',
    'Keep state in handles that your tools return and take again.',
    CHANGES,
  ],
  'change.logging': [
    'advice',
    'Change for 2026-07-28: the `logging` feature is deprecated.',
    'Write logs to standard error or send them to your own telemetry.',
    'changelog#deprecated',
  ],
  'change.tasks': [
    'advice',
    'Change for 2026-07-28: tasks left the core protocol and are an extension now.',
    'Move to the tasks extension.',
    CHANGES,
  ],
  'change.subscriptions': [
    'advice',
    'Change for 2026-07-28: change notices are asked for with `subscriptions/listen`.',
    'Replace `resources/subscribe` and notices sent on your own by `subscriptions/listen`.',
    CHANGES,
  ],
  'change.transport': [
    'advice',
    'The server only has the HTTP+SSE transport of 2024-11-05.',
    'Move to Streamable HTTP: one address that takes POST requests.',
    HTTP_OLD,
  ],
} satisfies Record<string, Entry>;

export type FindingId = keyof typeof FINDINGS;

const ORDER: Record<Level, number> = { error: 0, warning: 1, advice: 2 };

/** Writes out what was seen: each id once, errors first. */
export function findingsOf(seen: readonly Seen[]): Finding[] {
  const found = new Map<FindingId, Finding>();
  for (const { id, what = '', level } of seen) {
    if (found.has(id)) continue;
    const [usual, message, fix, spec] = FINDINGS[id];
    found.set(id, {
      id,
      level: level ?? usual,
      message: message.replace('{what}', () => what),
      fix,
      spec: `${SPEC}${spec}`,
    });
  }
  return [...found.values()].sort((a, b) => ORDER[a.level] - ORDER[b.level]);
}
