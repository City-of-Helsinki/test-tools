import { describe, expect, it } from 'vitest';
import type { Violation } from '../baseline.js';
import {
  countIssues,
  formatNewViolations,
  renderReport,
  summarizeScan,
  wcagLabel,
  type ScanSummary,
} from '../report.js';

const BUTTON_NAME: Violation = {
  id: 'button-name',
  impact: 'critical',
  help: 'Buttons must have discernible text',
  helpUrl:
    'https://dequeuniversity.com/rules/axe/4.14/button-name?application=playwright',
  tags: ['cat.name-role-value', 'wcag2a', 'wcag412'],
  nodes: [
    {
      target: ['.hds-notification > button'],
      html: '<button type="button" class="hds-notification__close-button"></button>',
    },
  ],
};

const LINK_NAME = (...targets: string[]): Violation => ({
  id: 'label-content-name-mismatch',
  impact: 'serious',
  help: 'Elements must have their visible text as part of their accessible name',
  helpUrl:
    'https://dequeuniversity.com/rules/axe/4.14/label-content-name-mismatch',
  tags: ['wcag21a', 'wcag253'],
  nodes: targets.map((t) => ({
    target: [t],
    html: `<a href="${t}" aria-label="Tietosuoja">Lue lisää</a>`,
  })),
});

describe('summarizeScan', () => {
  it('marks elements in the baseline as known and the rest as new', () => {
    const summary = summarizeScan(
      'front page',
      [LINK_NAME('#a', '#b')],
      ['label-content-name-mismatch #a']
    );
    expect(
      summary.rules[0]?.elements.map((e) => [e.selector, e.status])
    ).toEqual([
      ['#a', 'known'],
      ['#b', 'new'],
    ]);
  });

  it('treats the same element failing another rule as new', () => {
    const summary = summarizeScan(
      'front page',
      [LINK_NAME('#a')],
      ['image-alt #a']
    );
    expect(summary.rules[0]?.elements[0]?.status).toBe('new');
  });

  it('lists baselined fingerprints that no longer occur as fixed', () => {
    const summary = summarizeScan(
      'front page',
      [LINK_NAME('#a')],
      ['label-content-name-mismatch #a', 'image-alt #logo']
    );
    expect(summary.fixed).toEqual(['image-alt #logo']);
  });

  it('shows the original selector but matches the baseline without class hashes', () => {
    const summary = summarizeScan(
      'front page',
      [LINK_NAME('._link_1hrnq_8')],
      ['label-content-name-mismatch ._link']
    );
    expect(summary.rules[0]?.elements[0]).toMatchObject({
      selector: '._link_1hrnq_8',
      status: 'known',
    });
  });
});

describe('formatNewViolations', () => {
  it('lists rule, impact, help link and new elements only', () => {
    const text = formatNewViolations(
      summarizeScan(
        'front page',
        [BUTTON_NAME, LINK_NAME('#known', '#new')],
        [
          'button-name .hds-notification > button',
          'label-content-name-mismatch #known',
        ]
      )
    );
    expect(text).toContain('[serious] label-content-name-mismatch: Elements');
    expect(text).toContain(
      'https://dequeuniversity.com/rules/axe/4.14/label-content-name-mismatch'
    );
    expect(text).toContain('- #new');
    expect(text).not.toContain('#known');
    expect(text).not.toContain('button-name');
  });

  it('is empty when every violation is known', () => {
    const summary = summarizeScan(
      'front page',
      [LINK_NAME('#a')],
      ['label-content-name-mismatch #a']
    );
    expect(formatNewViolations(summary)).toBe('');
  });
});

describe('wcagLabel', () => {
  it('reads criteria and level from axe tags', () => {
    expect(wcagLabel(['wcag2a', 'wcag412'])).toBe('WCAG 4.1.2 (A)');
    expect(wcagLabel(['wcag2aa', 'wcag143'])).toBe('WCAG 1.4.3 (AA)');
    expect(wcagLabel(['wcag21aa', 'wcag1410'])).toBe('WCAG 1.4.10 (AA)');
    expect(wcagLabel(['wcag2a', 'wcag111', 'wcag412'])).toBe(
      'WCAG 1.1.1, 4.1.2 (A)'
    );
  });

  it('is empty without a success criterion tag', () => {
    expect(wcagLabel(['best-practice'])).toBe('');
  });
});

