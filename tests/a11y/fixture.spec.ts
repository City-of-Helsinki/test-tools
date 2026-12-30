import { readFile } from 'node:fs/promises';
import { test as base, expect } from '@playwright/test';
import { withA11y } from '../../src/a11y/index.js';

const BASELINE_DIR = 'test-results/fixture-baseline';

const test = withA11y(base, { baselineDir: BASELINE_DIR });

const MISSING_ALT_PAGE = `<!doctype html><html lang="fi"><head><title>Etusivu</title></head>
<body><main><h1>Etusivu</h1><img id="logo" src="data:,"></main></body></html>`;

test.describe('withA11y', () => {
  test.afterEach(() => {
    delete process.env.A11Y_UPDATE_BASELINE;
  });

  test('scans the page and attaches the results to the running test', async ({
    page,
    checkA11y,
  }, testInfo) => {
    await page.setContent(MISSING_ALT_PAGE);

    await expect(checkA11y(page, 'fixture missing alt')).rejects.toThrow(
      /image-alt[\s\S]*#logo/
    );
    expect(testInfo.attachments.map((a) => a.name)).toContain(
      'a11y: fixture missing alt'
    );
  });

  test('uses the configured baseline directory', async ({
    page,
    checkA11y,
  }) => {
    await page.setContent(MISSING_ALT_PAGE);
    process.env.A11Y_UPDATE_BASELINE = '1';

    await checkA11y(page, 'fixture baseline');

    const written = JSON.parse(
      await readFile(`${BASELINE_DIR}/fixture-baseline.json`, 'utf8')
    );
    expect(written).toEqual({
      scan: 'fixture baseline',
      violations: ['image-alt #logo'],
    });
  });
});
