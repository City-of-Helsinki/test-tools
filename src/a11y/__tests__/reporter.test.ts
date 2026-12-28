import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { TestCase, TestResult } from '@playwright/test/reporter';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SCAN_ATTACHMENT, summarizeScan } from '../report.js';
import A11yReporter from '../reporter.js';

const resultWith = (attachments: TestResult['attachments']): TestResult =>
  ({ attachments }) as TestResult;

const scanAttachment = (
  ...args: Parameters<typeof summarizeScan>
): TestResult['attachments'][number] => ({
  name: SCAN_ATTACHMENT,
  contentType: 'application/json',
  body: Buffer.from(JSON.stringify(summarizeScan(...args))),
});

describe('A11yReporter', () => {
  let dir: string;
  let log: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'a11y-reporter-'));
    log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  afterEach(async () => {
    log.mockRestore();
    await rm(dir, { recursive: true, force: true });
  });

  it('writes the report from the scan attachments and prints a summary line', async () => {
    const outputFile = path.join(dir, 'nested', 'a11y-report.md');
    const reporter = new A11yReporter({ outputFile });
    const violation = {
      id: 'image-alt',
      impact: 'critical',
      help: 'Images must have alternative text',
      helpUrl: 'https://dequeuniversity.com/rules/axe/4.14/image-alt',
      tags: ['wcag2a', 'wcag111'],
      nodes: [{ target: ['#logo'] }],
    };

    reporter.onTestEnd(
      {} as TestCase,
      resultWith([
        { name: 'a11y: front page', contentType: 'application/json' },
        scanAttachment('front page', [violation], []),
      ])
    );
    reporter.onTestEnd(
      {} as TestCase,
      resultWith([scanAttachment('info page', [], ['label #old'])])
    );
    await reporter.onEnd();

    const report = await readFile(outputFile, 'utf8');
    expect(report).toContain(
      '### image-alt: Images must have alternative text'
    );
    expect(report).toContain('- `label #old`: info page');
    expect(log).toHaveBeenCalledWith(
      expect.stringMatching(/a11y-report\.md \(1 new, 0 known, 1 fixed\)$/)
    );
  });

  it('writes nothing when no scan ran', async () => {
    const outputFile = path.join(dir, 'a11y-report.md');
    const reporter = new A11yReporter({ outputFile });

    reporter.onTestEnd({} as TestCase, resultWith([]));
    await reporter.onEnd();

    await expect(readFile(outputFile, 'utf8')).rejects.toThrow(/ENOENT/);
    expect(log).not.toHaveBeenCalled();
  });
});
