/**
 * Accessibility report: pure logic, no Playwright dependency.
 *
 * The checker attaches a summary of every scan to its test (`a11y-scan`); the reporter collects
 * them and renders one Markdown file listing new, known and fixed issues. An issue is one axe
 * rule; its rows are the failing elements with the scans they occur in.
 */
import {
  byCodeUnit,
  fingerprint,
  targetToString,
  type Violation,
} from './baseline.js';

export const SCAN_ATTACHMENT = 'a11y-scan';

export type ElementStatus = 'new' | 'known';

export interface ScanElement {
  fingerprint: string;
  /** Axe selector as found on the page (class hashes kept, so it can be found in dev tools). */
  selector: string;
  html?: string;
  status: ElementStatus;
}

export interface ScanRule {
  id: string;
  impact?: string | null;
  help: string;
  helpUrl: string;
  tags: string[];
  elements: ScanElement[];
}

export interface ScanSummary {
  scan: string;
  rules: ScanRule[];
  /** Baselined fingerprints that no longer occur. */
  fixed: string[];
}

export const summarizeScan = (
  scan: string,
  violations: readonly Violation[],
  baseline: readonly string[]
): ScanSummary => {
  const known = new Set(baseline);
  const current = new Set<string>();
  const rules = violations.map((v) => ({
    id: v.id,
    impact: v.impact,
    help: v.help,
    helpUrl: v.helpUrl,
    tags: [...(v.tags ?? [])],
    elements: v.nodes.map((node) => {
      const fp = fingerprint(v.id, node);
      current.add(fp);
      return {
        fingerprint: fp,
        selector: targetToString(node.target),
        html: node.html,
        status: known.has(fp) ? ('known' as const) : ('new' as const),
      };
    }),
  }));
  return {
    scan,
    rules,
    fixed: [...known].filter((fp) => !current.has(fp)).sort(byCodeUnit),
  };
};

/** The new violations of a scan, for the failure message. */
export const formatNewViolations = ({ rules }: ScanSummary): string =>
  rules
    .map((rule) => ({
      ...rule,
      elements: rule.elements.filter((e) => e.status === 'new'),
    }))
    .filter((rule) => rule.elements.length > 0)
    .map(
      (rule) =>
        `  [${rule.impact ?? 'unknown'}] ${rule.id}: ${rule.help}\n    ${rule.helpUrl}\n` +
        rule.elements.map((e) => `    - ${e.selector}`).join('\n')
    )
    .join('\n');

const CRITERION = /^wcag(\d)(\d)(\d+)$/;

/** WCAG success criteria and level from axe tags, e.g. `WCAG 4.1.2 (A)`. */
export const wcagLabel = (tags: readonly string[]): string => {
  const criteria = tags
    .map((tag) => CRITERION.exec(tag))
    .filter((m): m is RegExpExecArray => m !== null)
    .map(([, a, b, c]) => `${a}.${b}.${c}`);
  if (criteria.length === 0) {
    return '';
  }
  const level = tags.some((t) => /^wcag2\d?aa$/.test(t))
    ? 'AA'
    : tags.some((t) => /^wcag2\d?a$/.test(t))
      ? 'A'
      : '';
  return `WCAG ${criteria.join(', ')}${level ? ` (${level})` : ''}`;
};

interface ElementRow {
  selector: string;
  html?: string;
  scans: Set<string>;
}

interface Issue {
  rule: Omit<ScanRule, 'elements'>;
  elements: Map<string, ElementRow>;
}

export interface ReportCounts {
  scans: number;
  newIssues: number;
  newElements: number;
  knownIssues: number;
  knownElements: number;
  fixedIssues: number;
  fixedElements: number;
}

interface Grouped {
  scans: Set<string>;
  issues: Record<ElementStatus, Map<string, Issue>>;
  /** Fixed fingerprint → scans. */
  fixed: Map<string, Set<string>>;
}

/** Merges scans; repeated runs of a scan (retries, several browsers) count once. */
const group = (summaries: readonly ScanSummary[]): Grouped => {
  const grouped: Grouped = {
    scans: new Set(),
    issues: { new: new Map(), known: new Map() },
    fixed: new Map(),
  };
  for (const summary of summaries) {
    grouped.scans.add(summary.scan);
    for (const { elements, ...rule } of summary.rules) {
      for (const element of elements) {
        const issues = grouped.issues[element.status];
        const issue = issues.get(rule.id) ?? { rule, elements: new Map() };
        issues.set(rule.id, issue);
        const row = issue.elements.get(element.fingerprint) ?? {
          selector: element.selector,
          html: element.html,
          scans: new Set(),
        };
        row.scans.add(summary.scan);
        issue.elements.set(element.fingerprint, row);
      }
    }
    for (const fp of summary.fixed) {
      const scans = grouped.fixed.get(fp) ?? new Set();
      scans.add(summary.scan);
      grouped.fixed.set(fp, scans);
    }
  }
  // An issue that any run of a scan still finds is not fixed in that scan.
  for (const { elements } of grouped.issues.known.values()) {
    for (const [fp, { scans }] of elements) {
      const fixedIn = grouped.fixed.get(fp);
      scans.forEach((scan) => fixedIn?.delete(scan));
      if (fixedIn?.size === 0) {
        grouped.fixed.delete(fp);
      }
    }
  }
  return grouped;
};

