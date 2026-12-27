import { describe, expect, test } from 'vitest';
import { FINDINGS, findingsOf } from '../../src/core/findings.ts';
import { judge } from '../../src/core/judge.ts';
import { eventReader, jsonReader } from '../../src/core/messages.ts';
import { fallbackSeen } from '../../src/core/older.ts';
import { nextQuestions } from '../../src/core/questions.ts';
import { errorOf, openedVersion, resultOf } from '../../src/core/read.ts';
import { address, clean, isFrom, isVersion } from '../../src/core/text.ts';
import type { Answer, Answers } from '../../src/core/types.ts';
import { discovered, listed, opened } from '../support/rules.ts';

test('the whole table of findings', () => {
  expect(FINDINGS).toMatchSnapshot();
});

const NEW = '2026-07-28';
const OLD = '2025-11-25';
const got = (more: object, rest: Partial<Answer> = {}): Answer => ({
  id: 'a',
  status: 200,
  contentType: 'application/json',
  message: { jsonrpc: '2.0', id: 'a', ...more },
  ...rest,
});
const ok = (result: object, rest: Partial<Answer> = {}) => got({ result }, rest);
const no = (code: number, rest: Partial<Answer> = {}, more: object = {}) =>
  got({ error: { code, ...more } }, { status: 400, ...rest });
const bare = (status: number, rest: Partial<Answer> = {}): Answer => ({
  id: 'a',
  status,
  ...rest,
});
const versions = (supported: string[]) => ({ data: { supported, requested: NEW } });
const modern = (more: Partial<Answers> = {}): Answers => ({
  transport: 'http',
  discover: ok(discovered()),
  initialize: { [OLD]: no(-32022, {}, versions([NEW])) },
  ...more,
});
const legacy = (more: Partial<Answers> = {}): Answers => ({
  transport: 'http',
  discover: no(-32601, { status: 404 }),
  initialize: { [OLD]: ok(opened()) },
  ...more,
});
const report = (answers: Answers) => judge({ target: 'x' }, answers);
const ids = (answers: Answers) => report(answers).findings.map(({ id }) => id);
const messageOf = (answers: Answers, id: string) =>
  report(answers).findings.find((one) => one.id === id)?.message;
const clients = (answers: Answers) => Object.values(report(answers).clients ?? {});

describe('the table', () => {
  test('keeps the first of two, and fills in what was seen', () => {
    const [one, ...rest] = findingsOf([
      { id: 'redirect', what: '$& here' },
      { id: 'redirect', what: 'there', level: 'advice' },
    ]);
    expect(rest).toEqual([]);
    expect(one?.level).toBe('error');
    expect(one?.message).toBe('The server moved the address to $& here.');
    expect(findingsOf([{ id: 'redirect' }])[0]?.message).toBe('The server moved the address to .');
  });
});

describe('answers that are not what they should be', () => {
  test('an error may lack the id, a result may not', () => {
    const lacking: Answer = { ...no(-32022, {}, versions([NEW])) };
    lacking.message = { jsonrpc: '2.0', error: lacking.message?.['error'] };
    expect(ids(modern({ unknownVersion: lacking }))).toEqual([]);
    const result = { jsonrpc: '2.0', result: discovered() };
    expect(ids(modern({ discover: got({}, { message: result }) }))).toContain('answer.id');
  });
  test('another error is not looked at, and stdio has no Content-Type', () => {
    const other = got({ error: { code: -32000 }, id: 'b' });
    expect(ids(modern({ toolsList: other }))).toEqual(['tools.unanswered']);
    const discover: Answer = {
      id: 'a',
      message: { jsonrpc: '2.0', id: 'a', result: discovered() },
    };
    expect(ids(modern({ transport: 'stdio', discover }))).toEqual([]);
  });
  test('tools that were not announced are not missed', () => {
    const discover = ok(discovered({ capabilities: {} }));
    expect(ids(modern({ discover, toolsList: no(-32601) }))).toEqual([]);
  });
  test('a version error without a status, as on stdio', () => {
    const error = { code: -32022, ...versions([NEW]) };
    const unknownVersion: Answer = { id: 'a', message: { jsonrpc: '2.0', id: 'a', error } };
    expect(ids(modern({ unknownVersion }))).toEqual([]);
    const wrongHeader: Answer = { id: 'a', message: { error: { code: -32020 } } };
    expect(ids(modern({ wrongHeader }))).toEqual([]);
  });
  test('-32021 is a refusal and says that the server is new', () => {
    const answers = legacy({ discover: no(-32021) });
    expect(report(answers).era).toBe('dual');
    expect(messageOf(answers, 'discover.refused')).toContain('error -32021.');
  });
  test('the number of a draft is named', () => {
    expect(messageOf(legacy({ discover: no(-32004) }), 'draft-code')).toContain('error -32004,');
  });
  test('a session counts only on a new result', () => {
    expect(ids(modern({ toolsList: no(-32000, { session: true }) }))).toEqual(['tools.unanswered']);
    expect(ids(modern({ toolsList: ok(listed(), { session: true }) }))).toEqual(['session-id']);
  });
});

