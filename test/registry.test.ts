import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterAll, expect, test } from 'vitest';
import { playHttp } from './support/http-server.ts';

const folder = mkdtempSync(join(tmpdir(), 'registry-'));
afterAll(() => rmSync(folder, { recursive: true, force: true }));
const [list, results] = [join(folder, 'servers.txt'), join(folder, 'results.jsonl')];
const script = (...args: string[]) =>
  promisify(execFile)(process.execPath, ['scripts/registry.ts', ...args]);

/** A registry on this computer, in the shape of the official one, two pages long. */
async function playRegistry(pages: object[][]) {
  const asked: string[] = [];
  const server = createServer((request, response) => {
    asked.push(request.url ?? '');
    const page = Number(new URL(request.url ?? '', 'http://a').searchParams.get('cursor') ?? 0);
    const nextCursor = page + 1 < pages.length ? { nextCursor: String(page + 1) } : {};
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify({ servers: pages[page], metadata: { count: 1, ...nextCursor } }));
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, asked, server };
}
const entry = (name: string, urls: string[], status = 'active') => ({
  server: { name, remotes: urls.map((url) => ({ type: 'streamable-http', url })) },
  _meta: { 'io.modelcontextprotocol.registry/official': { status } },
});

test('list, check, go on where it stopped, count', async () => {
  const modern = await playHttp({ modern: ['2026-07-28'] });
  const legacy = await playHttp({ legacy: ['2025-11-25'] });
  const registry = await playRegistry([
    [
      entry('a/new', [modern.url, `${modern.url}/2`]),
      entry('a/again', [modern.url]),
      entry('a/fill', ['https://{host}/mcp']),
    ],
    [
      entry('b/old', [legacy.url]),
      entry('b/gone', ['http://c.example/'], 'deleted'),
      { server: { name: 'c/package' } },
    ],
  ]);
  try {
    await script('list', registry.url, list);
    expect(readFileSync(list, 'utf8')).toBe(
      `${modern.url} a/new\n${modern.url}/2 a/new\n${legacy.url} b/old\n`,
    );
    expect(registry.asked).toHaveLength(2);
    expect(registry.asked[0]).toBe('/v0.1/servers?limit=100&version=latest');

    await script('check', list, results);
    const all = readFileSync(results, 'utf8').trimEnd().split('\n');
    expect(all).toHaveLength(3);
    expect(modern.seen.map(({ asked }) => asked)).not.toContain('toolsList');

    // One line is kept: only the other two servers are asked again.
    const before = modern.seen.length + legacy.seen.length;
    writeFileSync(results, `${all[0]}\n`);
    await script('check', list, results);
    expect(modern.seen.length + legacy.seen.length).toBe(before + 4);
    expect(readFileSync(results, 'utf8').trimEnd().split('\n').sort()).toEqual(all.sort());

    const { stdout } = await script('count', results);
    expect(stdout).toMatch(/servers asked +3\b/);
    expect(stdout).toMatch(/speak MCP without a login +3\b/);
    expect(stdout).toMatch(/speak 2026-07-28 +2 +66\.7%/);
    expect(stdout).toMatch(/speak older versions only +1 +33\.3%/);
  } finally {
    registry.server.close();
    await Promise.all([modern.close(), legacy.close()]);
  }
}, 20_000);

test('a name of the registry cannot add a line to the list', async () => {
  const name = 'a\nhttp://127.0.0.1:1/ b';
  const registry = await playRegistry([[entry(name, ['http://127.0.0.1:2/'])]]);
  try {
    await script('list', registry.url, list);
    expect(readFileSync(list, 'utf8').trimEnd().split('\n')).toHaveLength(1);
  } finally {
    registry.server.close();
  }
});

test('without an address nothing is asked', async () => {
  await expect(script('list')).rejects.toMatchObject({ code: 2 });
  await expect(script()).rejects.toMatchObject({ code: 2 });
});
