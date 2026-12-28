/** The accessibility check behind the `checkA11y` fixture. */
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, type TestInfo } from '@playwright/test';
import {
  fingerprintsOf,
  readBaseline,
  writeBaseline,
  type Violation,
} from './baseline.js';
import {
  formatNewViolations,
  SCAN_ATTACHMENT,
  summarizeScan,
} from './report.js';

/** Target level: WCAG 2.1 AA (EU Web Accessibility Directive, Finnish digital services act). */
const WCAG_21_AA_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

export interface A11yCheckerOptions {
  /** Directory of per-scan baseline files, committed to the repo. */
  baselineDir: string;
}

export interface A11yScanOptions {
  /** CSS selectors limiting the scan to these regions. Default: whole page. */
  include?: string[];
  /**
   * CSS selectors left out of the scan. Use only for content we don't own (e.g. third-party
   * embeds), never to hide our own violations; those belong in the baseline with a ticket.
   */
  exclude?: string[];
}

export const createA11yChecker =
  ({ baselineDir }: A11yCheckerOptions) =>
  async (
    page: Page,
    testInfo: TestInfo,
    scanName: string,
    { include = [], exclude = [] }: A11yScanOptions = {}
  ): Promise<void> => {
    let builder = new AxeBuilder({ page }).withTags(WCAG_21_AA_TAGS);
    include.forEach((selector) => {
      builder = builder.include(selector);
    });
    exclude.forEach((selector) => {
      builder = builder.exclude(selector);
    });
    const results = await builder.analyze();
    const violations = results.violations as Violation[];

    await testInfo.attach(`a11y: ${scanName}`, {
      body: JSON.stringify(results, null, 2),
      contentType: 'application/json',
    });

    const update = process.env.A11Y_UPDATE_BASELINE === '1';
    const baseline = update
      ? fingerprintsOf(violations)
      : await readBaseline(baselineDir, scanName);
    const summary = summarizeScan(scanName, violations, baseline);

    // Read by the a11y reporter. In update mode every violation becomes known.
    await testInfo.attach(SCAN_ATTACHMENT, {
      body: JSON.stringify(summary),
      contentType: 'application/json',
    });

    if (update) {
      await writeBaseline(baselineDir, scanName, violations);
      return;
    }

    if (summary.fixed.length > 0) {
      testInfo.annotations.push({
        type: 'a11y-baseline',
        description: `"${scanName}": ${summary.fixed.length} baselined violation(s) no longer occur. Run with A11Y_UPDATE_BASELINE=1 to shrink the baseline.`,
      });
    }

    const newViolations = formatNewViolations(summary);
    expect(
      newViolations === '',
      `New accessibility violations in "${scanName}":\n${newViolations}\n\n` +
        'All new and known issues: see the accessibility report (test-results/a11y-report.md by default).'
    ).toBe(true);
  };
