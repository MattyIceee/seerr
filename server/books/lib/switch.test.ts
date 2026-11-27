import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';

import { booksEnabled, booksForceDisabled } from '@server/books/lib/switch';
import { getSettings } from '@server/lib/settings';

const settings = getSettings();
const originalEnabled = settings.books.enabled;
const originalForceDisabled = process.env.BOOKS_FORCE_DISABLED;

const setForceDisabled = (value: string | undefined) => {
  if (value === undefined) {
    delete process.env.BOOKS_FORCE_DISABLED;
  } else {
    process.env.BOOKS_FORCE_DISABLED = value;
  }
};

afterEach(() => {
  settings.books.enabled = originalEnabled;
  setForceDisabled(originalForceDisabled);
});

describe('books switch', () => {
  for (const value of [undefined, 'true', 'TRUE', 'false']) {
    for (const enabled of [false, true]) {
      it(`handles ${value ?? 'unset'} with books ${enabled ? 'on' : 'off'}`, () => {
        setForceDisabled(value);
        settings.books.enabled = enabled;

        const forceDisabled = value?.toLowerCase() === 'true';
        const expected = !forceDisabled && enabled;

        assert.equal(booksForceDisabled(), forceDisabled);
        assert.equal(booksEnabled(), expected);
        assert.equal(settings.fullPublicSettings.booksEnabled, expected);
      });
    }
  }
});
