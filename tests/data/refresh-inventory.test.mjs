// Data refresh: node --test tests/data
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { applyInventory, fetchBitrixRows, aptKey, changeCounts, today } from '../../scripts/refresh-inventory.mjs';

const doc = JSON.parse(readFileSync(new URL('../../public/data/apartments.json', import.meta.url), 'utf8'));
const LABEL = { available: 'თავისუფალი', reserved: 'დაჯავშნილი', sold: 'გაყიდული', queue: 'ჯავშნის რიგი', nfs: 'NFS' };
// Rows that describe the file exactly as it is now. Non-apartments are ignored.
const asIs = () => doc.apartments.map((a) => ({ floor: a.floor, number: a.number, status: LABEL[a.status], price: a.price_usd ?? 150000, type: 'ბინა' }));

// A tiny catalog for checks that used to search the live file for a status.
// A normal sale can remove the last queue, sold, or available apartment, and
// the refresh job runs these tests before it reads Bitrix.
function fixture(n) {
  const apartments = [];
  for (let i = 0; i < n; i++) {
    apartments.push({
      id: `GD-05-${String(i + 1).padStart(3, '0')}`,
      block: 'GD',
      floor: 5,
      number: String(i + 1),
      status: 'available',
      area_m2: 40 + i,
      slot: i + 1,
      type_key: 'L5-01',
      price_usd: 100000 + i,
      price_per_m2_usd: 1,
    });
  }
  return {
    meta: { updated: '2020-01-01', site_snapshot: { date: '2020-01-01', time: '08:00', note: 'fixture' } },
    blocks: [{ id: 'GD', snapshot: '2020-01-01' }],
    types: [{ key: 'L5-01', plan_3d: 'plans/iso/L5-01.webp', outline: [[0, 0], [1, 0], [1, 1]] }],
    apartments,
  };
}
const rowsFor = (sample) => sample.apartments.map((a) => ({
  floor: a.floor, number: a.number, status: LABEL[a.status], price: a.price_usd ?? 150000, type: 'ბინა',
}));

test('floor and number identify a site apartment', () => {
  assert.equal(aptKey(20, '226'), '20:226');
});

test('unchanged catalog: no changes, file bytes identical', () => {
  const { doc: next, changes, errors } = applyInventory(doc, asIs(), { date: '2030-01-01' });
  assert.deepEqual(errors, []);
  assert.equal(changes.length, 0);
  assert.equal(JSON.stringify(next), JSON.stringify(doc));
});

test('status and price change; price only kept for available; area stays', () => {
  const sample = fixture(4);
  const rows = rowsFor(sample);
  rows[0].status = LABEL.sold;
  rows[1].status = LABEL.available;
  rows[1].price = 123456.4;
  const { doc: next, changes, errors } = applyInventory(sample, rows, { date: '2030-01-01' });
  assert.deepEqual(errors, []);
  const counts = changeCounts(changes);
  assert.equal(counts.status, 1);
  assert.equal(counts.price, 2);
  assert.equal(counts.area, 0);
  const sold = next.apartments[0];
  const priced = next.apartments[1];
  assert.equal(sold.status, 'sold');
  assert.equal(sold.price_usd, undefined);
  assert.equal(priced.status, 'available');
  assert.equal(priced.price_usd, 123456);
  assert.equal(priced.price_per_m2_usd, Math.round((123456 / priced.area_m2) * 100) / 100);
  assert.equal(priced.area_m2, sample.apartments[1].area_m2);
  assert.equal(next.types[0].plan_3d, sample.types[0].plan_3d);
  assert.deepEqual(next.types[0].outline, sample.types[0].outline);
  assert.equal(next.apartments.some((x) => x.status !== 'available' && x.price_usd != null), false);
  assert.equal(next.apartments.some((x) => x.deal_id != null || x.bitrix_id != null), false);
  assert.equal(next.meta.updated, '2030-01-01');
  assert.equal(next.meta.site_snapshot.date, '2030-01-01');
  assert.equal(next.blocks.find((b) => b.id === 'GD').snapshot, '2030-01-01');
  assert.deepEqual(next.apartments.map((x) => [x.id, x.area_m2, x.slot, x.type_key]), sample.apartments.map((x) => [x.id, x.area_m2, x.slot, x.type_key]));
});

