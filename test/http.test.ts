import { afterEach, describe, expect, test } from 'vitest';
import { checkServer, checkServers } from '../src/check.ts';
import type { CheckOptions } from '../src/core/types.ts';
import { HTTP_CASES } from './cases.ts';
import { expectReport } from './support/expect.ts';
import { type HttpPlay, playHttp } from './support/http-server.ts';
import { discovered, opened, result } from './support/rules.ts';

const NEW = '2026-07-28';
const open: { close(): Promise<void> }[] = [];
afterEach(async () => {
  await Promise.all(open.splice(0).map((server) => server.close()));
});
async function play(what: HttpPlay) {
  const server = await playHttp(what);
  open.push(server);
  return server;
}
async function check(what: HttpPlay, options: CheckOptions = {}, headers = {}) {
  const server = await play(what);
  const report = await checkServer({ url: server.url, headers }, { timeoutMs: 400, ...options });
  return { report, seen: server.seen, asked: server.seen.map(({ asked, verb }) => asked ?? verb) };
}

describe('the answer key', () => {
  test.each(HTTP_CASES)('$name', async (one) => {
    const { report } = await check(one.play);
    expectReport(report, one.expected);
  });
});

describe('what is asked', () => {
  test('of a new server', async () => {
    const { asked } = await check({ modern: [NEW] });
    const all = ['discover', 'initialize', 'unknownVersion', 'wrongHeader', 'unknownMethod'];
    expect(asked.sort()).toEqual([...all, 'toolsList'].sort());
  });
  test('of an older server: every older version', async () => {
    const { seen } = await check({ legacy: ['2025-06-18'] });
    const versions = seen
      .filter(({ asked }) => asked === 'initialize')
      .map(({ message = {} }) => (message['params'] as Record<string, string>)['protocolVersion']);
    expect(versions.sort()).toEqual(['2024-11-05', '2025-03-26', '2025-11-25']);
  });
  test('quick: two questions', async () => {
    const both = { modern: [NEW], legacy: ['2025-11-25'] };
    const { asked, report } = await check(both, { quick: true });
    expect(asked.sort()).toEqual(['discover', 'initialize']);
    expect(report.versions).toEqual([NEW, '2025-11-25']);
  });
  test('never calls a tool, reads a resource or gets a prompt', async () => {
    const { seen } = await check({ modern: [NEW], legacy: ['2025-11-25'] });
    const methods = new Set(seen.map(({ message }) => message?.['method']));
    const fine = ['server/discover', 'initialize', 'tools/list'];
    expect([...methods].filter((one) => !fine.includes(String(one)))).toEqual([
      'mcp-server-version-tester/unknown',
    ]);
  });
  test('closes every session that it opened', async () => {
    const { seen } = await check({ legacy: ['2025-11-25', '2025-06-18'], session: true });
    const closed = seen.filter(({ verb }) => verb === 'DELETE');
    expect(closed).toHaveLength(4);
    expect(closed.every(({ headers }) => headers['mcp-session-id'] === 'session-1')).toBe(true);
  });
  test('each question has its own id', async () => {
    const { seen } = await check({ modern: [NEW], legacy: ['2025-11-25'] });
    const ids = seen.map(({ message }) => message?.['id']);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

test('a time limit with a fraction', async () => {
  const { report } = await check({ modern: [NEW] }, { timeoutMs: 1500.5 });
  expect(report.state).toBe('checked');
});

describe('headers', () => {
  test('go along with every request, and into no report', async () => {
    const server = await play({ modern: [NEW], legacy: ['2025-11-25'], session: true });
    const url = `${server.url}?key=top-secret&b=2#part`;
    const report = await checkServer({ url, headers: { Authorization: 'Bearer top-secret' } });
    expect(server.seen.every(({ headers }) => headers.authorization === 'Bearer top-secret')).toBe(
      true,
    );
    expect(server.seen[0]?.path).toBe('/mcp?key=top-secret&b=2');
    expect(report.target).toBe(`${server.url}?key=…&b=…`);
    expect(JSON.stringify(report)).not.toContain('top-secret');
  });
  test.each([
    'Accept',
    'content-type',
    'MCP-Protocol-Version',
    'Mcp-Method',
    'mcp-session-id',
    'Host',
    'Content-Length',
    'bad name',
  ])('refuses %s', async (name) => {
    const target = { url: 'http://127.0.0.1:9/', headers: { [name]: 'x' } };
    await expect(checkServer(target)).rejects.toThrow(TypeError);
  });
  test('a wrong value is refused without repeating it', async () => {
    const target = { url: 'http://127.0.0.1:9/', headers: { 'X-Key': 'secret\nvalue' } };
    const failure = await checkServer(target).catch((error: Error) => error);
    expect(failure).toBeInstanceOf(TypeError);
    expect(String(failure)).toContain('X-Key');
    expect(String(failure)).not.toContain('secret');
  });
});

test.each([
  'ftp://example.com/',
  'file:///etc/passwd',
  'localhost:3000',
  '',
  'http://',
  'http://a:b@127.0.0.1/',
])('refuses the address %j', async (url) => {
  await expect(checkServer({ url })).rejects.toThrow(TypeError);
});

describe('hostile servers', () => {
  test('a redirect is reported and not followed', async () => {
    const elsewhere = await play({ modern: [NEW] });
    const location = `${elsewhere.url}?token=top-secret`;
    const moved = { status: 308, type: 'none', headers: { location } };
    const { report } = await check({ post: moved }, {}, { Authorization: 'Bearer a' });
    expect(elsewhere.seen).toEqual([]);
    expect(report.findings[0]?.message).toContain(elsewhere.url);
    expect(JSON.stringify(report)).not.toContain('top-secret');
  });
  test('the old transport may not send us to another host', async () => {
    const elsewhere = await play({ legacy: ['2024-11-05'] });
    await check({ post: { status: 405, type: 'none' }, endpoint: elsewhere.url });
    expect(elsewhere.seen).toEqual([]);
  });
  test('an answer over a million bytes is not read', async () => {
    const instructions = 'x'.repeat(1_100_000);
    const { report } = await check({
      modern: [NEW],
      replies: { discover: result(discovered({ instructions })) },
    });
    expect(report.state).toBe('unreadable');
  });
  test('an endless stream is left at the limit', async () => {
    const before = Array.from({ length: 1200 }, () => ({
      jsonrpc: '2.0',
      method: 'x'.repeat(1000),
    }));
    const stream = { ...result(opened()), type: 'sse', before, keepOpen: true };
    const { report } = await check({ post: stream }, { timeoutMs: 5000 });
    expect(report.state).toBe('unreadable');
  });
  test('silence costs at most four time limits', async () => {
    const start = performance.now();
    const silent = { silent: true };
    await check({
      modern: [NEW],
      legacy: ['2025-11-25'],
      session: true,
      replies: {
        unknownVersion: silent,
        unknownMethod: silent,
        wrongHeader: silent,
        toolsList: silent,
      },
    });
    expect(performance.now() - start).toBeLessThan(4 * 400);
  });
  test('answers as soon as the answer is there, not at the end of the stream', async () => {
    const stream = (fields: object) => ({ ...result({ ...fields }), type: 'sse', keepOpen: true });
    const start = performance.now();
    const replies = { discover: stream(discovered()), initialize: stream(opened()) };
    const { report } = await check({ replies }, { quick: true, timeoutMs: 5000 });
    expect(report.era).toBe('dual');
    expect(performance.now() - start).toBeLessThan(10_000);
  });
});

describe('many servers', () => {
  test('a few at a time, every one once, one at a time for a host', async () => {
    const [one, two] = [await play({ modern: [NEW] }), await play({ legacy: ['2025-11-25'] })];
    const targets = ['a', 'b', 'c'].flatMap((path) => [
      { url: `${one.url}/${path}` },
      { url: `${two.url}/${path}` },
    ]);
    const done: number[] = [];
    for await (const { index, report } of checkServers(targets, { parallel: 4 })) {
      done.push(index);
      expect(report.era).toBe(index % 2 === 0 ? 'modern' : 'legacy');
    }
    expect(done.sort()).toEqual([0, 1, 2, 3, 4, 5]);
    // No question for one address between two questions for another one on the same host.
    const paths = one.seen.map(({ path }) => path).filter((path, at, all) => path !== all[at - 1]);
    expect(paths).toHaveLength(3);
  });
  test('stops asking when nobody listens any more', async () => {
    const server = await play({ modern: [NEW] });
    const targets = Array.from({ length: 50 }, (_, at) => ({ url: `${server.url}/${at}` }));
    for await (const _ of checkServers(targets, { quick: true, parallel: 1 })) break;
    await new Promise((done) => setTimeout(done, 100));
    expect(server.seen.length).toBeLessThanOrEqual(4);
  });
  test('a name from the list stands in the report', async () => {
    const { url } = await play({ modern: [NEW] });
    for await (const { report } of checkServers([{ name: 'weather', url }], { quick: true })) {
      expect(report.name).toBe('weather');
    }
  });
});
