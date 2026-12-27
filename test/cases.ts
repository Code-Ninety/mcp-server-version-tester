/**
 * The answer key. Every case is a server that differs from the official text in one place, and what
 * the report has to say about it. `official.test.ts` proves the key without this project's code.
 * https://modelcontextprotocol.io/specification/2026-07-28/basic/versioning
 */
import type { Outcome, Report } from '../src/core/types.ts';
import type { HttpPlay } from './support/http-server.ts';
import { discovered, error, listed, opened, type Reply, result, without } from './support/rules.ts';
import type { StdioPlay } from './support/stdio-server.ts';

export interface Expected {
  state?: Report['state'];
  era?: Report['era'] | undefined;
  versions?: string[];
  /** new, both, old */
  clients?: [Outcome, Outcome, Outcome] | undefined;
  findings?: string[];
}
export interface Case<Play> {
  name: string;
  play: Play;
  expected: Expected;
}

const NEW = '2026-07-28';
const LATER = '2026-11-01';
const MODERN = [NEW];
const LEGACY = ['2025-11-25', '2025-06-18'];
const page: Reply = { type: 'html', body: '<!doctype html><title>Home</title>' };
const empty = (status: number): Reply => ({ status, type: 'none' });

const isModern: Expected = {
  era: 'modern',
  versions: MODERN,
  clients: ['works', 'works', 'fails'],
  findings: [],
};
const isDual: Expected = {
  era: 'dual',
  versions: [...MODERN, ...LEGACY],
  clients: ['works', 'works', 'works'],
  findings: [],
};
const STEPS = ['version.missing', 'change.discover', 'change.requests', 'change.results'];
const isLegacy: Expected = {
  era: 'legacy',
  versions: LEGACY,
  clients: ['fails', 'works', 'works'],
  findings: [...STEPS, 'change.headers', 'change.input'],
};
const plus = (expected: Expected, more: string[], other: Expected = {}): Expected => ({
  ...expected,
  findings: [...(expected.findings ?? []), ...more],
  ...other,
});
const only = (state: Report['state'], ...findings: string[]): Expected => ({
  state,
  era: undefined,
  clients: undefined,
  versions: [],
  findings,
});

const http = (name: string, play: HttpPlay, expected: Expected): Case<HttpPlay> => ({
  name,
  play,
  expected,
});
/** A server for 2026-07-28 that gives one wrong answer. */
const wrong = (name: string, replies: HttpPlay['replies'], ids: string[], other: Expected = {}) =>
  http(name, { modern: MODERN, replies: replies ?? {} }, plus(isModern, ids, other));
/** An older server that answers `server/discover` in a certain way. */
const older = (name: string, discover: Reply, ids: string[] = [], other: Expected = {}) =>
  http(name, { legacy: LEGACY, replies: { discover } }, plus(isLegacy, ids, other));

const maybe: Expected = { clients: ['unclear', 'unclear', 'fails'] };
const broken: Expected = { clients: ['fails', 'fails', 'fails'] };
const noFallback: Expected = { clients: ['fails', 'fails', 'works'] };
const field = (name: string, value: unknown, id: string, other: Expected) =>
  wrong(
    `discover: ${name} is ${JSON.stringify(value) ?? 'missing'}`,
    { discover: result(discovered({ [name]: value })) },
    [id],
    other,
  );