describe('how initialize is refused', () => {
  const refused = (initialize: Answers['initialize'], supported = [NEW]) =>
    ids(
      modern({ discover: ok(discovered({ supportedVersions: supported })), initialize }),
    ).includes('initialize-refusal');
  test.each([
    ['without a word', bare(404), true],
    ['for want of a login', bare(401), false],
    ['as forbidden', bare(403), false],
    ['with the versions as data', no(-1, {}, versions([NEW])), false],
    ['with the version in the data', no(-1, {}, { data: `Use ${NEW}` }), false],
    ['with the version in the message', no(-1, {}, { message: `Use ${NEW}` }), false],
    ['with other data', no(-1, {}, { data: 7 }), true],
    ['with a result', ok(opened({ protocolVersion: NEW })), false],
  ])('%s', (_, answer, expected) => {
    expect(refused({ [OLD]: answer })).toBe(expected);
  });
  test('not asked, nothing to say', () => {
    expect(refused({})).toBe(false);
  });
  test('one of the new versions is enough, an older one is not', () => {
    const later = [NEW, '2026-11-01'];
    expect(refused({ [OLD]: no(-1, {}, { message: NEW }) }, later)).toBe(false);
    const older = no(-1, {}, { message: '2025-06-18' });
    expect(refused({ [OLD]: older }, [NEW, '2025-06-18'])).toBe(true);
  });
});

describe('clients', () => {
  test('a version error that names 2026-07-28 is no usable discover result', () => {
    const discover = no(-32022, {}, versions([NEW]));
    expect(clients(modern({ discover }))).toEqual(['fails', 'fails', 'fails']);
  });
  test('a broken initialize fails both, fallback warning or not', () => {
    const broken = ok(opened(), { id: 'b' });
    const answers = legacy({ discover: bare(302), initialize: { [OLD]: broken } });
    expect(clients(answers)).toEqual(['fails', 'fails', 'fails']);
    expect(ids(answers)).toContain('answer.id');
  });
});

describe('who was asked and what is said of it', () => {
  test.each([
    [bare(401), bare(400), 'locked'],
    [bare(400), bare(403), 'locked'],
    [bare(404), bare(500), 'unreachable'],
    [bare(500), bare(400), 'unreadable'],
    [bare(499), bare(499), 'unreadable'],
    [
      { id: 'a', failure: 'timeout' as const },
      { id: 'a', failure: 'closed' as const },
      'unreachable',
    ],
  ])('%j and %j: %s', (discover, initialize, state) => {
    expect(report({ transport: 'http', discover, initialize: { [OLD]: initialize } }).state).toBe(
      state,
    );
  });
  test('initialize not asked', () => {
    const discover = bare(404);
    expect(report({ transport: 'http', discover, initialize: {} }).state).toBe('unreadable');
  });
  test('the name from initialize, when discover gives none', () => {
    expect(report(legacy()).server).toEqual({ name: 'Weather', version: '1.0.0' });
  });
  test('the name of the target only when there is one', () => {
    expect(report(modern())).not.toHaveProperty('name');
    expect(judge({ target: 'x', name: 'n' }, modern()).name).toBe('n');
  });
  test('noise and a process that stays', () => {
    expect(ids(modern())).toEqual([]);
    expect(ids(modern({ noise: true }))).toEqual(['stdout']);
    expect(ids(modern({ stubborn: true }))).toEqual(['shutdown']);
  });
  test.each([
    [299, undefined],
    [300, 'the address to https://h/.'],
    [399, 'the address to https://h/.'],
    [400, undefined],
  ])('status %i', (status, expected) => {
    const discover = bare(status, { location: 'https://h/' });
    const message = messageOf({ transport: 'http', discover, initialize: {} }, 'redirect');
    expect(message?.slice('The server moved '.length)).toBe(expected);
  });
  test('a redirect without a target', () => {
    const answers: Answers = { transport: 'http', discover: bare(301), initialize: {} };
    expect(messageOf(answers, 'redirect')).toBe('The server moved the address to another one.');
  });
  test('two refused versions are named', () => {
    const discover = ok(discovered({ supportedVersions: [NEW, '2025-06-18', '2025-03-26'] }));
    const initialize = { '2025-06-18': bare(400), '2025-03-26': bare(400) };
    expect(messageOf(modern({ discover, initialize }), 'versions.not-served')).toBe(
      'The server names version 2025-06-18, 2025-03-26, but refused it when asked.',
    );
  });
  test('initialize gives no new version and no other text', () => {
    const given = (protocolVersion: string) =>
      report(legacy({ initialize: { [OLD]: ok(opened({ protocolVersion })) } })).versions;
    expect(given(NEW)).toEqual([]);
    expect(given('not a version')).toEqual([]);
  });
});

