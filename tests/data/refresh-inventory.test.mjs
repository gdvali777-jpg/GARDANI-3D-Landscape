// Data refresh: node --test tests/data
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { applyInventory, fetchBitrixRows, aptKey, changeCounts } from '../../scripts/refresh-inventory.mjs';

const doc = JSON.parse(readFileSync(new URL('../../public/data/apartments.json', import.meta.url), 'utf8'));
const LABEL = { available: 'თავისუფალი', reserved: 'დაჯავშნილი', sold: 'გაყიდული', queue: 'ჯავშნის რიგი', nfs: 'NFS' };
// Rows that describe the file exactly as it is now. Non-apartments are ignored.
const asIs = () => doc.apartments.map((a) => ({ floor: a.floor, number: a.number, status: LABEL[a.status], price: a.price_usd ?? 150000, type: 'ბინა' }));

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
  const rows = asIs();
  const sold = rows.find((r) => r.status === LABEL.available);
  const freed = rows.find((r) => r !== sold && r.status === LABEL.sold);
  sold.status = LABEL.sold;
  freed.status = LABEL.available; freed.price = 123456.4;
  const { doc: next, changes, errors } = applyInventory(doc, rows, { date: '2030-01-01' });
  assert.deepEqual(errors, []);
  const counts = changeCounts(changes);
  assert.equal(counts.status, 2);
  assert.equal(counts.area, 0);
  const a = next.apartments.find((x) => x.floor === Number(freed.floor) && Number(x.number) === Number(freed.number));
  assert.equal(a.status, 'available');
  assert.equal(a.price_usd, 123456);
  assert.equal(a.price_per_m2_usd, Math.round((123456 / a.area_m2) * 100) / 100);
  assert.equal(a.area_m2, doc.apartments.find((x) => x.id === a.id).area_m2);
  assert.equal(next.types.find((t) => t.key === 'L13-01').plan_3d, doc.types.find((t) => t.key === 'L13-01').plan_3d);
  assert.deepEqual(next.types.find((t) => t.key === 'L13-01').outline, doc.types.find((t) => t.key === 'L13-01').outline);
  assert.equal(next.apartments.some((x) => x.status !== 'available' && x.price_usd != null), false);
  assert.equal(next.apartments.some((x) => x.deal_id != null || x.bitrix_id != null), false);
  assert.equal(next.meta.updated, '2030-01-01');
  assert.equal(next.meta.site_snapshot.date, '2030-01-01');
  assert.equal(next.blocks.find((b) => b.id === 'GD').snapshot, '2030-01-01');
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
  const av = rows.find((r) => r.status === LABEL.available); av.price = '';
  const r = applyInventory(doc, rows);
  const e = r.errors.join('\n');
  assert.match(e, /unknown status/);
  assert.match(e, /duplicate/);
  assert.match(e, /available without price/);
});

test('refuses a mass status change above the limit', () => {
  const rows = asIs().map((r) => ({ ...r, status: LABEL.sold }));
  const r = applyInventory(doc, rows);
  assert.match(r.errors.join(), /refusing/);
  assert.equal(r.doc, doc);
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
  const rows = asIs();
  const av = rows.find((r) => r.status === LABEL.available);
  av.price = av.price + 0.5;
  const { changes, errors } = applyInventory(doc, rows);
  assert.deepEqual(errors, []);
  assert.equal(changes.length, 0);
});