export const HTTP_CASES: Case<HttpPlay>[] = [
  // Who speaks what.
  http('modern', { modern: MODERN }, isModern),
  http('legacy', { legacy: LEGACY }, isLegacy),
  http('both', { modern: MODERN, legacy: LEGACY }, isDual),
  wrong('modern, as an event stream', { discover: { ...result(discovered()), type: 'sse' } }, []),
  http(
    'both, a notification first, streams stay open',
    {
      modern: MODERN,
      legacy: ['2025-11-25'],
      replies: Object.fromEntries(
        [
          ['discover', discovered()] as const,
          ['initialize', opened()] as const,
          ['toolsList', listed()] as const,
        ].map(([asked, fields]) => [
          asked,
          {
            ...result(fields),
            type: 'sse',
            keepOpen: true,
            before: [{ jsonrpc: '2.0', method: 'notifications/message', params: {} }],
          },
        ]),
      ),
    },
    plus(isDual, [], { versions: [NEW, '2025-11-25'] }),
  ),
  http('the oldest version', { legacy: ['2024-11-05'] }, { ...isLegacy, versions: ['2024-11-05'] }),
  http('later than ours', { modern: [LATER] }, later('version.missing')),
  http(
    'later than ours, and older ones',
    { modern: [LATER], legacy: LEGACY },
    {
      era: 'dual',
      versions: [LATER, ...LEGACY],
      clients: ['fails', 'fails', 'works'],
      findings: ['version.missing'],
    },
  ),
  older('the error names older versions only', error(400, -32022, 'No', named(LEGACY))),
  http(
    'the oldest transport',
    { post: empty(405), endpoint: '/messages?id=1' },
    {
      era: 'legacy',
      versions: [],
      clients: ['fails', 'unclear', 'unclear'],
      findings: [...STEPS, 'change.headers', 'change.input', 'change.transport'],
    },
  ),
  http(
    'names an older version that it refuses',
    {
      modern: MODERN,
      legacy: ['2025-11-25'],
      replies: {
        discover: result(discovered({ supportedVersions: [NEW, '2025-11-25', '2025-03-26'] })),
      },
    },
    plus(isDual, ['versions.not-served'], { versions: [NEW, '2025-11-25'] }),
  ),

  // No MCP to see.
  http('login', { post: empty(401) }, only('locked')),
  http('forbidden', { post: { ...page, status: 403 } }, only('locked')),
  http('not found', { post: empty(404) }, only('unreachable')),
  http('gone', { post: empty(410) }, only('unreachable')),
  http('server error', { post: { ...page, status: 502 } }, only('unreachable')),
  http('connection cut', { post: { drop: true } }, only('unreachable')),
  http('silence', { post: { silent: true } }, only('unreachable')),
  http('a web page', { post: page }, only('unreadable')),
  http('broken JSON', { post: { body: '{oops' } }, only('unreadable')),
  http('nothing in it', { post: empty(202) }, only('unreadable')),
  http(
    'moved',
    { post: { ...empty(307), headers: { location: 'https://example.com/mcp' } } },
    only('unreadable', 'redirect'),
  ),

  // server/discover
  wrong(
    'discover: no supportedVersions',
    { discover: result(without(discovered(), 'supportedVersions')) },
    [],
    only('unreadable', 'discover.supportedVersions'),
  ),
  wrong(
    'discover: supportedVersions is a text',
    { discover: result(discovered({ supportedVersions: NEW })) },
    [],
    only('unreadable', 'discover.supportedVersions'),
  ),
  field('capabilities', undefined, 'discover.capabilities', broken),
  field('capabilities', [], 'discover.capabilities', broken),
  field('resultType', undefined, 'discover.resultType', maybe),
  field('resultType', 1, 'discover.resultType', maybe),
  field('ttlMs', undefined, 'discover.ttlMs', maybe),
  field('ttlMs', '3600', 'discover.ttlMs', maybe),
  field('ttlMs', -1, 'discover.ttlMs', maybe),
  field('cacheScope', undefined, 'discover.cacheScope', maybe),
  field('cacheScope', 'shared', 'discover.cacheScope', maybe),
  field('_meta', undefined, 'discover.serverInfo', {}),
  field(
    '_meta',
    { 'io.modelcontextprotocol/serverInfo': { name: 'Weather' } },
    'discover.serverInfo',
    maybe,
  ),
  wrong(
    'answer with another id',
    { discover: { body: { jsonrpc: '2.0', id: 'other', result: discovered() } } },
    ['answer.id'],
    broken,
  ),
  wrong(
    'answer with another JSON-RPC version',
    { discover: { body: { jsonrpc: '1.0', id: '$id', result: discovered() } } },
    ['answer.jsonrpc'],
    broken,
  ),
  wrong(
    'answer with the wrong Content-Type',
    { discover: { ...result(discovered()), type: 'text' } },
    ['answer.content-type'],
    broken,
  ),
  wrong(
    'answer without a Content-Type',
    { discover: { ...result(discovered()), type: 'bare' } },
    ['answer.content-type'],
    broken,
  ),
  ...[202, 400, 500].map((status) =>
    wrong(
      `discover: a result with HTTP status ${status}`,
      { discover: { ...result(discovered()), status } },
      ['answer.status'],
      broken,
    ),
  ),
  wrong(
    'a result with HTTP status 201',
    { discover: { ...result(discovered()), status: 201 } },
    [],
  ),
  wrong(
    'a result with an error beside it',
    { discover: { body: { jsonrpc: '2.0', id: '$id', result: discovered(), error: null } } },
    ['answer.both'],
    broken,
  ),
  wrong(
    'names versions that are words of JavaScript',
    { discover: result(discovered({ supportedVersions: [NEW, 'constructor'] })) },
    [],
    { versions: ['constructor', NEW] },
  ),
  wrong(
    'a session where there are none',
    { discover: { ...result(discovered()), headers: { 'mcp-session-id': 'a' } } },
    ['session-id'],
  ),
  http(
    'refuses a right question',
    { modern: MODERN, legacy: LEGACY, replies: { discover: error(400, -32020, 'Header') } },
    {
      era: 'dual',
      versions: LEGACY,
      clients: ['fails', 'unclear', 'works'],
      findings: ['version.missing', 'discover.refused'],
    },
  ),

  // Errors that the text prescribes.
  http(
    'version error with HTTP 200',
    { modern: [LATER], replies: { discover: error(200, -32022, 'No', named([LATER])) } },
    later('version.missing', 'unknown-version'),
  ),
  wrong('answers an unknown version', { unknownVersion: result(discovered()) }, [
    'unknown-version',
  ]),
  wrong('version error without the versions', { unknownVersion: error(400, -32022, 'No') }, [
    'unknown-version',
  ]),
  wrong(
    'version error with the number of a draft',
    { unknownVersion: error(400, -32004, 'No', named(MODERN)) },
    ['draft-code'],
  ),
  wrong('ignores the headers', { wrongHeader: result(discovered()) }, ['wrong-header']),
  wrong('header error with HTTP 200', { wrongHeader: error(200, -32020, 'No') }, ['wrong-header']),
  wrong('header error with the number of a draft', { wrongHeader: error(400, -32001, 'No') }, [
    'draft-code',
  ]),
  wrong('unknown method with HTTP 200', { unknownMethod: error(200, -32601, 'No') }, [
    'unknown-method',
  ]),
  wrong('unknown method, empty 404', { unknownMethod: empty(404) }, ['unknown-method']),
  older('draft number for the version error', error(400, -32004, 'No', named(MODERN)), [
    'draft-code',
  ]),

  // tools/list
  ...['resultType', 'tools', 'ttlMs', 'cacheScope'].map((name) =>
    wrong(
      `tools/list: no ${name}`,
      { toolsList: result(without(listed(), name)) },
      [`tools.${name}`],
      broken,
    ),
  ),
  wrong('tools/list fails', { toolsList: error(500, -32603, 'No') }, ['tools.unanswered'], broken),
  http(
    'no tools announced, none asked for',
    { modern: MODERN, capabilities: {}, replies: { toolsList: error(404, -32601, 'No') } },
    isModern,
  ),

  wrong(
    'tools/list: a result with HTTP status 500',
    { toolsList: { ...result(listed()), status: 500 } },
    ['answer.status'],
    broken,
  ),

  // initialize
  wrong('refuses initialize without a word', { initialize: empty(404) }, ['initialize-refusal']),
  wrong(
    'refuses initialize and names no version',
    { initialize: error(400, -32601, 'Method not found') },
    ['initialize-refusal'],
  ),
  wrong(
    'refuses initialize and names the version in the text',
    { initialize: error(400, -32600, 'This server speaks 2026-07-28.') },
    [],
  ),
  http(
    'initialize: no protocolVersion',
    { legacy: LEGACY, replies: { initialize: result(without(opened(), 'protocolVersion')) } },
    only('unreadable', 'initialize.protocolVersion'),
  ),
  ...[
    ['no capabilities', without(opened(), 'capabilities'), 'initialize.capabilities'] as const,
    ['no serverInfo', without(opened(), 'serverInfo'), 'initialize.serverInfo'] as const,
    [
      'a name without a version',
      opened({ serverInfo: { name: 'Weather' } }),
      'initialize.serverInfo',
    ] as const,
  ].map(([name, fields, id]) =>
    http(
      `initialize: ${name}`,
      { legacy: LEGACY, replies: { initialize: result(fields) } },
      plus(isLegacy, [id], { ...broken, versions: ['2025-11-25'] }),
    ),
  ),
  ...[[NEW, []] as const, ['1.0', ['1.0']] as const].map(([protocolVersion, versions]) =>
    http(
      `initialize: gives version ${protocolVersion}`,
      { legacy: LEGACY, replies: { initialize: result(opened({ protocolVersion })) } },
      plus(isLegacy, ['initialize.protocolVersion'], { ...broken, versions: [...versions] }),
    ),
  ),
  http(
    'initialize: gives the version before the first of ours, which clients still take',
    { legacy: LEGACY, replies: { initialize: result(opened({ protocolVersion: '2024-10-07' })) } },
    { ...isLegacy, versions: ['2024-10-07'] },
  ),
  http(
    'initialize: a result with HTTP status 400',
    { legacy: LEGACY, replies: { initialize: { ...result(opened()), status: 400 } } },
    plus(isLegacy, ['answer.status'], { ...broken, versions: ['2025-11-25'] }),
  ),
  http(
    'an older server with everything that changed',
    {
      legacy: LEGACY,
      session: true,
      capabilities: { logging: {}, resources: { subscribe: true }, tasks: {} },
    },
    plus(isLegacy, ['change.session', 'change.logging', 'change.subscriptions', 'change.tasks']),
  ),

  // Can a client that speaks both fall back?
  older('method not found, 404', error(404, -32601, 'No')),
  older('method not found, 200', error(200, -32601, 'No')),
  older('discover: 500', { ...page, status: 500 }, ['fallback'], noFallback),
  older('discover: login', empty(401), ['fallback'], noFallback),
  older('discover: a web page', page, ['fallback'], noFallback),
  older('discover: nothing in it', empty(202), ['fallback'], noFallback),
  older(
    'discover: refused as plain text with status 200',
    { ...error(200, -32601, 'No'), type: 'text' },
    ['fallback'],
    noFallback,
  ),
  older('discover: refused as plain text with status 400', {
    ...error(400, -32601, 'No'),
    type: 'text',
  }),
  older('discover: silence', { silent: true }, ['fallback'], noFallback),
  older('discover: connection cut', { drop: true }, ['fallback'], noFallback),
  older('discover: moved', { ...empty(302), headers: { location: '/x' } }, ['fallback'], {
    clients: ['fails', 'unclear', 'works'],
  }),
];