describe('why nothing was checked', () => {
  const reason = (initialize: Answers['initialize'], discover: Answer = bare(500)) =>
    report({ transport: 'http', discover, initialize }).reason;
  test.each<[Partial<Answer>, string]>([
    [{ failure: 'timeout', status: 200 }, 'no answer within the time limit'],
    [{ failure: 'too-large', status: 200 }, 'it sent more than is read'],
    [{ failure: 'closed' }, 'no connection, or cut'],
    [{ failure: 'closed', detail: 'ENOTFOUND' }, 'no connection, or cut: ENOTFOUND'],
    [{ status: 404 }, 'HTTP status 404'],
    [{}, 'no MCP message'],
  ])('%j: %s', (answer, expected) => {
    expect(reason({ [OLD]: { id: 'a', ...answer } })).toBe(expected);
  });
  test('without initialize, the answer to discover tells it', () => {
    expect(reason({})).toBe('HTTP status 500');
  });
  test('a checked server has none', () => {
    expect(report(modern())).not.toHaveProperty('reason');
  });
});

describe('a result that clients do not read', () => {
  test.each([
    [199, true],
    [200, false],
    [202, true],
    [299, false],
    [300, true],
  ])('HTTP status %i: %s', (status, expected) => {
    const answers = modern({ discover: ok(discovered(), { status }) });
    expect(ids(answers).includes('answer.status')).toBe(expected);
  });
  test('the status is named, and an error may have any', () => {
    const answers = modern({ discover: ok(discovered(), { status: 500 }) });
    expect(messageOf(answers, 'answer.status')).toContain('HTTP status 500,');
    expect(ids(modern({ discover: no(-32022, {}, versions([NEW])) }))).not.toContain(
      'answer.status',
    );
  });
});

describe('falling back', () => {
  const after = (discover: Answer) => fallbackSeen(legacy({ discover }));
  const fallback = (what: string, more: object = {}) => [{ id: 'fallback', what, ...more }];
  const moved = (status: number) => fallback(`HTTP status ${status}`, { level: 'warning' });
  test.each([
    [bare(401), fallback('HTTP status 401')],
    [bare(403), fallback('HTTP status 403')],
    [bare(499), []],
    [bare(500), fallback('HTTP status 500')],
    [bare(299), fallback('an answer without JSON-RPC')],
    [bare(300), moved(300)],
    [bare(399), moved(399)],
    [bare(400), []],
    [bare(199), []],
    [bare(200), fallback('an answer without JSON-RPC')],
    [
      ok({}, { contentType: 'text/plain' }),
      fallback('an answer with a `Content-Type` that clients do not read'),
    ],
    [ok({}), []],
    [bare(400, { failure: 'closed' }), fallback('a cut connection')],
    [{ id: 'a' }, []],
    [{ id: 'a', failure: 'timeout' as const }, fallback('silence')],
    [{ id: 'a', failure: 'closed' as const }, fallback('a cut connection')],
  ])('HTTP: %j', (discover, expected) => {
    expect(after(discover)).toStrictEqual(expected);
  });
  test('the old transport has none', () => {
    expect(fallbackSeen(legacy({ transport: 'http+sse', discover: bare(500) }))).toEqual([]);
  });
  test('stdio', () => {
    const stdio = (more: Partial<Answers>) =>
      fallbackSeen(legacy({ transport: 'stdio', discover: bare(500), ...more }));
    expect(stdio({})).toEqual([]);
    expect(stdio({ fallback: ok(opened()) })).toEqual([]);
    expect(stdio({ discover: { id: 'a', failure: 'timeout' } })).toEqual([{ id: 'fallback.slow' }]);
    expect(stdio({ fallback: { id: 'a', failure: 'closed' } })).toEqual([
      {
        id: 'fallback',
        what: 'a process that then does not answer `initialize`',
        level: 'warning',
      },
    ]);
  });
});

