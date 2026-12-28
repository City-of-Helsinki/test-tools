/** Playwright fixture that adds `checkA11y` to the tests. Usage: see the README. */
import type { Fixtures, Page, TestType } from '@playwright/test';
import {
  createA11yChecker,
  type A11yCheckerOptions,
  type A11yScanOptions,
} from './checker.js';

export type CheckA11y = (
  page: Page,
  scanName: string,
  options?: A11yScanOptions
) => Promise<void>;

export interface A11yFixtures {
  checkA11y: CheckA11y;
}

export const withA11y = <T extends object, W extends object>(
  base: TestType<T, W>,
  options: A11yCheckerOptions
): TestType<T & A11yFixtures, W> => {
  const check = createA11yChecker(options);
  const fixtures: Fixtures<A11yFixtures> = {
    // Playwright requires an object pattern as the first argument of a fixture.
    // eslint-disable-next-line no-empty-pattern
    checkA11y: async ({}, use, testInfo) => {
      await use((page, scanName, scanOptions) =>
        check(page, testInfo, scanName, scanOptions)
      );
    },
  };
  // The fixture uses no fixtures of `base`, so it fits any test type. TypeScript
  // can't resolve that through the generic base type, hence the cast.
  return base.extend<A11yFixtures>(
    fixtures as Fixtures<A11yFixtures, object, T, W>
  );
};