test('sold, reserved, queue and nfs all drop the price', () => {
  for (const status of ['sold', 'reserved', 'queue', 'nfs']) {
    const sample = fixture(8);
    const rows = rowsFor(sample);
    rows[0].status = LABEL[status];
    const { doc: next, errors } = applyInventory(sample, rows, { date: '2030-01-01' });
    assert.deepEqual(errors, [], status);
    assert.equal(next.apartments[0].status, status);
    assert.equal(next.apartments[0].price_usd, undefined, status);
    assert.equal(next.apartments[0].price_per_m2_usd, undefined, status);
  }
});

test('a same-day status change still writes the snapshot clock', () => {
  const sample = fixture(8);
  const day = today();
  sample.meta.updated = day;
  sample.meta.site_snapshot.date = day;
  sample.meta.site_snapshot.time = '99:99';
  sample.blocks[0].snapshot = day;
  const rows = rowsFor(sample);
  rows[0].status = LABEL.queue;
  const { doc: next, changes, errors } = applyInventory(sample, rows);
  assert.deepEqual(errors, []);
  assert.equal(changes.length, 1);
  assert.equal(next.apartments[0].status, 'queue');
  assert.equal(next.apartments[0].price_usd, undefined);
  assert.equal(next.meta.updated, day);
  assert.equal(next.meta.site_snapshot.date, day);
  assert.match(next.meta.site_snapshot.time, /^\d{2}:\d{2}$/);
  assert.notEqual(next.meta.site_snapshot.time, '99:99');
  assert.equal(next.blocks[0].snapshot, day);
});

test('a live catalog change keeps plans and outlines', () => {
  const rows = asIs();
  rows[0].status = rows[0].status === LABEL.sold ? LABEL.available : LABEL.sold;
  if (rows[0].status === LABEL.available) rows[0].price = 222222;
  const { doc: next, changes, errors } = applyInventory(doc, rows, { date: '2030-01-01' });
  assert.deepEqual(errors, []);
  assert.ok(changes.length >= 1);
  assert.equal(next.types.find((t) => t.key === 'L13-01').plan_3d, doc.types.find((t) => t.key === 'L13-01').plan_3d);
  assert.deepEqual(next.types.find((t) => t.key === 'L13-01').outline, doc.types.find((t) => t.key === 'L13-01').outline);
  assert.equal(next.apartments.some((x) => x.status !== 'available' && x.price_usd != null), false);
  assert.equal(next.apartments.some((x) => x.deal_id != null || x.bitrix_id != null), false);
  assert.deepEqual(next.apartments.map((x) => [x.id, x.area_m2, x.slot, x.type_key]), doc.apartments.map((x) => [x.id, x.area_m2, x.slot, x.type_key]));
});

test('non-apartments are ignored and do not have to match the site', () => {
  const rows = asIs();
  rows.push({ floor: 1, number: 1, status: LABEL.sold, price: 1, type: 'პარკინგი' });
  const { changes, errors } = applyInventory(doc, rows);
  assert.deepEqual(errors, []);
  assert.equal(changes.length, 0);
});

test('refuses: missing apartment', () => {
  const r = applyInventory(doc, asIs().slice(1));
  assert.match(r.errors.join(), /missing in Bitrix/);
  assert.equal(r.doc, doc);
});

test('refuses: unknown status, duplicate, available without price', () => {
  const rows = asIs();
  rows[0].status = 'რაღაც';
  rows.push({ ...rows[1] });
  // Force the empty-price case onto a known row. The catalog may have no available apartments.
  rows[2].status = LABEL.available;
  rows[2].price = '';
  const r = applyInventory(doc, rows);
  const e = r.errors.join('\n');
  assert.match(e, /unknown status/);
  assert.match(e, /duplicate/);
  assert.match(e, /available without price/);
});

