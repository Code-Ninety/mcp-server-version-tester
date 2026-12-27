/**
 * How a server that follows the official text answers, without any code of this project.
 * A test describes a server by its versions and by the answers in which it goes wrong.
 */

export type Asked =
  | 'discover'
  | 'initialize'
  | 'unknownVersion'
  | 'wrongHeader'
  | 'unknownMethod'
  | 'toolsList'
  | 'other';

type Fields = Record<string, unknown>;

export interface Reply {
  /** HTTP status; stdio has none. */
  status?: number;
  /** `none` sends no body, `bare` a body without a Content-Type. */
  type?: 'json' | 'sse' | 'html' | 'text' | 'none' | 'bare' | (string & {});
  /** "$id" anywhere in it stands for the id of the request. A text is sent as it is. */
  body?: unknown;
  headers?: Record<string, string>;
  /** Messages sent before the answer in an event stream, or on lines before it on stdio. */
  before?: unknown[];
  /** The event stream stays open after the answer. */
  keepOpen?: boolean;
  /** Cuts the connection, or ends the process. */
  drop?: boolean;
  /** No answer at all, connection open. */
  silent?: boolean;
}

export interface Play {
  /** Versions from 2026-07-28 on that the server speaks. */
  modern?: readonly string[];
  /** Older versions that the server speaks, newest first. */
  legacy?: readonly string[];
  capabilities?: Fields;
  /** Hands out an Mcp-Session-Id with the answer to initialize. */
  session?: boolean;
  replies?: { [asked in Asked]?: Reply };
}

export const META = 'io.modelcontextprotocol/';
const serverInfo = { name: 'Weather', version: '1.0.0' };
const KNOWN = ['server/discover', 'tools/list', 'initialize', 'ping'];

export const result = (fields: Fields): Reply => ({
  body: { jsonrpc: '2.0', id: '$id', result: fields },
});
export const error = (status: number, code: number, message: string, data?: unknown): Reply => ({
  status,
  body: {
    jsonrpc: '2.0',
    id: '$id',
    error: data === undefined ? { code, message } : { code, message, data },
  },
});

export const discovered = (fields: Fields = {}): Fields => ({
  resultType: 'complete',
  supportedVersions: ['2026-07-28'],
  capabilities: { tools: {} },
  ttlMs: 3_600_000,
  cacheScope: 'public',
  _meta: { [`${META}serverInfo`]: serverInfo },
  ...fields,
});
export const opened = (fields: Fields = {}): Fields => ({
  protocolVersion: '2025-11-25',
  capabilities: { tools: {} },
  serverInfo,
  ...fields,
});
export const listed = (fields: Fields = {}): Fields => ({
  resultType: 'complete',
  tools: [{ name: 'get_weather', inputSchema: { type: 'object' } }],
  ttlMs: 300_000,
  cacheScope: 'public',
  ...fields,
});
export const without = (fields: Fields, ...names: string[]): Fields =>
  Object.fromEntries(Object.entries(fields).filter(([name]) => !names.includes(name)));

/** Which of our questions a request is, told by the request alone. */
export function kindOf(message: Fields, headers?: Record<string, unknown>): Asked {
  const { method } = message;
  if (method === 'initialize') return 'initialize';
  const asked = versionOf(message);
  if (asked === undefined) return 'other';
  if (asked !== '2026-07-28') return 'unknownVersion';
  if (headers !== undefined && !headersFit(message, headers)) return 'wrongHeader';
  if (method === 'server/discover') return 'discover';
  if (method === 'tools/list') return 'toolsList';
  return KNOWN.includes(String(method)) ? 'other' : 'unknownMethod';
}

/** The answer to one request. `headers` is left out on stdio. */
export function answer(play: Play, message: Fields, headers?: Record<string, unknown>): Reply {
  const wrong = play.replies?.[kindOf(message, headers)];
  if (wrong !== undefined) return fill(wrong, message['id']);
  return fill(rightAnswer(play, message, headers), message['id']);
}

function rightAnswer(play: Play, message: Fields, headers?: Record<string, unknown>): Reply {
  const { modern = [], legacy = [] } = play;
  const asked = versionOf(message);
  if (message['id'] === undefined) return { status: 202, type: 'none' };
  if (asked !== undefined && modern.length > 0) return modernAnswer(play, message, asked, headers);
  if (legacy.length === 0) {
    return error(400, -32022, 'Unsupported protocol version', { supported: modern, requested: '' });
  }
  if (message['method'] === 'initialize') return legacyOpening(play, legacy, message);
  return error(400, -32000, 'Bad Request: Server not initialized');
}

function modernAnswer(
  { modern = [], legacy = [], capabilities = { tools: {} } }: Play,
  message: Fields,
  asked: string,
  headers?: Record<string, unknown>,
): Reply {
  if (headers !== undefined && !headersFit(message, headers)) {
    return error(400, -32020, 'Header mismatch');
  }
  if (!modern.includes(asked)) {
    const data = { supported: [...modern, ...legacy], requested: asked };
    return error(400, -32022, 'Unsupported protocol version', data);
  }
  if (message['method'] === 'server/discover') {
    return result(discovered({ supportedVersions: modern, capabilities }));
  }
  if (message['method'] === 'tools/list') return result(listed());
  return error(404, -32601, 'Method not found');
}

function legacyOpening(play: Play, legacy: readonly string[], message: Fields): Reply {
  const wanted = (message['params'] as Fields)['protocolVersion'];
  const protocolVersion = legacy.find((version) => version === wanted) ?? legacy[0];
  const reply = result(
    opened({ protocolVersion, capabilities: play.capabilities ?? { tools: {} } }),
  );
  return play.session ? { ...reply, headers: { 'mcp-session-id': 'session-1' } } : reply;
}

function versionOf(message: Fields): string | undefined {
  const params = message['params'] as { _meta?: Fields } | undefined;
  const asked = params?._meta?.[`${META}protocolVersion`];
  return typeof asked === 'string' ? asked : undefined;
}

function headersFit(message: Fields, headers: Record<string, unknown>): boolean {
  return (
    headers['mcp-protocol-version'] === versionOf(message) &&
    headers['mcp-method'] === message['method']
  );
}

function fill<T>(value: T, id: unknown): T {
  if (value === '$id') return id as T;
  if (Array.isArray(value)) return value.map((one) => fill(one, id)) as T;
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(Object.entries(value).map(([name, one]) => [name, fill(one, id)])) as T;
}
