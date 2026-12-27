import { afterEach, describe, expect, test } from 'vitest';
import { run } from '../src/command.ts';
import type { Report } from '../src/core/types.ts';
import { readText } from '../src/read.ts';
import { type HttpPlay, playHttp } from './support/http-server.ts';
import { stdioCommand } from './support/stdio-server.ts';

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
async function command(args: string[], files: Record<string, string> = {}) {
  let [out, err, served] = ['', '', false];
  const code = await run(args, {
    version: '1.2.3',
    read: async (path) => {
      const text = files[path];
      if (text === undefined) throw new Error(`No such file: ${path}`);
      return text;
    },
    out: (text) => {
      out += text;
    },
    err: (text) => {
      err += text;
    },
    serve: async () => {
      served = true;
    },
  });
  return { code, out, err, served };
}

describe('one server', () => {
  test('that speaks 2026-07-28: 0', async () => {
    const { url } = await play({ modern: [NEW] });
    const { code, out, err } = await command([url]);
    expect([code, err]).toEqual([0, '']);
    expect(out).toContain(url);
    expect(out).toContain('Weather 1.0.0');
    expect(out).toContain('Speaks 2026-07-28');
  });
  test('that does not: 1, what breaks, and what to change', async () => {
    const { url } = await play({ legacy: ['2025-11-25', '2025-06-18'] });
    const { code, out } = await command([url]);
    expect(code).toBe(1);
    expect(out).toContain('Speaks 2025-11-25, 2025-06-18');
    expect(out).toMatch(/only 2026-07-28 +fails/);
    expect(out).toMatch(/both +works/);
    expect(out).toMatch(/older versions only +works/);
    expect(out).toContain('version.missing');
    expect(out).toContain('change.discover');
    expect(out).toContain('https://modelcontextprotocol.io/specification/2026-07-28/');
    // Nothing that a terminal would act on.
    expect([...out].every((unit) => unit === '\n' || unit >= ' ')).toBe(true);
  });
  test('that cannot be reached: 2', async () => {
    const { url } = await play({ post: { status: 404, type: 'none' } });
    const { code, out } = await command([url]);
    expect(code).toBe(2);
    expect(out).toContain('unreachable');
    expect(out).toContain('HTTP status 404');
  });
  test('and why: nothing listens, a port that fetch refuses, a command that is not there', async () => {
    const { url, close } = await playHttp({});
    await close();
    expect((await command([url])).out).toContain('ECONNREFUSED');
    expect((await command(['http://127.0.0.1:6000/'])).out).toContain('bad port');
    expect((await command(['--', 'no-such-command-here'])).out).toContain('ENOENT');
    expect((await command(['--', process.execPath, '-e', 'process.exit(3)'])).out).toContain(
      'exit code 3',
    );
  });
  test('that asks for a login: 2, and how to give one', async () => {
    const { url } = await play({ post: { status: 401, type: 'none' } });
    const { code, out } = await command([url]);
    expect(code).toBe(2);
    expect(out).toContain('--header');
  });
  test('started by a command', async () => {
    const { code, out } = await command(['--json', '--', ...stdioCommand({ modern: [NEW] })]);
    const [report] = JSON.parse(out) as Report[];
    expect([code, report?.transport, report?.era]).toEqual([0, 'stdio', 'modern']);
  });
  test('options behind -- belong to the server', async () => {
    const { code, out } = await command(['--', process.execPath, '--version']);
    expect(code).toBe(2);
    expect(out).toContain('(1 argument)');
  });
  test('headers', async () => {
    const { url, seen } = await play({ modern: [NEW] });
    await command([url, '--quick', '--header', 'Authorization: Bearer a:b', '--header', 'X-A:1']);
    expect(seen).toHaveLength(2);
    expect(seen[0]?.headers).toMatchObject({ authorization: 'Bearer a:b', 'x-a': '1' });
  });
});