test('refuses a mass status change above the limit', () => {
  const sample = fixture(8);
  const rows = rowsFor(sample).map((r) => ({ ...r, status: LABEL.sold }));
  const r = applyInventory(sample, rows);
  assert.match(r.errors.join(), /refusing/);
  assert.equal(r.doc, sample);
});

test('a status change at the 25% limit is kept', () => {
  const sample = fixture(8);
  const rows = rowsFor(sample);
  rows[0].status = LABEL.sold;
  rows[1].status = LABEL.sold;
  const r = applyInventory(sample, rows, { date: '2030-01-01' });
  assert.deepEqual(r.errors, []);
  assert.equal(changeCounts(r.changes).status, 2);
});

test('every site apartment is matched exactly once', () => {
  const { errors } = applyInventory(doc, asIs());
  assert.deepEqual(errors, []);
  assert.equal(new Set(doc.apartments.map((a) => aptKey(a.floor, a.number))).size, doc.apartments.length);
});

test('Bitrix REST: Gardani section, apartments only, read-only methods', async () => {
  const calls = [];
  const props = [
    { ID: 76, NAME: 'სტატუსი', PROPERTY_TYPE: 'L' },
    { ID: 79, NAME: 'სართული', PROPERTY_TYPE: 'N' },
    { ID: 82, NAME: 'ბინის ნომერი', PROPERTY_TYPE: 'S' },
    { ID: 90, NAME: 'ფართის ტიპი', PROPERTY_TYPE: 'L' },
  ];
  const products = [
    { ID: 9, PRICE: '149655.00', SECTION_ID: 70, PROPERTY_76: { value: '301' }, PROPERTY_79: { value: '5' }, PROPERTY_82: { value: '1' }, PROPERTY_90: { value: '401' } },
    { ID: 10, PRICE: '10', SECTION_ID: 70, PROPERTY_76: { value: '302' }, PROPERTY_79: { value: '1' }, PROPERTY_82: { value: '1' }, PROPERTY_90: { value: '402' } },
  ];
  const fetchImpl = async (url, init) => {
    const method = url.split('/').pop().replace('.json', '');
    calls.push(method);
    const body = JSON.parse(init.body);
    let result;
    if (method === 'crm.product.property.list') result = { result: props };
    else if (method === 'crm.product.property.get') {
      const values = body.id === 90
        ? { 401: { VALUE: 'ბინა' }, 402: { VALUE: 'პარკინგი' } }
        : { 301: { VALUE: 'თავისუფალი' }, 302: { VALUE: 'გაყიდული' } };
      result = { result: { VALUES: values } };
    } else if (method === 'crm.productsection.list') result = { result: [{ ID: 68, NAME: 'HISNI' }, { ID: 70, NAME: 'GARDANI' }] };
    else if (method === 'crm.product.list') { assert.equal(body.filter.SECTION_ID, 70); result = { result: products }; }
    else throw new Error(method);
    return { ok: true, json: async () => result };
  };
  const rows = await fetchBitrixRows('https://crm.biograpi.ge/rest/1/secret/', { fetchImpl });
  assert.deepEqual(rows.map(({ floor, number, status, type, price }) => ({ floor, number, status, type, price })), [
    { floor: '5', number: '1', status: 'თავისუფალი', type: 'ბინა', price: '149655.00' },
  ]);
  assert.equal(rows.some((r) => r.bitrix_id != null || r.deal_id != null), false);
  assert.ok(calls.every((m) => /\.(list|get)$/.test(m)), `only read calls: ${calls}`);
});

test('Bitrix REST: rejects a webhook outside crm.biograpi.ge', async () => {
  await assert.rejects(fetchBitrixRows('https://example.com/rest/1/x/'), /crm\.biograpi\.ge/);
});

test('half-dollar rounding is not a price change', () => {
  const sample = fixture(1);
  const rows = rowsFor(sample);
  rows[0].price = sample.apartments[0].price_usd + 0.5;
  const { changes, errors } = applyInventory(sample, rows);
  assert.deepEqual(errors, []);
  assert.equal(changes.length, 0);
});
