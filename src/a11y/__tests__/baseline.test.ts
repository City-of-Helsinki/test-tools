import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  fingerprint,
  fingerprintsOf,
  parseBaseline,
  readBaseline,
  scanFileName,
  stripClassHashes,
  writeBaseline,
  type Violation,
} from '../baseline.js';

const violation = (id: string, ...targets: unknown[][]): Violation => ({
  id,
  impact: 'serious',
  help: `${id} help`,
  helpUrl: `https://dequeuniversity.com/rules/axe/4.11/${id}`,
  nodes: targets.map((target) => ({ target })),
});

describe('fingerprint', () => {
  it('identifies a violation by rule and target', () => {
    expect(fingerprint('image-alt', { target: ['#logo'] })).toBe(
      'image-alt #logo'
    );
  });

  it('keeps shadow DOM and iframe target paths distinct', () => {
    const shadow = fingerprint('label', { target: [['my-input', 'input']] });
    const iframe = fingerprint('label', { target: ['iframe', 'input'] });
    expect(shadow).toBe('label my-input >>> input');
    expect(iframe).toBe('label iframe | input');
    expect(shadow).not.toBe(iframe);
  });

  it('dedupes and sorts fingerprints across violations', () => {
    const fps = fingerprintsOf([
      violation('label', ['#b'], ['#a']),
      violation('image-alt', ['#a']),
      violation('label', ['#a']),
    ]);
    expect(fps).toEqual(['image-alt #a', 'label #a', 'label #b']);
  });

  it('sorts independently of the locale, so baseline files stay stable', () => {
    const fps = fingerprintsOf([violation('label', ['#a'], ['#ä'], ['#B'])]);
    expect(fps).toEqual(['label #B', 'label #a', 'label #ä']);
  });
});

describe('stripClassHashes', () => {
  it('removes CSS module hashes from HDS class names', () => {
    expect(
      stripClassHashes(
        '.Breadcrumb-module_listItem__jt-AB.breadcrumb_hds-breadcrumb__list-item__x5LfD:nth-child(1) > ' +
          '.Breadcrumb-module_link__wWMWR.breadcrumb_hds-breadcrumb__link__mrCFF[href="/"]'
      )
    ).toBe(
      '.Breadcrumb-module_listItem.breadcrumb_hds-breadcrumb__list-item:nth-child(1) > ' +
        '.Breadcrumb-module_link.breadcrumb_hds-breadcrumb__link[href="/"]'
    );
    expect(stripClassHashes('.TextInput-module_invalid__9z-Q- > input')).toBe(
      '.TextInput-module_invalid > input'
    );
  });

  it('removes hashes from Vite CSS module class names', () => {
    expect(
      stripClassHashes('._inputWrapper_1hrnq_8 > ._totalPrice_1l2ma_1')
    ).toBe('._inputWrapper > ._totalPrice');
  });

  it('keeps plain, BEM and third-party class names, ids and attribute values', () => {
    const selectors = [
      '.hds-text-input__label',
      '.text-input__label__input',
      '.ck-dropdown__panel_nw',
      '.leaflet-popup-tip-container',
      '#maincontent > .card__title',
      'button[aria-label="Valikko"]',
      'a[href="/x.Breadcrumb-module_link__wWMWR"]',
    ];
    for (const selector of selectors) {
      expect(stripClassHashes(selector)).toBe(selector);
    }
  });

  it('gives the same fingerprint before and after a dependency upgrade changes the hashes', () => {
    const before = fingerprint('color-contrast', {
      target: [
        '.Breadcrumb-module_link__wWMWR.breadcrumb_hds-breadcrumb__link__mrCFF',
      ],
    });
    const after = fingerprint('color-contrast', {
      target: [
        '.Breadcrumb-module_link__Q1a2B.breadcrumb_hds-breadcrumb__link__zz9_x',
      ],
    });
    expect(after).toBe(before);
  });
});

describe('scanFileName', () => {
  it('makes a readable, filesystem-safe file name', () => {
    expect(scanFileName('Resource page / opening hours (sv)')).toBe(
      'resource-page-opening-hours-sv.json'
    );
  });

  it('transliterates Nordic letters instead of dropping them', () => {
    expect(scanFileName('Aukioloajat – Päivä Å')).toBe(
      'aukioloajat-paiva-a.json'
    );
  });

  it('rejects names without usable characters', () => {
    expect(() => scanFileName(' / !')).toThrow(/Invalid a11y scan name/);
  });
});

describe('parseBaseline', () => {
  it('rejects malformed content', () => {
    expect(() =>
      parseBaseline('{"scan":"x","violations":[1]}', 'f.json')
    ).toThrow(/Malformed/);
    expect(() => parseBaseline('[]', 'f.json')).toThrow(/Malformed/);
  });
});

describe('baseline files', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'a11y-baseline-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('returns an empty baseline for a scan without a file', async () => {
    expect(await readBaseline(dir, 'front page')).toEqual([]);
  });

  it('round-trips violations through the baseline file', async () => {
    await writeBaseline(dir, 'front page', [violation('image-alt', ['#logo'])]);
    expect(await readBaseline(dir, 'front page')).toEqual(['image-alt #logo']);
  });

  it('removes the file when a scan becomes clean', async () => {
    await writeBaseline(dir, 'front page', [violation('image-alt', ['#logo'])]);
    await writeBaseline(dir, 'front page', []);
    await expect(readFile(path.join(dir, 'front-page.json'))).rejects.toThrow(
      /ENOENT/
    );
  });

  it('refuses a baseline file that belongs to another scan name', async () => {
    await writeFile(
      path.join(dir, 'front-page.json'),
      JSON.stringify({ scan: 'Front page!', violations: [] })
    );
    await expect(readBaseline(dir, 'front page')).rejects.toThrow(
      /belongs to scan "Front page!"/
    );
  });

  it('does not overwrite or remove the baseline of another scan', async () => {
    await writeBaseline(dir, 'Front page', [violation('image-alt', ['#logo'])]);

    await expect(
      writeBaseline(dir, 'front-page', [violation('label', ['#name'])])
    ).rejects.toThrow(/belongs to scan "Front page"/);
    await expect(writeBaseline(dir, 'front-page', [])).rejects.toThrow(
      /belongs to scan "Front page"/
    );
    expect(await readBaseline(dir, 'Front page')).toEqual(['image-alt #logo']);
  });
});