describe('what to change', () => {
  const changes = (answers: Answers) => ids(answers).filter((id) => id.startsWith('change.'));
  const announcing = (capabilities: object) =>
    changes(legacy({ initialize: { [OLD]: ok(opened({ capabilities })) } }));
  test.each([
    [{ prompts: { listChanged: true } }, true],
    [{ resources: { subscribe: true } }, true],
    [{ resources: { subscribe: false, listChanged: false } }, false],
  ])('%j', (capabilities, expected) => {
    expect(announcing(capabilities).includes('change.subscriptions')).toBe(expected);
  });
  test('headers over HTTP only, and one session is enough', () => {
    expect(changes(legacy({ transport: 'stdio' }))).not.toContain('change.headers');
    expect(changes(legacy({ transport: 'http+sse' }))).toContain('change.headers');
    const initialize = { [OLD]: ok(opened(), { session: true }), '2025-06-18': ok(opened()) };
    expect(changes(legacy({ initialize }))).toContain('change.session');
  });
});

describe('small readers', () => {
  test('of an answer', () => {
    expect(resultOf(undefined)).toBeUndefined();
    expect(errorOf(got({ error: { code: '1' } }))).toBeUndefined();
    expect(errorOf(got({ error: 'no' }))).toBeUndefined();
    expect(openedVersion(ok({ protocolVersion: 1 }))).toBeUndefined();
  });
  test('of texts', () => {
    expect(isVersion(20260728)).toBe(false);
    expect(isFrom(`${NEW}x`, NEW)).toBe(false);
    expect(isFrom(`x${NEW}`, NEW)).toBe(false);
    expect(address('https://user:pw@h/p?key=1#2')).toBe('https://h/p');
    expect(address('/p#a')).toBe('/p');
    expect(clean('abc', 2)).toBe('ab');
  });
  test('initialize still asks the others when one version was refused', () => {
    const questions = nextQuestions({
      transport: 'http',
      discover: bare(404),
      initialize: { [OLD]: ok(opened()), '2025-06-18': bare(400) },
    });
    expect(questions).toHaveLength(2);
  });
});

describe('readers of messages', () => {
  const ours = { id: 'a', result: 1 };
  test('a request with our id is no answer', () => {
    const reader = jsonReader('a');
    reader.push(JSON.stringify([{ id: 'a', method: 'ping' }, ours]));
    expect(reader.end()).toEqual(ours);
  });
  test('an error of another id needs a number', () => {
    const reader = jsonReader('a');
    reader.push('{"error":{"message":"x"}}');
    expect(reader.end()).toBeUndefined();
  });
  test('a body in two pieces', () => {
    const reader = jsonReader('a');
    reader.push('{"id":"a","res');
    reader.push('ult":1}');
    expect(reader.end()).toEqual(ours);
  });
  test('a line end in two pieces, with an empty piece between', () => {
    const reader = eventReader('a');
    reader.push('data: {"id":"a",\r');
    reader.push('');
    expect(reader.push('\ndata: "result":1}')).toBeUndefined();
    expect(reader.push('\r\n\r\n')).toEqual(ours);
  });
  test('data lines are joined by a line end', () => {
    const reader = eventReader('a');
    expect(reader.push('data: {"id":"a","result":"x\ndata: y"}\n\n')).toBeUndefined();
  });
});

describe('line ends between pieces', () => {
  const ours = { id: 'a', result: 1 };
  test('after a return, a piece that does not begin with a new line keeps its first letter', () => {
    const reader = eventReader('a');
    reader.push('data: {"id":"a",\r');
    expect(reader.push('data: "result":1}\n\n')).toEqual(ours);
  });
  test('without a return before it, a new line is not left out', () => {
    const reader = eventReader('a');
    reader.push('data: {"id":"a","result":1}');
    reader.push('\n');
    expect(reader.push('\n')).toEqual(ours);
  });
});