const countElements = (issues: Map<string, Issue>): number =>
  [...issues.values()].reduce((sum, i) => sum + i.elements.size, 0);

const countsOf = ({ scans, issues, fixed }: Grouped): ReportCounts => ({
  scans: scans.size,
  newIssues: issues.new.size,
  newElements: countElements(issues.new),
  knownIssues: issues.known.size,
  knownElements: countElements(issues.known),
  fixedIssues: new Set([...fixed.keys()].map((fp) => fp.split(' ')[0])).size,
  fixedElements: fixed.size,
});

export const countIssues = (summaries: readonly ScanSummary[]): ReportCounts =>
  countsOf(group(summaries));

const IMPACT_ORDER = ['critical', 'serious', 'moderate', 'minor'];
const impactRank = (impact?: string | null): number => {
  const i = IMPACT_ORDER.indexOf(impact ?? '');
  return i === -1 ? IMPACT_ORDER.length : i;
};

const HTML_MAX = 200;
const truncate = (html: string): string =>
  html.length > HTML_MAX ? `${html.slice(0, HTML_MAX)}…` : html;

const sorted = (values: Iterable<string>): string[] =>
  [...values].sort((a, b) => a.localeCompare(b));

/** Pipes would end a table cell. */
const escapeCell = (text: string): string => text.replace(/\|/g, '\\|');

const renderIssue = ({ rule, elements }: Issue): string => {
  const meta = [
    wcagLabel(rule.tags),
    rule.impact ?? '',
    `[axe rule](${rule.helpUrl.split('?')[0]})`,
  ].filter(Boolean);
  const rows = [...elements.values()].sort((a, b) =>
    a.selector.localeCompare(b.selector)
  );
  const lines = [
    `### ${rule.id}: ${rule.help}`,
    '',
    meta.join(' · '),
    '',
    '| Element | Scans |',
    '|---|---|',
    ...rows.map(
      (row) =>
        `| \`${escapeCell(row.selector)}\` | ${escapeCell(sorted(row.scans).join(', '))} |`
    ),
  ];
  const html = rows.find((row) => row.html)?.html;
  if (html) {
    lines.push('', '```html', truncate(html), '```');
  }
  return lines.join('\n');
};

const renderIssues = (issues: Map<string, Issue>): string =>
  [...issues.values()]
    .sort(
      (a, b) =>
        impactRank(a.rule.impact) - impactRank(b.rule.impact) ||
        a.rule.id.localeCompare(b.rule.id)
    )
    .map(renderIssue)
    .join('\n\n');

/** UTC, so the time is right also in Docker and CI, which run in UTC. */
const formatDate = (d: Date): string =>
  `${d.toISOString().slice(0, 16).replace('T', ' ')} UTC`;

export interface ReportMeta {
  /** Repository or app name shown in the header. */
  name?: string;
  date: Date;
}

export const renderReport = (
  summaries: readonly ScanSummary[],
  { name, date }: ReportMeta
): string => {
  const grouped = group(summaries);
  const c = countsOf(grouped);
  const header = [
    name,
    formatDate(date),
    `${c.scans} ${c.scans === 1 ? 'scan' : 'scans'}`,
    'WCAG 2.1 A/AA',
  ]
    .filter(Boolean)
    .join(' · ');

  const sections = [
    '# Accessibility report',
    header,
    [
      '|  | Issues | Elements |',
      '|---|---|---|',
      `| **New** (fails the tests) | ${c.newIssues} | ${c.newElements} |`,
      `| Known (in the baseline) | ${c.knownIssues} | ${c.knownElements} |`,
      `| Fixed (remove from the baseline) | ${c.fixedIssues} | ${c.fixedElements} |`,
    ].join('\n'),
  ];
  if (grouped.issues.new.size > 0) {
    sections.push('## New', renderIssues(grouped.issues.new));
  }
  if (grouped.issues.known.size > 0) {
    sections.push('## Known', renderIssues(grouped.issues.known));
  }
  if (grouped.fixed.size > 0) {
    sections.push(
      '## Fixed',
      'Run with `A11Y_UPDATE_BASELINE=1` to remove these from the baseline.',
      sorted(grouped.fixed.keys())
        .map(
          (fp) =>
            `- \`${fp}\`: ${sorted(grouped.fixed.get(fp) ?? []).join(', ')}`
        )
        .join('\n')
    );
  }
  sections.push(
    '---\nOnly scans that ran are included. Baseline entries of scans that did not run are not checked.'
  );
  return `${sections.join('\n\n')}\n`;
};
