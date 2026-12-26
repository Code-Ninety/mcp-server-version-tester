import { expect } from 'vitest';
import type { Report } from '../../src/core/types.ts';
import type { Expected } from '../cases.ts';

/** Compares a report with the answer key. */
export function expectReport(report: Report, expected: Expected): void {
  const { state = 'checked', era, versions, clients, findings = [] } = expected;
  const outcomes = report.clients && [report.clients.new, report.clients.both, report.clients.old];
  expect({
    state: report.state,
    era: report.era,
    versions: report.versions,
    clients: outcomes,
    findings: report.findings.map(({ id }) => id).sort(),
  }).toEqual({ state, era, versions, clients, findings: [...findings].sort() });
}
