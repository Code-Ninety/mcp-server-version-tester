/** The command: reads the arguments, checks, prints and gives the exit code. */
import { parseArgs } from 'node:util';
import { checkServer, checkServers } from './check.ts';
import { type CheckOptions, CURRENT, type Report, type Target } from './core/types.ts';
import { parseList } from './list.ts';
import { printReport, printTable } from './print.ts';

/** What the command needs from the outside, so that tests can stand in for the process. */
export interface Surroundings {
  version: string;
  /** Reads a file, or standard input for `-`. */
  read(path: string): Promise<string>;
  out(text: string): void;
  err(text: string): void;
  /** Answers MCP messages on standard input until it closes. */
  serve(): Promise<void>;
}

const HELP = `Tells which versions of the Model Context Protocol an MCP server speaks.

  mcp-server-version-tester <address> [--header "Name: value"]...
  mcp-server-version-tester [options] -- <command> [argument]...
  mcp-server-version-tester --list <file or -> [--run-commands] [--parallel <1-32>]
  mcp-server-version-tester mcp          be an MCP server with the tool check_mcp_server

Options
  --header "Name: value"  send this header with every request to the address
  --list <file or ->      one address per line, or the JSON settings of an MCP client
  --run-commands          also start the commands that the list names
  --parallel <number>     servers of a list asked at once (4)
  --quick                 ask only what tells the versions apart
  --timeout <seconds>     for each question (10, at most 600)
  --json                  print the reports as a JSON array
  -h, --help              print this
  -v, --version           print the version

It calls no tool, reads no resource, gets no prompt and follows no redirect.
It is not a conformance test: for that there are the official suite and the Inspector.

Exit codes
  0  speaks ${CURRENT} without errors
  1  checked, and something is an error
  2  not checked, or wrong use
With a list: the highest of its servers.
`;

const OPTIONS = {
  header: { type: 'string', multiple: true },
  list: { type: 'string' },
  'run-commands': { type: 'boolean' },
  parallel: { type: 'string' },
  quick: { type: 'boolean' },
  timeout: { type: 'string' },
  json: { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean', short: 'v' },
} as const;

type Values = ReturnType<typeof parse>['values'];

function parse(args: string[]) {
  return parseArgs({ args, options: OPTIONS, allowPositionals: true });
}

/** Runs the command and returns its exit code. */
export async function run(args: string[], around: Surroundings): Promise<number> {
  try {
    return await perform(args, around);
  } catch (error) {
    around.err(`${(error as Error).message}\nSee --help.\n`);
    return 2;
  }
}

async function perform(args: string[], around: Surroundings): Promise<number> {
  const dashes = args.indexOf('--');
  const command = dashes < 0 ? undefined : args.slice(dashes + 1);
  const { values, positionals } = parse(dashes < 0 ? args : args.slice(0, dashes));
  if (values.help) {
    around.out(HELP);
    return 0;
  }
  if (values.version) {
    around.out(`${around.version}\n`);
    return 0;
  }
  if (args.length === 1 && args[0] === 'mcp') {
    await around.serve();
    return 0;
  }
  refuseMix(values, positionals, command);
  if (values.list !== undefined) return checkList(values.list, values, around);
  const report = await checkServer(oneTarget(values, positionals, command), optionsOf(values));
  around.out(values.json ? asJson([report]) : printReport(report));
  return codeOf(report);
}

/** Exactly one of an address, a command and a list, and only the options that go with it. */
function refuseMix(values: Values, positionals: string[], command: string[] | undefined): void {
  const list = values.list !== undefined;
  const sources = positionals.length + Number(command !== undefined) + Number(list);
  if (sources !== 1) {
    throw new Error('Give one address, one command after --, or one --list.');
  }
  if (!list && (values['run-commands'] || values.parallel !== undefined)) {
    throw new Error('--run-commands and --parallel go with --list.');
  }
  if (values.header && positionals.length === 0) {
    throw new Error('--header goes with an address.');
  }
}

function oneTarget(values: Values, [url]: string[], command: string[] | undefined): Target {
  if (url !== undefined) return { url, headers: headersOf(values.header ?? []) };
  const [name, ...args] = command ?? [];
  if (name === undefined) throw new Error('There is no command after --.');
  return { command: name, args };
}

function headersOf(written: string[]): Record<string, string> {
  const pairs = written.map((header) => {
    const colon = header.indexOf(':');
    // The text is not repeated: it may be a key.
    if (colon < 0) throw new Error('A header is written as "Name: value".');
    return [header.slice(0, colon), header.slice(colon + 1).trim()];
  });
  if (new Set(pairs.map(([name]) => name?.toLowerCase())).size < pairs.length) {
    throw new Error('A header is given twice.');
  }
  return Object.fromEntries(pairs);
}

function optionsOf({ quick = false, timeout = '10' }: Values): CheckOptions {
  const seconds = Number(timeout);
  if (!(seconds > 0 && seconds <= 600)) {
    throw new Error('--timeout is a number of seconds above 0 and at most 600.');
  }
  return { quick, timeoutMs: seconds * 1000 };
}

async function checkList(path: string, values: Values, around: Surroundings): Promise<number> {
  const options = { ...optionsOf(values), parallel: Number(values.parallel ?? 4) };
  const runCommands = values['run-commands'] ?? false;
  const { targets, skipped } = parseList(await around.read(path), { runCommands });
  const reports: Report[] = [];
  for await (const { index, report } of checkServers(targets, options)) reports[index] = report;
  if (values.json) {
    around.out(asJson(reports));
    for (const { name, reason } of skipped) around.err(`${name}: not checked. ${reason}\n`);
  } else {
    around.out(printTable(reports, skipped));
  }
  const none = skipped.length === 0 ? 0 : 2;
  return reports.map(codeOf).reduce((highest, code) => Math.max(highest, code), none);
}

function asJson(reports: Report[]): string {
  return `${JSON.stringify(reports, null, 2)}\n`;
}

/** 0 without errors, 1 with errors, 2 when not checked. */
function codeOf({ state, findings }: Report): number {
  if (state !== 'checked') return 2;
  return findings.some(({ level }) => level === 'error') ? 1 : 0;
}