describe('a list', () => {
  test('gives one line for each server and the highest code', async () => {
    const [one, two] = [await play({ modern: [NEW] }), await play({ legacy: ['2025-11-25'] })];
    const files = { 'list.txt': `${one.url} new one\n${two.url}\n` };
    const { code, out } = await command(['--list', 'list.txt'], files);
    expect(code).toBe(1);
    const lines = out.trimEnd().split('\n');
    expect(lines.find((line) => line.startsWith('new one'))).toMatch(/2026-07-28/);
    expect(lines.find((line) => line.startsWith(two.url))).toMatch(/2025-11-25/);
    expect(out).toContain('1 of 2 servers speak 2026-07-28');
  });
  test('as JSON, in the order of the list', async () => {
    const [one, two] = [await play({ modern: [NEW] }), await play({ legacy: ['2025-11-25'] })];
    const files = { '-': `${two.url}\n${one.url}\n${two.url}/2\n` };
    const { out } = await command(['--json', '--quick', '--list', '-'], files);
    expect((JSON.parse(out) as Report[]).map(({ era }) => era)).toEqual([
      'legacy',
      'modern',
      'legacy',
    ]);
  });
  test('names what was not checked, and answers 2', async () => {
    const { url } = await play({ modern: [NEW] });
    const servers = { web: { url }, local: { command: 'node' } };
    const files = { 'mcp.json': JSON.stringify({ mcpServers: servers }) };
    const { code, out } = await command(['--list', 'mcp.json'], files);
    expect(code).toBe(2);
    expect(out).toMatch(/local.*--run-commands/);
  });
});

describe('wrong use: 2, on standard error', () => {
  test.each([
    [[]],
    [['http://127.0.0.1:1/', 'http://127.0.0.1:2/']],
    [['--']],
    [['--unknown']],
    [['--list', 'none.txt']],
    [['--list', 'a', 'http://127.0.0.1:1/']],
    [['ftp://127.0.0.1/']],
    [['node', 'server.js']],
    [['--timeout', '0', 'http://127.0.0.1:1/']],
    [['--timeout', 'x', 'http://127.0.0.1:1/']],
    [['--timeout', '601', 'http://127.0.0.1:1/']],
    [['--parallel', '33', '--list', 'a']],
    [['--header', 'no colon', 'http://127.0.0.1:1/']],
    [['--header', 'A: b', '--', 'node']],
    [['--run-commands', 'http://127.0.0.1:1/']],
    [['--header', 'A: b', '--header', 'a: c', 'http://127.0.0.1:1/']],
  ])('%j', async (args) => {
    const { code, out, err } = await command(args, { a: 'http://127.0.0.1:1/' });
    expect([code, out]).toEqual([2, '']);
    expect(err).not.toBe('');
  });
});

test('a header that is written wrong is not repeated: it may hold a key', async () => {
  for (const header of ['Authorization Basic top-secret:x', 'top-secret']) {
    const { code, err } = await command(['http://127.0.0.1:1/', '--header', header]);
    expect(code).toBe(2);
    expect(err).not.toContain('top-secret');
  }
});

test('version, help, and the MCP server', async () => {
  expect(await command(['--version'])).toMatchObject({ code: 0, out: '1.2.3\n' });
  const { code, out } = await command(['--help']);
  expect(code).toBe(0);
  for (const word of [
    '--list',
    '--json',
    '--quick',
    '--timeout',
    '--parallel',
    '--header',
    '--run-commands',
    'Exit codes',
  ]) {
    expect(out).toContain(word);
  }
  expect(await command(['mcp'])).toMatchObject({ code: 0, served: true, out: '' });
});

describe('reading', () => {
  const chunks = async function* (...all: Uint8Array[]) {
    yield* all;
  };
  test('stops at the limit and at bytes that are not UTF-8', async () => {
    await expect(readText(chunks(new Uint8Array(6)), 5)).rejects.toThrow('larger than 5');
    await expect(readText(chunks(Uint8Array.of(0xff)), 5)).rejects.toThrow('not UTF-8');
    const euro = Buffer.from('€');
    expect(await readText(chunks(euro.subarray(0, 1), euro.subarray(1)), 5)).toBe('€');
  });
});
