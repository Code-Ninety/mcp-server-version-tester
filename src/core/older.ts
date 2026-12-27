/** What concerns clients and servers of the older versions. */
import { isReadable } from './answers.ts';
import type { FindingId, Seen } from './findings.ts';
import { isFields, openedVersion, resultOf } from './read.ts';
import type { Answer, Answers } from './types.ts';

/** How `server/discover` ended, if a client that speaks both cannot go on from it. */
function deadEnd(discover: Answer): string | undefined {
  const { status, failure, message } = discover;
  const code = status ?? 0;
  if (code === 401 || code === 403 || code >= 500) return `HTTP status ${code}`;
  if (code >= 300 && code < 400) return `HTTP status ${code}`;
  if (failure === 'timeout') return 'silence';
  if (failure === 'closed') return 'a cut connection';
  // Redirects are gone by now: what is left below 400 is a success.
  const success = code >= 200 && code < 400;
  if (success && message === undefined) return 'an answer without JSON-RPC';
  return success && !isReadable(discover)
    ? 'an answer with a `Content-Type` that clients do not read'
    : undefined;
}

function httpFallback({ discover }: Answers): Seen[] {
  const what = deadEnd(discover);
  if (what === undefined) return [];
  const moved = (discover.status ?? 0) >= 300 && (discover.status ?? 0) < 400;
  return [{ id: 'fallback', what, ...(moved && { level: 'warning' }) }];
}

function stdioFallback({ discover, fallback }: Answers): Seen[] {
  const seen: Seen[] = [];
  if (discover.failure === 'timeout') seen.push({ id: 'fallback.slow' });
  if (fallback !== undefined && openedVersion(fallback) === undefined) {
    const what = 'a process that then does not answer `initialize`';
    seen.push({ id: 'fallback', what, level: 'warning' });
  }
  return seen;
}

/** Only for a server that opens with `initialize` and has no 2026-07-28. */
export function fallbackSeen(answers: Answers): Seen[] {
  if (answers.transport === 'stdio') return stdioFallback(answers);
  return answers.transport === 'http' ? httpFallback(answers) : [];
}

const has = (value: unknown, name: string) => isFields(value) && value[name] !== undefined;
const isOn = (value: unknown) =>
  isFields(value) && (value['listChanged'] === true || value['subscribe'] === true);

/** What a server of the older versions has to change, told by what it announces. */
export function changes(answers: Answers): Seen[] {
  const opened = Object.values(answers.initialize);
  const announced = opened.map((answer) => resultOf(answer)?.['capabilities']).filter(isFields);
  const when: [FindingId, boolean][] = [
    ['change.discover', true],
    ['change.requests', true],
    ['change.results', true],
    ['change.input', true],
    ['change.headers', answers.transport !== 'stdio'],
    ['change.session', opened.some((answer) => answer.session === true)],
    ['change.logging', announced.some((all) => has(all, 'logging'))],
    ['change.tasks', announced.some((all) => has(all, 'tasks'))],
    ['change.subscriptions', announced.some((all) => Object.values(all).some(isOn))],
    ['change.transport', answers.transport === 'http+sse'],
  ];
  return when.filter(([, applies]) => applies).map(([id]) => ({ id }));
}
