/** Reports as text for a terminal. Nothing in it is something a terminal would act on. */
import { clean } from './core/text.ts';
import { CURRENT, type Report } from './core/types.ts';
import type { List } from './list.ts';

const TRANSPORTS = {
  http: 'Streamable HTTP',
  'http+sse': 'the HTTP+SSE transport of 2024-11-05',
  stdio: 'standard input and output',
};
const HINTS = {
  checked: '',
  locked: ' It asks for a login: give it with --header "Name: value".',
  unreachable: '',
  unreadable: ' It answered, but not with MCP.',
};
/** The widest column of the table. A longer cell stands out, but does not widen every line. */
const WIDEST = 80;

const printable = (line: string) => clean(line, Number.MAX_SAFE_INTEGER);
const joined = (lines: string[]) => `${lines.map(printable).join('\n')}\n`;

/** One report as text for a terminal. */
export function printReport(report: Report): string {
  const { target, name, transport, state, reason, versions, server, clients, findings } = report;
  const lines = [name === undefined ? target : `${name}: ${target}`];
  if (state !== 'checked') lines.push(`Not checked (${state}): ${reason}.${HINTS[state]}`);
  else {
    if (server) lines.push(`Calls itself ${server.name} ${server.version}`);
    lines.push(`Speaks ${versions.join(', ') || 'no version that it names'}`);
    lines.push(`Asked over ${TRANSPORTS[transport]}`);
  }
  if (clients) {
    lines.push(
      '',
      'Clients',
      `  only ${CURRENT}      ${clients.new}`,
      `  both                 ${clients.both}`,
      `  older versions only  ${clients.old}`,
    );
  }
  for (const { id, level, message, fix, spec } of findings) {
    lines.push('', `${level}: ${id}`, `  ${message}`, `  Change: ${fix}`, `  ${spec}`);
  }
  return joined(lines);
}

/** One line per server. */
export function printTable(reports: readonly Report[], skipped: List['skipped'] = []): string {
  const rows = [
    ['server', 'versions', 'new clients', 'errors'],
    ...reports.map((report) => row(report)),
  ].map((cells) => cells.map(printable));
  const widths = [0, 1, 2].map((column) =>
    rows
      .map((cells) => (cells[column] as string).length)
      .reduce((widest, width) => Math.max(widest, Math.min(width, WIDEST)), 0),
  );
  const lines = rows.map((cells) =>
    cells.map((cell, column) => cell.padEnd(widths[column] ?? 0)).join('  '),
  );
  for (const { name, reason } of skipped) lines.push(`${name}  not checked: ${reason}`);
  const speak = reports.filter(({ versions }) => versions.includes(CURRENT)).length;
  lines.push('', `${speak} of ${reports.length} servers speak ${CURRENT}`);
  return joined(lines);
}

function row({ name, target, state, versions, clients, findings }: Report): string[] {
  const errors = findings.filter(({ level }) => level === 'error').length;
  return [
    name ?? target,
    state === 'checked' ? versions.join(', ') || '-' : state,
    clients?.new ?? '-',
    state === 'checked' ? String(errors) : '-',
  ];
}
