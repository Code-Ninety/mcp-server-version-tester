/** What is wrong with the answers themselves: envelope, required fields and prescribed errors. */
import type { FindingId, Seen } from './findings.ts';
import { errorOf, isFields, resultOf } from './read.ts';
import { isFrom } from './text.ts';
import { type Answer, type Answers, CURRENT, type Fields, OLDER } from './types.ts';

const INFO = 'io.modelcontextprotocol/serverInfo';
const CONTENT_TYPES = ['application/json', 'text/event-stream'];
/** What `initialize` may give. The official clients still take the last one, older than ours. */
const OPENING: readonly unknown[] = [...OLDER, '2024-10-07'];
const DRAFT_CODES = [-32004, -32001];

type Test = (value: unknown) => boolean;
const text: Test = (value) => typeof value === 'string';
const texts: Test = (value) => Array.isArray(value) && value.every(text);
const list: Test = (value) => Array.isArray(value);
const fromZero: Test = (value) => Number.isInteger(value) && (value as number) >= 0;
const scope: Test = (value) => value === 'public' || value === 'private';

export const isInfo: Test = (value) =>
  isFields(value) && text(value['name']) && text(value['version']);

const DISCOVER: [name: string, test: Test][] = [
  ['resultType', text],
  ['ttlMs', fromZero],
  ['cacheScope', scope],
  ['capabilities', isFields],
  ['supportedVersions', texts],
];
const TOOLS: [string, Test][] = [
  ['resultType', text],
  ['tools', list],
  ['ttlMs', fromZero],
  ['cacheScope', scope],
];
const OPENED: [string, Test][] = [
  ['protocolVersion', (value) => OPENING.includes(value)],
  ['capabilities', isFields],
  ['serverInfo', isInfo],
];

function missing(prefix: string, result: Fields, fields: [string, Test][]): Seen[] {
  return fields
    .filter(([name, test]) => !test(result[name]))
    .map(([name]) => ({ id: `${prefix}.${name}` as FindingId }));
}

/** False for a `Content-Type` that clients do not read. stdio has none. */
export const isReadable = ({ contentType }: Answer) =>
  contentType === undefined || CONTENT_TYPES.includes(contentType);

/** Clients read a result only from a success, and 202 means that there is nothing to read. */
const arrives = (status: number) => status >= 200 && status < 300 && status !== 202;

/** The envelope of one answer. Only a result, or the error -32022, is looked at. */
export function envelope(answer: Answer | undefined): Seen[] {
  if (!answer?.message) return [];
  const { message } = answer;
  const isResult = 'result' in message;
  if (!isResult && errorOf(answer)?.code !== -32022) return [];
  const seen: Seen[] = [];
  const idMayLack = !isResult && message['id'] === undefined;
  if (message['id'] !== answer.id && !idMayLack) seen.push({ id: 'answer.id' });
  if (message['jsonrpc'] !== '2.0') seen.push({ id: 'answer.jsonrpc' });
  if (isResult && 'error' in message) seen.push({ id: 'answer.both' });
  if (isResult && !arrives(answer.status ?? 200)) {
    seen.push({ id: 'answer.status', what: String(answer.status) });
  }
  if (!isReadable(answer)) seen.push({ id: 'answer.content-type' });
  return seen;
}

/** The result of `server/discover`, when there is one. */
export function discoverFields(discover: Answer): Seen[] {
  const result = resultOf(discover);
  if (result === undefined) return [];
  const seen = missing('discover', result, DISCOVER);
  const meta = isFields(result['_meta']) ? result['_meta'] : {};
  const info = meta[INFO];
  if (!isInfo(info)) {
    seen.push({ id: 'discover.serverInfo', ...(info !== undefined && { level: 'error' }) });
  }
  return seen;
}

export function initializeFields(answers: Answers): Seen[] {
  return Object.values(answers.initialize).flatMap((answer) => {
    const result = resultOf(answer);
    return result === undefined ? [] : missing('initialize', result, OPENED);
  });
}

