import { describe, expect, test } from 'vitest';
import { nextQuestions, outgoing } from '../../src/core/questions.ts';
import type { Answer, Answers, Question } from '../../src/core/types.ts';
import { fits, official } from '../support/official.ts';
import { discovered, META, opened } from '../support/rules.ts';

const client = { name: 'ExampleClient', version: '1.0.0' };
const ask = (question: Question, id = 'a') => outgoing(question, id, client);
const meta = (question: Question) =>
  (ask(question).message['params'] as { _meta: Record<string, unknown> })._meta;

describe('questions follow the official text', () => {
  test('server/discover is the official example', () => {
    const { message, headers } = ask({ kind: 'discover' }, 'discover-1');
    expect(message).toEqual(official('DiscoverRequest.server-discover-request.json'));
    expect(headers).toEqual({
      'MCP-Protocol-Version': '2026-07-28',
      'Mcp-Method': 'server/discover',
    });
  });

  test('tools/list is the official example', () => {
    const { message, headers } = ask({ kind: 'toolsList' }, 'list-tools-example');
    expect(message).toEqual(official('ListToolsRequest.list-tools-request.json'));
    expect(headers['Mcp-Method']).toBe('tools/list');
  });

  test.each(['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'])(
    'initialize fits the schema of %s',
    (version) => {
      const { message } = ask({ kind: 'initialize', version });
      expect(fits(version, 'InitializeRequest')(message)).toBe(true);
      expect(message).toMatchObject({ jsonrpc: '2.0', params: { protocolVersion: version } });
      expect(ask({ kind: 'initialize', version }).headers).toEqual({});
    },
  );

  test('asks with a version that nobody speaks, in the header as well', () => {
    expect(meta({ kind: 'unknownVersion' })[`${META}protocolVersion`]).toBe('1900-01-01');
    expect(ask({ kind: 'unknownVersion' }).headers).toEqual({
      'MCP-Protocol-Version': '1900-01-01',
      'Mcp-Method': 'server/discover',
    });
  });

  test('asks with a header that does not fit the message', () => {
    const { message, headers } = ask({ kind: 'wrongHeader' });
    expect(message['method']).toBe('server/discover');
    expect(headers).toEqual({ 'MCP-Protocol-Version': '2026-07-28', 'Mcp-Method': 'tools/list' });
  });

  test('asks for a method that nobody has, and otherwise rightly', () => {
    const { message, headers } = ask({ kind: 'unknownMethod' });
    expect(message['method']).toBe('mcp-server-version-tester/unknown');
    expect(headers['Mcp-Method']).toBe(message['method']);
    expect(meta({ kind: 'unknownMethod' })).toEqual(meta({ kind: 'discover' }));
  });
});

describe('what to ask next', () => {
  const answered = (result: object): Answer => ({
    id: 'a',
    status: 200,
    contentType: 'application/json',
    message: { jsonrpc: '2.0', id: 'a', result },
  });
  const nothing: Answer = { id: 'a', status: 404 };
  const next = (discover: Answer, initialize = nothing, transport: Answers['transport'] = 'http') =>
    nextQuestions({ transport, discover, initialize: { '2025-11-25': initialize } });
  const kinds = (questions: Question[]) => questions.map(({ kind }) => kind);

  test('a new server', () => {
    const all = ['unknownVersion', 'wrongHeader', 'unknownMethod', 'toolsList'];
    expect(kinds(next(answered(discovered())))).toEqual(all);
  });
  test('a new server on stdio has no headers', () => {
    const questions = next(answered(discovered()), nothing, 'stdio');
    expect(kinds(questions)).toEqual(['unknownVersion', 'unknownMethod', 'toolsList']);
  });
  test('no tools announced', () => {
    const questions = next(answered(discovered({ capabilities: {} })));
    expect(kinds(questions)).toEqual(['unknownVersion', 'wrongHeader', 'unknownMethod']);
  });
  test('an older server is asked for the other versions', () => {
    const versions = ['2025-06-18', '2025-03-26', '2024-11-05'];
    const expected = versions.map((version) => ({ kind: 'initialize', version }));
    expect(next(nothing, answered(opened()))).toEqual(expected);
  });
  test('a version that is already known is not asked again', () => {
    const questions = next(nothing, answered(opened({ protocolVersion: '2025-06-18' })));
    expect(questions.map((one) => 'version' in one && one.version)).toEqual([
      '2025-03-26',
      '2024-11-05',
    ]);
  });
  test.each([
    ['nothing answered', nothing],
    ['a version later than ours', answered(discovered({ supportedVersions: ['2026-11-01'] }))],
    ['a result without versions', answered({})],
  ])('%s: nothing', (_, discover) => {
    expect(next(discover)).toEqual([]);
  });
});
