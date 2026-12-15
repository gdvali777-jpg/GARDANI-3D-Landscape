import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AR_ENABLED, LANGS, STRINGS } from '../../src/i18n.js';

test('arabic is switched off and the translations stay', () => {
  assert.equal(AR_ENABLED, false);
  assert.deepEqual(LANGS, ['ka', 'en', 'ru', 'he']);
  assert.equal(typeof STRINGS.ar.explore, 'string');
  assert.ok(STRINGS.ar.explore.length > 0);
});

test('the sitemap and the page have no arabic alternate', () => {
  const sitemap = readFileSync(new URL('../../public/sitemap.xml', import.meta.url), 'utf8');
  const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
  assert.equal(sitemap.includes('hreflang'), false);
  assert.equal(sitemap.includes('/ar'), false);
  assert.equal(html.includes('hreflang'), false);
  assert.match(html, /var AR_ENABLED = __AR_ENABLED__/);
});
