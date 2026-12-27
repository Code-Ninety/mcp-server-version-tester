import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, test, vi } from 'vitest';
import { checkServer } from '../src/check.ts';
import type { CheckOptions } from '../src/core/types.ts';
import { STDIO_CASES } from './cases.ts';
import { expectReport } from './support/expect.ts';
import { type StdioPlay, stdioCommand } from './support/stdio-server.ts';

const NEW = '2026-07-28';
const folder = mkdtempSync(join(tmpdir(), 'stdio-'));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

let count = 0;
async function check(play: StdioPlay, options: CheckOptions = {}) {
  count += 1;
  const log = join(folder, `${count}.log`);
  const [command = '', ...args] = stdioCommand({ ...play, log });
  const report = await checkServer({ command, args }, { timeoutMs: 1500, ...options });
  const lines = readFileSync(log, 'utf8').trimEnd().split('\n');
  const pids = lines
    .filter((line) => line.startsWith('start '))
    .map((line) => Number(line.slice(6)));
  return { report, lines, pids };
}
const alive = (pid: number) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};
const node = (script: string, more: object = {}) =>
  checkServer({ command: process.execPath, args: ['-e', script], ...more }, { timeoutMs: 1000 });

describe('the answer key', () => {
  test.each(STDIO_CASES)(
    '$name',
    async (one) => {
      const { report, pids } = await check(one.play);
      expectReport(report, one.expected);
      expect(report.transport).toBe('stdio');
      expect(pids.filter(alive)).toEqual([]);
    },
    20_000,
  );
});

describe('processes', () => {
  test('server/discover first, then initialize in the same process, as a client falls back', async () => {
    const { lines } = await check({ legacy: ['2025-11-25'] }, { quick: true });
    expect(lines.slice(1, 3)).toEqual(['server/discover', 'initialize']);
  });
  test('every older version in a process of its own', async () => {
    const { pids, report } = await check({ legacy: ['2025-11-25', '2024-11-05'] });
    expect(report.versions).toEqual(['2025-11-25', '2024-11-05']);
    expect(pids).toHaveLength(4);
  });
  test('quick: at most two processes', async () => {
    const { pids } = await check({ modern: [NEW], legacy: ['2025-11-25'] }, { quick: true });
    expect(pids.length).toBeLessThanOrEqual(2);
  });
  test('a polite end comes first', async () => {
    const { lines, pids } = await check({ modern: [NEW], stubborn: true }, { quick: true });
    expect(pids.filter(alive)).toEqual([]);
    if (process.platform !== 'win32') expect(lines).toContain('asked to stop');
  }, 20_000);
  test('children of the server end as well', async () => {
    const file = join(folder, 'child.pid');
    const child = 'setTimeout(() => {}, 15000)';
    await node(
      `const { spawn } = require('node:child_process');
       const child = spawn(process.execPath, ['-e', ${JSON.stringify(child)}], { stdio: 'ignore' });
       require('node:fs').writeFileSync(${JSON.stringify(file)}, String(child.pid));
       setTimeout(() => {}, 15000);`,
    );
    expect(existsSync(file)).toBe(true);
    await expect.poll(() => alive(Number(readFileSync(file, 'utf8')))).toBe(false);
  }, 20_000);
});

test.each(['SIGINT', 'SIGTERM'] as const)(
  'a server ends when our command is stopped with %s',
  async (signal) => {
    const log = join(folder, `${signal}.log`);
    const silent = { discover: { silent: true } };
    const play = stdioCommand({ stubborn: true, log, replies: silent });
    const child = spawn(process.execPath, ['src/bin.ts', '--', ...play], { stdio: 'ignore' });
    const text = () => (existsSync(log) ? readFileSync(log, 'utf8') : '');
    await expect.poll(text, { timeout: 5000 }).toContain('server/discover');
    child.kill(signal);
    await once(child, 'exit');
    const pid = Number(text().split('\n')[0]?.slice(6));
    await expect.poll(() => alive(pid)).toBe(false);
  },
  20_000,
);

test('a process that may not be ended does not hold us up', async () => {
  const log = join(folder, 'other-user.log');
  const kill = process.kill.bind(process);
  const refused = vi.spyOn(process, 'kill').mockImplementation(() => {
    throw new Error('EPERM');
  });
  const start = performance.now();
  const [command = '', ...args] = stdioCommand({ stubborn: true, log, modern: [NEW] });
  try {
    await checkServer({ command, args }, { timeoutMs: 1000, quick: true });
    expect(performance.now() - start).toBeLessThan(10_000);
  } finally {
    refused.mockRestore();
    for (const line of readFileSync(log, 'utf8').split('\n')) {
      if (!line.startsWith('start ')) continue;
      try {
        kill(Number(line.slice(6)), 'SIGKILL');
      } catch {
        // It has ended by itself, as on Windows.
      }
    }
  }
}, 40_000);

describe('the command', () => {
  test('is shown without its arguments, which may hold keys', async () => {
    const report = await node('', { args: ['--key=top-secret', 'top-secret'] });
    expect(report.target).toBe(`${process.execPath} (2 arguments)`);
    expect(JSON.stringify(report)).not.toContain('top-secret');
  });
  test('is not read by a shell', async () => {
    const file = join(folder, 'shell');
    const report = await checkServer({ command: `echo a > ${file}` }, { timeoutMs: 1000 });
    expect(report.state).toBe('unreachable');
    expect(existsSync(file)).toBe(false);
  });
  test('gets the variables of the list beside ours', async () => {
    const file = join(folder, 'env');
    const write = `require('node:fs').writeFileSync(${JSON.stringify(file)}, process.env.A + Boolean(process.env.PATH ?? process.env.Path))`;
    await node(write, { env: { A: 'b' } });
    expect(readFileSync(file, 'utf8')).toBe('btrue');
  });
  test('that does not exist', async () => {
    const report = await checkServer({ command: 'no-such-command-here' }, { timeoutMs: 1000 });
    expect(report).toMatchObject({ state: 'unreachable', versions: [] });
  });
});

describe('hostile servers', () => {
  test.each([
    ['one endless line', "const w = () => process.stdout.write('x'.repeat(65536), w); w();"],
    ['endless lines', "const w = () => process.stdout.write('x\\n'.repeat(30000), w); w();"],
    ['endless errors', "const w = () => process.stderr.write('x'.repeat(65536), w); w();"],
    [
      'broken messages',
      "process.stdout.write('{\\n'.repeat(499000)); setTimeout(() => {}, 15000);",
    ],
    ['closes its input', 'process.stdin.destroy(); setTimeout(() => {}, 15000);'],
  ])(
    '%s',
    async (_, script) => {
      const start = performance.now();
      const report = await node(script);
      expect(report.versions).toEqual([]);
      expect(['unreachable', 'unreadable']).toContain(report.state);
      expect(performance.now() - start).toBeLessThan(12_000);
    },
    20_000,
  );
});
