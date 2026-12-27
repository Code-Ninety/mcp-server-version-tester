/**
 * Counts which versions the servers of an MCP registry speak. Three steps, each run by hand:
 *
 *   node scripts/registry.ts list <registryUrl> <file>          the addresses, one per line
 *   node scripts/registry.ts check <list> <results.jsonl>       asks them; run again to go on
 *   node scripts/registry.ts count <results.jsonl>              the numbers
 *
 * `check` sends requests to servers of other people: two to each, and no tool is called.
 */
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { checkServers, shown } from '../src/check.ts';
import { isFields } from '../src/core/read.ts';
import { clean } from '../src/core/text.ts';
import { CURRENT, type Report } from '../src/core/types.ts';
import { parseList } from '../src/list.ts';
import { refuse } from '../src/target.ts';

const USAGE = `Use: node scripts/registry.ts list <registryUrl> <file>
     node scripts/registry.ts check <list> <results.jsonl>
     node scripts/registry.ts count <results.jsonl>
`;
const OFFICIAL = 'io.modelcontextprotocol.registry/official';
const FIRST_PAGE = '/v0.1/servers?limit=100&version=latest';
const PAGE_TIMEOUT = 30_000;
const LAST_SLASH = /\/$/;
const SPACE = /\s/;

async function page(url: string): Promise<Record<string, unknown>> {
  const response = await fetch(url, { signal: AbortSignal.timeout(PAGE_TIMEOUT) });
  if (!response.ok) throw new Error(`The registry answered ${response.status}.`);
  const value: unknown = await response.json();
  if (!(isFields(value) && Array.isArray(value['servers']))) {
    throw new Error('The registry did not answer with a list of servers.');
  }
  return value;
}

/** The name and the addresses of one active entry. */
function remotesOf(entry: unknown): { name: string; urls: string[] } {
  const { server, _meta } = isFields(entry) ? entry : {};
  const official = isFields(_meta) ? _meta[OFFICIAL] : undefined;
  const active = isFields(official) && official['status'] === 'active';
  if (!(active && isFields(server) && Array.isArray(server['remotes']))) {
    return { name: '', urls: [] };
  }
  const urls = server['remotes'].map((remote) => (isFields(remote) ? remote['url'] : undefined));
  return {
    name: clean(String(server['name'] ?? '')),
    urls: urls.filter((url) => typeof url === 'string'),
  };
}

/** True for an http or https address that can be asked as it stands. */
function askable(url: string): boolean {
  if (url.includes('{') || SPACE.test(url)) return false;
  try {
    refuse({ url });
    return true;
  } catch {
    return false;
  }
}

/** Every active entry, page by page. */
async function entriesOf(registry: string): Promise<unknown[]> {
  const first = `${registry.replace(LAST_SLASH, '')}${FIRST_PAGE}`;
  const entries: unknown[] = [];
  const seen = new Set<string>();
  let url = first;
  for (;;) {
    const { servers, metadata } = await page(url);
    entries.push(...(servers as unknown[]));
    const next = isFields(metadata) ? metadata['nextCursor'] : undefined;
    // A cursor that comes a second time would go round for ever.
    if (typeof next !== 'string' || next === '' || seen.has(next)) return entries;
    seen.add(next);
    url = `${first}&cursor=${encodeURIComponent(next)}`;
  }
}

async function list(registry: string, file: string): Promise<void> {
  const found = new Map<string, string>();
  for (const { name, urls } of (await entriesOf(registry)).map(remotesOf)) {
    for (const url of urls.filter(askable)) {
      if (!found.has(url)) found.set(url, name);
    }
  }
  writeFileSync(file, [...found].map(([url, name]) => `${url} ${name}\n`).join(''));
  console.log(`${found.size} addresses written to ${file}`);
}

/** The reports of a results file. A line that was cut off when a run was stopped is left out. */
function reportsIn(file: string): Report[] {
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8')
    .split('\n')
    .flatMap((line) => {
      try {
        return [JSON.parse(line) as Report];
      } catch {
        return [];
      }
    });
}

const keyOf = (name: string | undefined, target: string) => JSON.stringify([name ?? '', target]);

async function check(listFile: string, results: string): Promise<void> {
  const done = new Set(reportsIn(results).map(({ name, target }) => keyOf(name, target)));
  const { targets } = parseList(readFileSync(listFile, 'utf8'));
  const open = targets.filter((target) => !done.has(keyOf(target.name, shown(target))));
  const text = existsSync(results) ? readFileSync(results, 'utf8') : '';
  if (text !== '' && !text.endsWith('\n')) appendFileSync(results, '\n');
  console.log(`${open.length} of ${targets.length} servers to ask`);
  for await (const { report } of checkServers(open, { quick: true })) {
    appendFileSync(results, `${JSON.stringify(report)}\n`);
  }
}

function count(results: string): void {
  const reports = [
    ...new Map(reportsIn(results).map((r) => [keyOf(r.name, r.target), r])).values(),
  ];
  const checked = reports.filter(({ state }) => state === 'checked');
  const line = (label: string, number: number, of?: number) => {
    const share = of ? `  ${((100 * number) / of).toFixed(1)}%` : '';
    console.log(`${label.padEnd(32)}${number}${share}`);
  };
  line('servers asked', reports.length);
  line('speak MCP without a login', checked.length);
  const speak = checked.filter(({ versions }) => versions.includes(CURRENT)).length;
  line(`speak ${CURRENT}`, speak, checked.length);
  const older = checked.filter(({ era }) => era === 'legacy').length;
  line('speak older versions only', older, checked.length);
  for (const state of ['locked', 'unreachable', 'unreadable']) {
    line(state, reports.filter((report) => report.state === state).length);
  }
}

const [step, first, second] = process.argv.slice(2);
if (step === 'list' && first && second) await list(first, second);
else if (step === 'check' && first && second) await check(first, second);
else if (step === 'count' && first) count(first);
else {
  process.stderr.write(USAGE);
  process.exitCode = 2;
}
