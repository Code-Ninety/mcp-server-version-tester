import type { Target } from './core/types.ts';

export interface List {
  targets: Target[];
  /** Entries that are not checked, and why. */
  skipped: { name: string; reason: string }[];
}

/** Reads a list: one address per line, or the JSON settings of an MCP client. */
export function parseList(_text: string, _options: { runCommands?: boolean } = {}): List {
  throw new Error('Not written yet.');
}
