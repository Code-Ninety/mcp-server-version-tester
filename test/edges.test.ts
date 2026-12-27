import { describe, expect, test } from 'vitest';
import { checkServer, checkServers } from '../src/check.ts';
import type { Report, Target } from '../src/core/types.ts';
import { parseList } from '../src/list.ts';
import { printReport, printTable } from '../src/print.ts';

const bare: Report = {
  target: 'https://a.example/mcp',
  transport: 'http',
  state: 'checked',
  versions: [],
  findings: [],
};

describe('text for a terminal', () => {
  test('a server that names no version and not itself', () => {
    const text = printReport(bare);
    expect(text).toContain('Speaks no version that it names');
    expect(text).not.toContain('Calls itself');
    expect(printTable([bare])).toContain('0 of 1 servers speak 2026-07-28');
    expect(printTable([bare]).split('\n')[1]).toMatch(/mcp +- +- +0$/);
  });
  test('control characters of a command are left out', () => {
    expect(printReport({ ...bare, target: 'a\u001b[2J\u009bb' })).toContain('a[2Jb');
  });
});

test('one long address does not widen every line of the table', () => {
  const long = { ...bare, target: `https://a.example/${'x'.repeat(100_000)}` };
  const text = printTable([long, ...Array.from({ length: 100 }, () => bare)]);
  expect(text.length).toBeLessThan(120_000);
  expect(text).toContain(long.target);
});

describe('what cannot be asked', () => {
  const url = 'http://127.0.0.1:9/';
  test.each([0, -1, 600_001, Number.NaN])('a time limit of %s', async (timeoutMs) => {
    await expect(checkServer({ url }, { timeoutMs })).rejects.toThrow('timeoutMs');
  });
  test.each([0, 1.5, 33])('%s at a time', async (parallel) => {
    await expect(checkServers([{ url }], { parallel }).next()).rejects.toThrow('parallel');
  });
  test.each<Target>([
    { command: '' },
    { command: 'node', args: ['a\0b'] },
    { command: 'node', env: { A: '\0' } },
  ])('%j', async (target) => {
    await expect(checkServer(target)).rejects.toThrow(TypeError);
  });
  test('no servers, no reports', async () => {
    expect(await checkServers([]).next()).toEqual({ done: true, value: undefined });
  });
});

describe('lists', () => {
  test('a user name in an address of the settings leaves that server out', () => {
    const servers = { a: { url: 'http://u:p@127.0.0.1/' }, b: { command: 'node' } };
    const { skipped } = parseList(JSON.stringify({ mcpServers: servers }));
    expect(skipped[0]?.reason).toContain('user name');
    expect(skipped[1]?.reason).toContain('--run-commands');
  });
});
