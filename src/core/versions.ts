import { errorOf, isFields, openedVersion, resultOf } from './read.ts';
import { isFrom, isVersion } from './text.ts';
import { type Answers, CURRENT } from './types.ts';

/** How many of the versions a server names are read. */
const MOST = 20;

/** Who speaks what, as far as the answers show it. */
export interface Spoken {
  isNew: boolean;
  isOld: boolean;
  /** The server itself named 2026-07-28 or later. */
  namesNew: boolean;
  versions: string[];
  /** Named, asked and refused. */
  refused: string[];
}

/** The list of versions in the result of `server/discover`, or in the error -32022. */
function namedBy({ discover }: Answers): string[] {
  const error = errorOf(discover);
  const data = error?.code === -32022 && isFields(error['data']) ? error['data'] : undefined;
  const list = resultOf(discover)?.['supportedVersions'] ?? data?.['supported'];
  return Array.isArray(list) ? list.filter(isVersion) : [];
}

export function spoken(answers: Answers): Spoken {
  const named = namedBy(answers);
  const namesNew = named.some((version) => isFrom(version, CURRENT));
  const code = errorOf(answers.discover)?.code;
  const isNew = namesNew || code === -32020 || code === -32021;
  const opened = Object.values(answers.initialize)
    .map(openedVersion)
    .filter((version) => version !== undefined);
  const isOld = opened.length > 0 || answers.transport === 'http+sse';

  const given = opened.filter((version) => isVersion(version) && !isFrom(version, CURRENT));
  const first = [...new Set(named)].slice(0, MOST);
  const refused = first.filter(
    (version) =>
      !isFrom(version, CURRENT) &&
      Object.hasOwn(answers.initialize, version) &&
      !given.includes(version),
  );
  const kept = first.filter((version) => !refused.includes(version));
  const versions = [...new Set([...kept, ...given])].sort().reverse();
  return { isNew, isOld, namesNew, versions, refused };
}