function toolsFields({ discover, toolsList }: Answers): Seen[] {
  if (toolsList === undefined) return [];
  const result = resultOf(toolsList);
  if (result !== undefined) return missing('tools', result, TOOLS);
  const capabilities = resultOf(discover)?.['capabilities'];
  const announced = isFields(capabilities) && isFields(capabilities['tools']);
  return announced ? [{ id: 'tools.unanswered' }] : [];
}

/** True for that error and, on HTTP, that status. */
function refusedWith(answer: Answer | undefined, code: number, status: number): boolean {
  // Without an error there is no status to look at, so the answer is there.
  return errorOf(answer)?.code === code && ((answer as Answer).status ?? status) === status;
}

/** True when a version error also names the versions. */
function rightVersionError(answer: Answer | undefined): boolean {
  const data = errorOf(answer)?.['data'];
  return (
    refusedWith(answer, -32022, 400) &&
    isFields(data) &&
    Array.isArray(data['supported']) &&
    text(data['requested'])
  );
}

/** One error that the text prescribes, or `draft-code` in its place. */
function prescribed(answer: Answer | undefined, id: FindingId, right: boolean): Seen[] {
  if (answer === undefined || right) return [];
  const code = errorOf(answer)?.code;
  if (DRAFT_CODES.includes(Number(code))) {
    return [{ id: 'draft-code', what: String(code) }];
  }
  return [{ id }];
}

function errors({ discover, unknownVersion, wrongHeader, unknownMethod }: Answers): Seen[] {
  const seen: Seen[] = [];
  const code = errorOf(discover)?.code;
  if (code === -32022 && !rightVersionError(discover)) seen.push({ id: 'unknown-version' });
  if (code === -32020 || code === -32021) seen.push({ id: 'discover.refused', what: String(code) });
  return [
    ...seen,
    ...prescribed(unknownVersion, 'unknown-version', rightVersionError(unknownVersion)),
    ...prescribed(wrongHeader, 'wrong-header', refusedWith(wrongHeader, -32020, 400)),
    ...prescribed(unknownMethod, 'unknown-method', refusedWith(unknownMethod, -32601, 404)),
  ];
}

/** The draft's number on `server/discover`: it says nothing new, so every server is looked at. */
export function draftDiscover(discover: Answer): Seen[] {
  return errorOf(discover)?.code === -32004 ? [{ id: 'draft-code', what: '-32004' }] : [];
}

/** Does the refusal of `initialize` say which of the new versions the server speaks? */
function namesOne(error: unknown, versions: string[]): boolean {
  if (!isFields(error)) return false;
  const data = isFields(error['data']) ? error['data']['supported'] : error['data'];
  return versions.some(
    (version) =>
      [error['message'], data].some(
        (place) => text(place) && (place as string).includes(version),
      ) ||
      (Array.isArray(data) && data.includes(version)),
  );
}

/** For a server that speaks 2026-07-28 or later only: how it refuses an older client. */
function refusal(answers: Answers, versions: string[]): Seen[] {
  const answer = answers.initialize['2025-11-25'];
  if (answer === undefined) return [];
  if (answer.status === 401 || answer.status === 403) return [];
  const later = versions.filter((version) => isFrom(version, CURRENT));
  return namesOne(answer.message?.['error'], later) ? [] : [{ id: 'initialize-refusal' }];
}

/** What a server that speaks 2026-07-28 does wrong. */
export function newAnswers(answers: Answers, versions: string[], isOld: boolean): Seen[] {
  const { discover, toolsList } = answers;
  const session = [discover, toolsList].some(
    (answer) => answer?.session === true && resultOf(answer) !== undefined,
  );
  return [
    ...errors(answers),
    ...toolsFields(answers),
    ...(session ? [{ id: 'session-id' as const }] : []),
    ...(isOld ? [] : refusal(answers, versions)),
  ];
}
