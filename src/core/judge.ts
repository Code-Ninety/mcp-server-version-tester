import {
  discoverFields,
  draftDiscover,
  envelope,
  initializeFields,
  isInfo,
  newAnswers,
} from './answers.ts';
import { clientsOf } from './clients.ts';
import { findingsOf, type Seen } from './findings.ts';
import { changes, fallbackSeen } from './older.ts';
import { isFields, resultOf } from './read.ts';
import { address, clean } from './text.ts';
import { type Answers, CURRENT, type Report } from './types.ts';
import { type Spoken, spoken } from './versions.ts';

const INFO = 'io.modelcontextprotocol/serverInfo';
const GONE = [404, 410];

/** Why nothing of MCP was seen. */
function without(answers: Answers): Report['state'] {
  const both = [answers.discover, answers.initialize['2025-11-25']];
  if (both.some((answer) => answer?.status === 401 || answer?.status === 403)) return 'locked';
  const unreachable = both.every((answer) => {
    const status = answer?.status ?? 0;
    return (
      answer?.failure === 'timeout' ||
      answer?.failure === 'closed' ||
      GONE.includes(status) ||
      status >= 500
    );
  });
  return unreachable ? 'unreachable' : 'unreadable';
}

/** Why it was not checked, told by the answer to `initialize`, which every server knows. */
function reasonOf({ discover, initialize }: Answers): string {
  const { failure, detail, status } = initialize['2025-11-25'] ?? discover;
  if (failure === 'timeout') return 'no answer within the time limit';
  if (failure === 'too-large') return 'it sent more than is read';
  if (failure === 'closed') return `no connection, or cut${detail ? `: ${detail}` : ''}`;
  return status === undefined ? 'no MCP message' : `HTTP status ${status}`;
}

/** The name the server gives itself. */
function serverOf(answers: Answers): Report['server'] {
  const meta = resultOf(answers.discover)?.['_meta'];
  const all = [
    isFields(meta) ? meta[INFO] : undefined,
    ...Object.values(answers.initialize).map((answer) => resultOf(answer)?.['serverInfo']),
  ];
  const info = all.find(isInfo) as { name: string; version: string } | undefined;
  return info && { name: clean(info.name), version: clean(info.version) };
}

/** What holds whether or not the server spoke MCP. */
function always(answers: Answers): Seen[] {
  const { discover } = answers;
  const seen = [...discoverFields(discover), ...draftDiscover(discover)];
  seen.push(...initializeFields(answers));
  if (answers.noise) seen.push({ id: 'stdout' });
  if (answers.stubborn) seen.push({ id: 'shutdown' });
  return seen;
}

function redirected({ discover }: Answers): Seen[] {
  const status = discover.status ?? 0;
  if (status < 300 || status >= 400) return [];
  return [{ id: 'redirect', what: address(discover.location ?? '') || 'another one' }];
}

/** What depends on who speaks what. */
function byEra(answers: Answers, { isNew, isOld, versions, refused }: Spoken): Seen[] {
  const seen: Seen[] = [];
  if (!versions.includes(CURRENT)) seen.push({ id: 'version.missing' });
  if (refused.length > 0) seen.push({ id: 'versions.not-served', what: refused.join(', ') });
  if (isNew) return [...seen, ...newAnswers(answers, versions, isOld)];
  return [...seen, ...fallbackSeen(answers), ...changes(answers)];
}

/** Turns the answers of one server into the report. Reads only; asks nothing. */
export function judge(target: { target: string; name?: string }, answers: Answers): Report {
  const said = spoken(answers);
  const checked = said.isNew || said.isOld;
  const server = serverOf(answers);
  const initialized = Object.values(answers.initialize).flatMap(envelope);
  const asked = [...envelope(answers.discover), ...envelope(answers.toolsList)];
  const findings = findingsOf([
    ...always(answers),
    ...(checked ? [...byEra(answers, said), ...asked, ...initialized] : redirected(answers)),
    ...(checked ? envelope(answers.unknownVersion) : []),
  ]);
  const report: Report = {
    target: target.target,
    ...(target.name !== undefined && { name: target.name }),
    transport: answers.transport,
    state: checked ? 'checked' : without(answers),
    ...(!checked && { reason: reasonOf(answers) }),
    versions: checked ? said.versions : [],
    ...(server && { server }),
    findings,
  };
  if (!checked) return report;
  report.era = !said.isNew ? 'legacy' : said.isOld ? 'dual' : 'modern';
  report.clients = clientsOf({
    answers,
    versions: said.versions,
    isOld: said.isOld,
    namesNew: said.namesNew,
    findings,
    newBroken: asked.length > 0,
    oldBroken: initialized.length > 0 || initializeFields(answers).length > 0,
  });
  return report;
}
