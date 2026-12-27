import * as fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { parseList } from '../src/list.ts';

const settings = (servers: object, key = 'mcpServers') => JSON.stringify({ [key]: servers });

describe('one address per line', () => {
  test('with names, empty lines and remarks', () => {
    const text =
      '\uFEFF# ours\r\nhttps://a.example/mcp\r\n\n  http://localhost:3000/mcp   my server  \n';
    expect(parseList(text)).toEqual({
      targets: [
        { url: 'https://a.example/mcp' },
        { url: 'http://localhost:3000/mcp', name: 'my server' },
      ],
      skipped: [],
    });
  });
  test('names the line that is no address', () => {
    expect(() => parseList('https://a.example/\nnode server.js')).toThrow('Line 2');
  });
  test('a line with many spaces takes no time', () => {
    const start = performance.now();
    expect(() => parseList(`x ${' '.repeat(100_000)}b\rc`)).toThrow('Line 1');
    expect(performance.now() - start).toBeLessThan(10_000);
  });
  test('nothing in it', () => {
    expect(() => parseList('# only a remark\n')).toThrow('no server');
  });
});

describe('settings of a client', () => {
  const both = {
    web: { type: 'http', url: 'https://a.example/mcp', headers: { Authorization: 'Bearer a' } },
    local: { command: 'node', args: ['server.js'], env: { KEY: 'b' } },
  };
  test.each(['mcpServers', 'servers'])('commands are not run unless asked for: %s', (key) => {
    expect(parseList(settings(both, key))).toEqual({
      targets: [
        { name: 'web', url: 'https://a.example/mcp', headers: { Authorization: 'Bearer a' } },
      ],
      skipped: [{ name: 'local', reason: 'It starts a command. Add --run-commands to run it.' }],
    });
  });
  test('commands when asked for', () => {
    const { targets, skipped } = parseList(settings(both), { runCommands: true });
    expect(skipped).toEqual([]);
    expect(targets[1]).toEqual({
      name: 'local',
      command: 'node',
      args: ['server.js'],
      env: { KEY: 'b' },
    });
  });
  test.each([
    [{ url: 'https://a.example/${PATH}' }],
    [{ url: 'https://a.example/', headers: { Authorization: 'Bearer ${env:KEY}' } }],
    [{ command: 'node', args: ['${workspaceFolder}/a.js'] }],
    [{ command: 'node', env: { KEY: '${input:key}' } }],
  ])('a value that a client would fill in: %j', (server) => {
    const { targets, skipped } = parseList(settings({ one: server }), { runCommands: true });
    expect(targets).toEqual([]);
    expect(skipped).toEqual([{ name: 'one', reason: 'It holds ${...}, which is not filled in.' }]);
  });
  test.each([
    [{}],
    [{ url: 1 }],
    [{ command: 'node', args: 'a' }],
    [{ command: 'node', env: { A: 1 } }],
    [null],
  ])('an entry that is no server: %j', (server) => {
    const { skipped } = parseList(settings({ one: server }), { runCommands: true });
    expect(skipped).toEqual([{ name: 'one', reason: 'It has neither a right url nor command.' }]);
  });
  test('names from the file are cleaned', () => {
    const { targets } = parseList(settings({ 'a\u001b[2Jb': { url: 'https://a.example/' } }));
    expect(targets[0]?.name).toBe('a[2Jb');
  });
  test.each(['{', '{}', '[]', '{"mcpServers":[]}', '{"mcpServers":{}}'])('%s', (text) => {
    expect(() => parseList(text)).toThrow(Error);
  });
});

test('any text gives a list or an Error with a message', () => {
  fc.assert(
    fc.property(
      fc.oneof(
        fc.string(),
        fc.json(),
        fc.jsonValue().map((v) => settings(v as object)),
      ),
      (text) => {
        try {
          const { targets, skipped } = parseList(text);
          expect(targets.length + skipped.length).toBeGreaterThan(0);
        } catch (error) {
          expect((error as Error).message).not.toMatch(/undefined|not a function|Cannot/);
        }
      },
    ),
  );
});
test('at most 100,000 servers', () => {
  expect(() => parseList('http://a/\n'.repeat(100_001))).toThrow('100,000');
});
