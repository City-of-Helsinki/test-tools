# @city-of-helsinki/test-tools

Shared test tools for City of Helsinki projects, in one place instead of copied into every repo.

| Import                              | Tool                                                                               |
| ----------------------------------- | ---------------------------------------------------------------------------------- |
| `@city-of-helsinki/test-tools/a11y` | Playwright accessibility checks (axe, WCAG 2.1 AA) with a baseline of known issues |

## a11y

Scans a page with [axe](https://github.com/dequelabs/axe-core) using the WCAG 2.1 A/AA rules. A
test fails only on **new** violations: violations already recorded in the repo's baseline
(known issues) don't fail it, so existing debt doesn't block unrelated work.

### Install

```sh
pnpm add -D @city-of-helsinki/test-tools
```

`@playwright/test` is a peer dependency (1.58 or newer).

### Use

```ts
// e2e/fixtures.ts
import { test as base } from '@playwright/test';
import { withA11y } from '@city-of-helsinki/test-tools/a11y';

export const test = withA11y(base, { baselineDir: 'e2e/a11y-baseline' });
```

```ts
import { test } from './fixtures';

test('resource page', async ({ page, checkA11y }) => {
  await page.goto('/resource/1');
  await checkA11y(page, 'resource page');
});
```

- Scan names must be unique in the repo: each one maps to a baseline file.
- `checkA11y(page, name, { include, exclude })` limits the scan to CSS selectors. Exclude only
  content you don't own, such as third-party embeds; never your own violations.
- The full axe results are attached to the Playwright report.
- Scan states, not just URLs: open dialogs, validation errors, expanded menus.

### Baseline (known issues)

One JSON file per scan in `baselineDir`, committed to the repo. Each entry is the axe rule id and
the selector of the failing element.

```sh
A11Y_UPDATE_BASELINE=1 pnpm playwright test
```

writes the baselines of the scans that ran, instead of failing. Do this when you start using the
tool in a repo, and after fixing known issues so the baseline shrinks. A test run reports
baselined violations that no longer occur.

### Report: list of new and known issues

Add the reporter to `playwright.config.ts`:

```ts
reporter: [['list'], ['@city-of-helsinki/test-tools/a11y/reporter']],
```

Every run then writes `test-results/a11y-report.md` (option `outputFile`): the scans that ran,
grouped by axe rule, each with its WCAG criterion, impact, failing elements and the scans they
occur in.

- **New:** not in the baseline; these fail the tests.
- **Known:** in the baseline; make tickets of these.
- **Fixed:** in the baseline but no longer found; run with `A11Y_UPDATE_BASELINE=1` to remove
  them.

Give the app one documented command that runs its accessibility tests, for example
`"test:a11y:report": "./e2e/docker/run.sh e2e/tests/a11y"`.

## Development

```sh
pnpm install
pnpm typecheck && pnpm lint && pnpm test
pnpm test:e2e:docker   # Playwright tests in the official Playwright Docker image
```

To try a change in an app before publishing, pack it into the app (`pnpm link` does not work in
the app's Docker runs) and don't commit the result:

```sh
pnpm pack --out ../my-app/e2e/.local-packages/test-tools.tgz
cd ../my-app && pnpm add -D ./e2e/.local-packages/test-tools.tgz
```

## License

MIT
