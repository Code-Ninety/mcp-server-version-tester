/** What happens to three kinds of clients. */
import { resultOf } from './read.ts';
import { type Answers, CURRENT, type Finding, type Outcome, type Report } from './types.ts';

export interface Clients {
  answers: Answers;
  versions: string[];
  isOld: boolean;
  /** The server itself named 2026-07-28 or later. */
  namesNew: boolean;
  findings: Finding[];
  /** Something is wrong with what `server/discover` or `tools/list` gave. */
  newBroken: boolean;
  /** Something is wrong with what `initialize` gave. */
  oldBroken: boolean;
}

function newClient({ answers, versions, findings, newBroken }: Clients): Outcome {
  const usable = resultOf(answers.discover) !== undefined && versions.includes(CURRENT);
  const errors = findings.filter(({ level }) => level === 'error').map(({ id }) => id);
  const fatal = errors.some((id) => id === 'discover.capabilities' || id.startsWith('tools.'));
  if (!usable || fatal || newBroken) return 'fails';
  return errors.some((id) => id.startsWith('discover.')) ? 'unclear' : 'works';
}

function oldClient({ answers, isOld, oldBroken }: Clients): Outcome {
  if (answers.transport === 'http+sse') return 'unclear';
  return isOld && !oldBroken ? 'works' : 'fails';
}

/** A client that speaks both, at a server that did not say it has something new. */
function fallingBack(all: Clients): Outcome {
  const old = oldClient(all);
  const fallback = all.findings.find(({ id }) => id === 'fallback');
  if (fallback?.level === 'error') return 'fails';
  const refused = all.findings.some(({ id }) => id === 'discover.refused');
  return old === 'works' && (fallback || refused) ? 'unclear' : old;
}

export function clientsOf(all: Clients): NonNullable<Report['clients']> {
  const fresh = newClient(all);
  return { new: fresh, both: all.namesNew ? fresh : fallingBack(all), old: oldClient(all) };
}