describe('countIssues', () => {
  it('counts one issue per rule and each element once across scans and repeated runs', () => {
    const front = summarizeScan('front page', [LINK_NAME('#a', '#b')], []);
    const info = summarizeScan('info page', [LINK_NAME('#a')], []);
    // A retry or a second browser produces the same scan again.
    expect(countIssues([front, info, front])).toMatchObject({
      scans: 2,
      newIssues: 1,
      newElements: 2,
      knownIssues: 0,
    });
  });

  it('counts fixed issues per rule', () => {
    const summary = summarizeScan(
      'front page',
      [],
      ['image-alt #a', 'image-alt #b', 'label #c']
    );
    expect(countIssues([summary])).toMatchObject({
      fixedIssues: 2,
      fixedElements: 3,
    });
  });
});

describe('repeated runs of a scan', () => {
  const baseline = ['label-content-name-mismatch #a'];
  const found = summarizeScan('front page', [LINK_NAME('#a')], baseline);
  const missing = summarizeScan('front page', [], baseline);

  it.each([
    ['found first', [found, missing]],
    ['found last', [missing, found]],
  ])('does not count an issue as fixed when a run finds it (%s)', (_, runs) => {
    expect(countIssues(runs)).toMatchObject({
      knownElements: 1,
      fixedElements: 0,
    });
  });

  it('still lists it as fixed for the scans where no run finds it', () => {
    const infoPage = summarizeScan('info page', [], baseline);
    const report = renderReport([missing, found, infoPage], {
      date: new Date('2026-12-30T08:00:00Z'),
    });
    expect(report).toContain('- `label-content-name-mismatch #a`: info page\n');
  });
});

describe('renderReport', () => {
  it('escapes pipes in scan names, which would end the table cell', () => {
    const report = renderReport(
      [summarizeScan('Home | mobile', [LINK_NAME('#a')], [])],
      { date: new Date('2026-12-30T08:00:00Z') }
    );
    expect(report).toContain('| `#a` | Home \\| mobile |');
  });

  const summaries: ScanSummary[] = [
    summarizeScan(
      'info page',
      [LINK_NAME('#a', 'iframe | #b')],
      ['label-content-name-mismatch #a', 'image-alt #logo']
    ),
    summarizeScan(
      'hearing',
      [BUTTON_NAME, LINK_NAME('#a')],
      ['label-content-name-mismatch #a']
    ),
  ];

  it('renders new, known and fixed issues', () => {
    expect(
      renderReport(summaries, {
        name: 'kerrokantasi-ui',
        date: new Date(Date.UTC(2026, 11, 21, 14, 2)),
      })
    ).toMatchInlineSnapshot(`
      "# Accessibility report

      kerrokantasi-ui · 2026-12-21 14:02 UTC · 2 scans · WCAG 2.1 A/AA

      |  | Issues | Elements |
      |---|---|---|
      | **New** (fails the tests) | 2 | 2 |
      | Known (in the baseline) | 1 | 1 |
      | Fixed (remove from the baseline) | 1 | 1 |

      ## New

      ### button-name: Buttons must have discernible text

      WCAG 4.1.2 (A) · critical · [axe rule](https://dequeuniversity.com/rules/axe/4.14/button-name)

      | Element | Scans |
      |---|---|
      | \`.hds-notification > button\` | hearing |

      \`\`\`html
      <button type="button" class="hds-notification__close-button"></button>
      \`\`\`

      ### label-content-name-mismatch: Elements must have their visible text as part of their accessible name

      WCAG 2.5.3 (A) · serious · [axe rule](https://dequeuniversity.com/rules/axe/4.14/label-content-name-mismatch)

      | Element | Scans |
      |---|---|
      | \`iframe \\| #b\` | info page |

      \`\`\`html
      <a href="iframe | #b" aria-label="Tietosuoja">Lue lisää</a>
      \`\`\`

      ## Known

      ### label-content-name-mismatch: Elements must have their visible text as part of their accessible name

      WCAG 2.5.3 (A) · serious · [axe rule](https://dequeuniversity.com/rules/axe/4.14/label-content-name-mismatch)

      | Element | Scans |
      |---|---|
      | \`#a\` | hearing, info page |

      \`\`\`html
      <a href="#a" aria-label="Tietosuoja">Lue lisää</a>
      \`\`\`

      ## Fixed

      Run with \`A11Y_UPDATE_BASELINE=1\` to remove these from the baseline.

      - \`image-alt #logo\`: info page

      ---
      Only scans that ran are included. Baseline entries of scans that did not run are not checked.
      "
    `);
  });

  it('says when there are no violations', () => {
    const report = renderReport([summarizeScan('front page', [], [])], {
      date: new Date(Date.UTC(2026, 11, 21, 14, 2)),
    });
    expect(report).toContain('2026-12-21 14:02 UTC · 1 scan ·');
    expect(report).toContain('| **New** (fails the tests) | 0 | 0 |');
    expect(report).not.toContain('## ');
  });
});
