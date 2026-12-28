/**
 * Playwright reporter that writes the accessibility report as one Markdown file.
 * Usage: see the README.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Reporter, TestCase, TestResult } from '@playwright/test/reporter';
import {
  countIssues,
  renderReport,
  SCAN_ATTACHMENT,
  type ScanSummary,
} from './report.js';

export interface A11yReporterOptions {
  outputFile?: string;
}

const packageName = async (): Promise<string | undefined> => {
  try {
    const pkg: unknown = JSON.parse(
      await readFile(path.resolve('package.json'), 'utf8')
    );
    const name = (pkg as { name?: unknown }).name;
    return typeof name === 'string' ? name : undefined;
  } catch {
    return undefined;
  }
};

export default class A11yReporter implements Reporter {
  private readonly outputFile: string;
  private readonly summaries: ScanSummary[] = [];

  constructor({
    outputFile = 'test-results/a11y-report.md',
  }: A11yReporterOptions = {}) {
    this.outputFile = path.resolve(outputFile);
  }

  onTestEnd(_test: TestCase, result: TestResult): void {
    for (const attachment of result.attachments) {
      if (attachment.name === SCAN_ATTACHMENT && attachment.body) {
        this.summaries.push(
          JSON.parse(attachment.body.toString('utf8')) as ScanSummary
        );
      }
    }
  }

  async onEnd(): Promise<void> {
    if (this.summaries.length === 0) {
      return;
    }
    const report = renderReport(this.summaries, {
      name: await packageName(),
      date: new Date(),
    });
    await mkdir(path.dirname(this.outputFile), { recursive: true });
    await writeFile(this.outputFile, report);

    const c = countIssues(this.summaries);
    console.log(
      `Accessibility report: ${path.relative(process.cwd(), this.outputFile)} ` +
        `(${c.newIssues} new, ${c.knownIssues} known, ${c.fixedIssues} fixed)`
    );
  }

  printsToStdio(): boolean {
    return false;
  }
}
