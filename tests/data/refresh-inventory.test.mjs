// Data refresh: node --test tests/data
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { applyInventory, fetchBitrixRows, aptId } from '../../scripts/refresh-inventory.mjs';

const doc = JSON.parse(readFileSync(new URL('../../public/data/apartments.json', import.meta.url), 'utf8'));
const LABEL = { available: 'თავისუფალი', reserved: 'დაჯავშნილი', sold: 'გაყიდული', queue: 'ჯავშნის რიგი', nfs: 'NFS' };
const BLOCK = { I: 'HISNI1', II: 'HISNI2', III: 'HISNI3' };
// The Gardani file is not a Hisni catalog. The old refresh must refuse it.
const asIs = () => doc.apartments.filter((a) => a.block in BLOCK).map((a) => ({ block: BLOCK[a.block], floor: a.floor, number: a.number, status: LABEL[a.status], price: a.price_usd ?? 150000 }));

test('ids follow the site convention', () => {
  assert.equal(aptId('III', 6, 2), 'B3-06-002');
});

test('the Hisni refresh refuses the Gardani file', () => {
  assert.equal(asIs().length, 0);
  const refused = applyInventory(doc, [{ block: 'HISNI1', floor: 6, number: 1, status: 'თავისუფალი', price: 1000 }]);
  assert.ok(refused.errors.length > 0);
  assert.equal(refused.doc, doc);
});

test('Bitrix REST: maps list properties, follows pages, read-only methods only', async () => {
  const calls = [];
  const props = [
    { ID: 76, NAME: 'სტატუსი', PROPERTY_TYPE: 'L' },
    { ID: 79, NAME: 'სართული', PROPERTY_TYPE: 'N' },
    { ID: 82, NAME: 'ბინის ნომერი', PROPERTY_TYPE: 'S' },
    { ID: 98, NAME: 'ბლოკი', PROPERTY_TYPE: 'L', VALUES: { 501: { ID: 501, VALUE: 'HISNI3' } } },
  ];
  const pages = [
    { result: [{ ID: 1, PRICE: '130620.00', PROPERTY_76: { valueId: 9, value: '301' }, PROPERTY_79: { value: '6' }, PROPERTY_82: { value: '2' }, PROPERTY_98: { value: '501' } }], next: 50 },
    { result: [{ ID: 2, PRICE: '0', PROPERTY_76: { value: '302' }, PROPERTY_79: { value: '6' }, PROPERTY_82: { value: '1' }, PROPERTY_98: { value: '501' } }] },
  ];
  const fetchImpl = async (url, init) => {
    const method = url.split('/').pop().replace('.json', '');
    calls.push(method);
    const body = JSON.parse(init.body);
    let result;
    if (method === 'crm.product.property.list') result = { result: props };
    else if (method === 'crm.product.property.get') result = { result: { VALUES: { 301: { VALUE: 'თავისუფალი' }, 302: { VALUE: 'გაყიდული' } } } };
    else if (method === 'crm.product.list') { assert.equal(body.filter.SECTION_ID, 68); result = pages[body.start ? 1 : 0]; }
    return { ok: true, json: async () => result };
  };
  const rows = await fetchBitrixRows('https://crm.biograpi.ge/rest/1/secret/', { fetchImpl });
  assert.deepEqual(rows.map(({ block, floor, number, status, price }) => ({ block, floor, number, status, price })), [
    { block: 'HISNI3', floor: '6', number: '2', status: 'თავისუფალი', price: '130620.00' },
    { block: 'HISNI3', floor: '6', number: '1', status: 'გაყიდული', price: '0' },
  ]);
  assert.ok(calls.every((m) => /\.(list|get)$/.test(m)), `only read calls: ${calls}`);
});

test('Bitrix REST: rejects a webhook outside crm.biograpi.ge', async () => {
  await assert.rejects(fetchBitrixRows('https://example.com/rest/1/x/'), /crm\.biograpi\.ge/);
});

