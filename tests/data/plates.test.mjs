// Plate outlines must match the stated area, and floor 13 slot 1 is the large north unit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const doc = JSON.parse(readFileSync(new URL('../../public/data/apartments.json', import.meta.url), 'utf8'));

function area(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x, y] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    a += x * y2 - x2 * y;
  }
  return Math.abs(a) / 2;
}

test('every type outline is within 15 percent of its stated area', () => {
  for (const t of doc.types) {
    const ratio = area(t.outline) / t.area_m2;
    assert.ok(ratio >= 0.85 && ratio <= 1.15, `${t.key} ratio ${ratio.toFixed(3)}`);
    assert.equal(t.plan_2d, null, t.key);
    assert.equal(t.plan_3d, `plans/iso/${t.key}.webp`, t.key);
    assert.equal(t.plans_unknown, undefined, t.key);
  }
  assert.equal(doc.meta.unknown.some((s) => s.includes('plan files')), false);
});

test('floor 13 number 121 is the largest north unit', () => {
  const type = doc.types.find((t) => t.key === 'L13-01');
  const north = doc.types.filter((t) => t.plate === 'L13' && t.orientation === 'N');
  const biggest = north.reduce((best, t) => (t.area_m2 > best.area_m2 ? t : best));
  assert.equal(biggest.key, 'L13-01');
  assert.ok(area(type.outline) >= Math.max(...north.map((t) => area(t.outline))) - 0.01);
  const apt = doc.apartments.find((a) => a.floor === 13 && String(a.number) === '121');
  assert.equal(apt.type_key, 'L13-01');
});
