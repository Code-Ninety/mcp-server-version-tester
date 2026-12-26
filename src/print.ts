import type { Report } from './core/types.ts';
import type { List } from './list.ts';

/** One report as text for a terminal. */
export function printReport(_report: Report): string {
  throw new Error('Not written yet.');
}

/** One line per server. */
export function printTable(_reports: readonly Report[], _skipped: List['skipped'] = []): string {
  throw new Error('Not written yet.');
}
