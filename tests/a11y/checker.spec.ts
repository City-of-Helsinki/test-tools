import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { createA11yChecker } from '../../src/a11y/checker.js';
import { writeBaseline } from '../../src/a11y/baseline.js';
import { SCAN_ATTACHMENT, type ScanSummary } from '../../src/a11y/report.js';

const ACCESSIBLE_PAGE = `<!doctype html><html lang="fi"><head><title>Etusivu</title></head>
<body><main><h1>Etusivu</h1><img src="data:," alt="Helsingin logo"></main></body></html>`;

const MISSING_ALT_PAGE = `<!doctype html><html lang="fi"><head><title>Etusivu</title></head>
<body><main><h1>Etusivu</h1><img id="logo" src="data:,"></main></body></html>`;

// WCAG 2.1 only: 1.4.11 non-text contrast is not automated by axe, but 1.3.5 identify input
// purpose (autocomplete-valid) is tagged wcag21aa and therefore proves the 2.1 tags are applied.
const INVALID_AUTOCOMPLETE_PAGE = `<!doctype html><html lang="fi"><head><title>Lomake</title></head>
<body><main><h1>Lomake</h1><label for="email">Sähköposti</label>
<input id="email" autocomplete="nonsense-value"></main></body></html>`;

test.describe('createA11yChecker', () => {
  test.afterEach(() => {
    delete process.env.A11Y_UPDATE_BASELINE;
  });

  test('passes an accessible page and attaches the axe results', async ({
    page,
  }, testInfo) => {
    const checkA11y = createA11yChecker({
      baselineDir: testInfo.outputPath('baseline'),
    });
    await page.setContent(ACCESSIBLE_PAGE);

    await checkA11y(page, testInfo, 'accessible page');

    expect(testInfo.attachments.map((a) => a.name)).toContain(
      'a11y: accessible page'
    );
  });

  test('fails on a violation that is not in the baseline', async ({
    page,
  }, testInfo) => {
    const checkA11y = createA11yChecker({
      baselineDir: testInfo.outputPath('baseline'),
    });
    await page.setContent(MISSING_ALT_PAGE);

    await expect(checkA11y(page, testInfo, 'missing alt')).rejects.toThrow(
      /image-alt[\s\S]*#logo/
    );
  });

  test('applies WCAG 2.1 rules, not only WCAG 2.0', async ({
    page,
  }, testInfo) => {
    const checkA11y = createA11yChecker({
      baselineDir: testInfo.outputPath('baseline'),
    });
    await page.setContent(INVALID_AUTOCOMPLETE_PAGE);

    await expect(checkA11y(page, testInfo, 'autocomplete')).rejects.toThrow(
      /autocomplete-valid/
    );
  });

  test('passes when the violation is baselined', async ({ page }, testInfo) => {
    const baselineDir = testInfo.outputPath('baseline');
    const checkA11y = createA11yChecker({ baselineDir });
    await page.setContent(MISSING_ALT_PAGE);
    await writeBaseline(baselineDir, 'missing alt', [
      {
        id: 'image-alt',
        help: '',
        helpUrl: '',
        nodes: [{ target: ['#logo'] }],
      },
    ]);

    await checkA11y(page, testInfo, 'missing alt');
  });

  test('reports baselined violations that are fixed', async ({
    page,
  }, testInfo) => {
    const baselineDir = testInfo.outputPath('baseline');
    const checkA11y = createA11yChecker({ baselineDir });
    await page.setContent(ACCESSIBLE_PAGE);
    await writeBaseline(baselineDir, 'front page', [
      {
        id: 'image-alt',
        help: '',
        helpUrl: '',
        nodes: [{ target: ['#logo'] }],
      },
    ]);

    await checkA11y(page, testInfo, 'front page');

    expect(testInfo.annotations).toContainEqual(
      expect.objectContaining({ type: 'a11y-baseline' })
    );
  });

  test('writes the baseline instead of failing in update mode', async ({
    page,
  }, testInfo) => {
    const baselineDir = testInfo.outputPath('baseline');
    const checkA11y = createA11yChecker({ baselineDir });
    await page.setContent(MISSING_ALT_PAGE);
    process.env.A11Y_UPDATE_BASELINE = '1';

    await checkA11y(page, testInfo, 'missing alt');

    const written = JSON.parse(
      await readFile(`${baselineDir}/missing-alt.json`, 'utf8')
    );
    expect(written).toEqual({
      scan: 'missing alt',
      violations: ['image-alt #logo'],
    });
  });

  test('limits the scan with include and exclude', async ({
    page,
  }, testInfo) => {
    const checkA11y = createA11yChecker({
      baselineDir: testInfo.outputPath('baseline'),
    });
    await page.setContent(`<!doctype html><html lang="fi"><head><title>T</title></head><body>
      <main><h1>T</h1><img src="data:," alt="ok"></main>
      <aside id="embed"><img src="data:,"></aside></body></html>`);

    await checkA11y(page, testInfo, 'main only', { include: ['main'] });
    await checkA11y(page, testInfo, 'without embed', { exclude: ['#embed'] });
  });

  test('attaches a scan summary with new, known and fixed issues for the report', async ({
    page,
  }, testInfo) => {
    const baselineDir = testInfo.outputPath('baseline');
    const checkA11y = createA11yChecker({ baselineDir });
    await page.setContent(`<!doctype html><html lang="fi"><head><title>T</title></head><body>
      <main><h1>T</h1><img id="known" src="data:,"><img id="new" src="data:,"></main></body></html>`);
    await writeBaseline(baselineDir, 'summary', [
      {
        id: 'image-alt',
        help: '',
        helpUrl: '',
        nodes: [{ target: ['#known'] }, { target: ['#gone'] }],
      },
    ]);

    await expect(checkA11y(page, testInfo, 'summary')).rejects.toThrow(/#new/);

    const attachment = testInfo.attachments.find(
      (a) => a.name === SCAN_ATTACHMENT
    );
    const summary = JSON.parse(
      attachment?.body?.toString('utf8') ?? '{}'
    ) as ScanSummary;
    expect(summary.scan).toBe('summary');
    expect(summary.rules).toEqual([
      expect.objectContaining({
        id: 'image-alt',
        tags: expect.arrayContaining(['wcag2a', 'wcag111']),
        elements: [
          expect.objectContaining({ selector: '#known', status: 'known' }),
          expect.objectContaining({ selector: '#new', status: 'new' }),
        ],
      }),
    ]);
    expect(summary.fixed).toEqual(['image-alt #gone']);
  });
});