const STDIO_LEGACY = plus(isLegacy, [], { findings: [...STEPS, 'change.input'] });

export const STDIO_CASES: Case<StdioPlay>[] = [
  { name: 'modern', play: { modern: MODERN }, expected: isModern },
  { name: 'legacy', play: { legacy: LEGACY }, expected: STDIO_LEGACY },
  { name: 'both', play: { modern: MODERN, legacy: LEGACY }, expected: isDual },
  {
    name: 'silent when asked something new',
    play: { legacy: LEGACY, replies: { discover: { silent: true } } },
    expected: plus(STDIO_LEGACY, ['fallback.slow']),
  },
  {
    name: 'ends when asked something new',
    play: { legacy: LEGACY, replies: { discover: { drop: true } } },
    expected: plus(STDIO_LEGACY, ['fallback'], { clients: ['fails', 'unclear', 'works'] }),
  },
  {
    name: 'writes other lines to standard output',
    play: { modern: MODERN, noise: ['Server started', '{"level":"info"}'] },
    expected: plus(isModern, ['stdout']),
  },
  {
    name: 'goes on when its input is closed',
    play: { modern: MODERN, stubborn: true },
    expected: plus(isModern, ['shutdown']),
  },
  {
    name: 'answers an unknown method',
    play: { modern: MODERN, replies: { unknownMethod: result({ resultType: 'complete' }) } },
    expected: plus(isModern, ['unknown-method']),
  },
  {
    name: 'refuses initialize without naming a version',
    play: { modern: MODERN, replies: { initialize: error(400, -32601, 'Method not found') } },
    expected: plus(isModern, ['initialize-refusal']),
  },
  {
    name: 'ends at once',
    play: { replies: { discover: { drop: true }, initialize: { drop: true } } },
    expected: only('unreachable'),
  },
];

function later(...findings: string[]): Expected {
  return { era: 'modern', versions: [LATER], clients: ['fails', 'fails', 'fails'], findings };
}
function named(supported: string[]) {
  return { supported, requested: NEW };
}
