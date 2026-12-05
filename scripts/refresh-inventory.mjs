#!/usr/bin/env node
/*
 * Refresh apartment status and price in public/data/apartments.json from the Bitrix24 catalog.
 *
 * Only `status`, `price_usd` and `price_per_m2_usd` (plus snapshot dates) change.
 * Geometry, plans, types, area and positions are never touched. No product id and no deal id is written.
 *
 * Sources:
 *   --from-bitrix          read the Gardani catalog section over Bitrix REST (env BITRIX_WEBHOOK_URL, list/get only)
 *   --from-file <rows.json> rows: [{ floor, number, status, price, type? }]
 * Options:
 *   --dry-run              print the changes, write nothing
 *   --date YYYY-MM-DD      snapshot date (default: today in Asia/Tbilisi)
 *   --max-change <0..1>    abort when more than this share of statuses changes at once (default 0.25)
 *
 * Matching is the 2026-12-05 11:55 rule: catalog type apartment (ფართის ტიპი = ბინა),
 * matched by floor and number, every site apartment exactly once.
 * Prices are published for available apartments only.
 * Never call Bitrix from the browser and never commit or log the webhook URL.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

export const DATA_FILE = new URL('../public/data/apartments.json', import.meta.url);
export const TYPE_APARTMENT = 'ბინა';
export const STATUS = {
  'თავისუფალი': 'available', 'დაჯავშნილი': 'reserved', 'გაყიდული': 'sold', 'ჯავშნის რიგი': 'queue', NFS: 'nfs',
  free: 'available', reserved: 'reserved', sold: 'sold', queue: 'queue', nfs: 'nfs',
};
// Bitrix property names (as shown in the catalog) → row field.
export const PROPS = { status: 'სტატუსი', floor: 'სართული', number: 'ბინის ნომერი', type: 'ფართის ტიპი' };

export const aptKey = (floor, number) => `${Number(floor)}:${Number(number)}`;
export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tbilisi' }).format(new Date());
export const tbilisiTime = () => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tbilisi', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());

const isGardaniSection = (name) => /^(gardani|გარდანი)$/i.test(String(name || '').trim());

/** Apply catalog rows to the data document. Returns { doc, changes, errors } and never mutates the input. */
export function applyInventory(input, rows, { date, maxChange = 0.25 } = {}) {
  const doc = structuredClone(input);
  const errors = [];
  const site = new Map(doc.apartments.map((a) => [aptKey(a.floor, a.number), a]));
  const seen = new Set();
  const updates = [];
  for (const r of rows) {
    if (r.type != null && String(r.type).trim() !== TYPE_APARTMENT) continue;
    const floor = Number(r.floor);
    const number = Number(r.number);
    if (!Number.isInteger(floor) || !Number.isInteger(number)) {
      errors.push(`bad floor/number ${r.floor}/${r.number}`);
      continue;
    }
    const key = aptKey(floor, number);
    const apt = site.get(key);
    if (!apt) { errors.push(`not on the site: floor ${floor} number ${number}`); continue; }
    if (seen.has(key)) { errors.push(`duplicate: ${apt.id}`); continue; }
    seen.add(key);
    const status = STATUS[String(r.status).trim()];
    if (!status) { errors.push(`unknown status "${r.status}" for ${apt.id}`); continue; }
    const raw = r.price === '' || r.price == null ? null : Number(r.price);
    if (status === 'available' && !(raw > 0)) { errors.push(`available without price: ${apt.id}`); continue; }
    updates.push({ id: apt.id, status, price: raw == null ? null : Math.round(raw), raw });
  }
  for (const apt of site.values()) if (!seen.has(aptKey(apt.floor, apt.number))) errors.push(`missing in Bitrix: ${apt.id}`);
  if (errors.length) return { doc: input, changes: [], errors };

  const changes = [];
  let statusChanges = 0;
  for (const u of updates) {
    const a = doc.apartments.find((x) => x.id === u.id);
    const before = { status: a.status, price: a.price_usd ?? null, area: a.area_m2 };
    // Prices are published for available apartments only (sold, reserved, NFS and queue are omitted).
    let price = u.status === 'available' ? u.price : null;
    // Sub-dollar differences are rounding (e.g. 210432.50), not a price change.
    if (price != null && before.price != null && Math.abs(before.price - u.raw) <= 0.5) price = before.price;
    if (before.status === u.status && before.price === price) continue;
    a.status = u.status;
    if (price == null) { delete a.price_usd; delete a.price_per_m2_usd; }
    else { a.price_usd = price; a.price_per_m2_usd = Math.round((price / a.area_m2) * 100) / 100; }
    if (before.status !== a.status) statusChanges++;
    changes.push({ id: u.id, from: before, to: { status: a.status, price, area: a.area_m2 } });
  }
  if (statusChanges > site.size * maxChange) {
    return { doc: input, changes, errors: [`${statusChanges} of ${site.size} statuses changed at once (limit ${Math.round(maxChange * 100)}%); refusing. Re-run with --max-change if this is expected.`] };
  }
  if (changes.length) {
    const d = date || today();
    doc.meta.updated = d;
    for (const b of doc.blocks) if (b.id === 'GD') b.snapshot = d;
    if (doc.meta.site_snapshot) {
      doc.meta.site_snapshot.date = d;
      if (date) delete doc.meta.site_snapshot.time;
      else doc.meta.site_snapshot.time = tbilisiTime();
    }
  }
  return { doc, changes, errors: [] };
}

// ---------- Bitrix REST (read-only) ----------
const propValue = (v) => {
  if (v == null) return '';
  if (Array.isArray(v)) return propValue(v[0]);
  if (typeof v === 'object') return v.value ?? v.VALUE ?? '';
  return v;
};

async function call(base, method, params, fetchImpl) {
  if (!/\.(list|get)$/.test(method)) throw new Error(`refusing ${method}: only list and get are allowed`);
  const url = base.replace(/\/?$/, '/') + method + '.json';
  let res;
  try {
    res = await fetchImpl(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(params || {}) });
  } catch {
    throw new Error(`${method}: request failed`);
  }
  if (!res.ok) throw new Error(`${method}: HTTP ${res.status}`);
  const json = await res.json();
  if (json.error) throw new Error(`${method}: ${json.error} ${json.error_description || ''}`.trim());
  return json;
}

async function listAll(base, method, params, fetchImpl) {
  const rows = [];
  let start = 0;
  for (let guard = 0; guard < 200; guard++) {
    const page = await call(base, method, { ...params, start }, fetchImpl);
    rows.push(...(page.result || []));
    if (page.next == null) return rows;
    start = page.next;
  }
  throw new Error(`${method}: too many pages`);
}

/** Read the Gardani catalog section and return apartment rows. Only list/get methods are called. */
export async function fetchBitrixRows(webhook, { fetchImpl = fetch } = {}) {
  if (!/^https:\/\/crm\.biograpi\.ge\/rest\//.test(webhook || '')) throw new Error('BITRIX_WEBHOOK_URL must be a https://crm.biograpi.ge/rest/... inbound webhook');
  const props = await listAll(webhook, 'crm.product.property.list', { order: { SORT: 'ASC' } }, fetchImpl);
  const byName = {};
  for (const [field, name] of Object.entries(PROPS)) {
    const p = props.find((x) => String(x.NAME).trim() === name);
    if (!p) throw new Error(`Bitrix property "${name}" not found`);
    let values = p.VALUES;
    if (p.PROPERTY_TYPE === 'L' && !values) values = (await call(webhook, 'crm.product.property.get', { id: p.ID }, fetchImpl)).result.VALUES;
    byName[field] = { key: `PROPERTY_${p.ID}`, values };
  }
  const sections = await listAll(webhook, 'crm.productsection.list', { order: { ID: 'ASC' }, select: ['ID', 'NAME'] }, fetchImpl);
  const matched = sections.filter((s) => isGardaniSection(s.NAME));
  if (matched.length !== 1) throw new Error(matched.length ? 'more than one Gardani catalog section' : 'Gardani catalog section not found');
  const sectionId = matched[0].ID;
  const select = ['ID', 'PRICE', 'SECTION_ID', ...Object.values(byName).map((p) => p.key)];
  const products = await listAll(webhook, 'crm.product.list', { order: { ID: 'ASC' }, filter: { SECTION_ID: sectionId }, select }, fetchImpl);
  const rows = [];
  for (const item of products) {
    const row = { price: item.PRICE };
    for (const [field, p] of Object.entries(byName)) {
      let v = propValue(item[p.key]);
      if (p.values && v !== '' && p.values[v]) v = p.values[v].VALUE ?? p.values[v];
      row[field] = v;
    }
    if (String(row.type).trim() !== TYPE_APARTMENT) continue;
    rows.push(row);
  }
  return rows;
}

export function changeCounts(changes) {
  return {
    changed: changes.length,
    status: changes.filter((c) => c.from.status !== c.to.status).length,
    price: changes.filter((c) => c.from.price !== c.to.price).length,
    area: changes.filter((c) => c.from.area !== c.to.area).length,
  };
}

// ---------- CLI ----------
async function main(argv) {
  const arg = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
  const dry = argv.includes('--dry-run');
  let rows;
  if (argv.includes('--from-bitrix')) {
    const hook = process.env.BITRIX_WEBHOOK_URL;
    if (!hook) { console.log('BITRIX_WEBHOOK_URL is not set; nothing to do.'); return 0; }
    rows = await fetchBitrixRows(hook);
  } else if (arg('--from-file')) {
    rows = JSON.parse(await readFile(arg('--from-file'), 'utf8'));
  } else {
    console.error('Use --from-bitrix or --from-file <rows.json>'); return 2;
  }
  const doc = JSON.parse(await readFile(DATA_FILE, 'utf8'));
  const { doc: next, changes, errors } = applyInventory(doc, rows, { date: arg('--date'), maxChange: arg('--max-change') ? Number(arg('--max-change')) : undefined });
  if (errors.length) { console.error(`Not updated (${errors.length} problems):\n- ` + errors.slice(0, 30).join('\n- ')); return 1; }
  const count = (d, s) => d.apartments.filter((a) => a.status === s).length;
  const counts = changeCounts(changes);
  console.log(`Rows: ${rows.length}. Changes: ${counts.changed} (status ${counts.status}, price ${counts.price}, area ${counts.area}). Available: ${count(doc, 'available')} → ${count(next, 'available')}.`);
  for (const c of changes) console.log(`  ${c.id}: ${c.from.status}${c.from.price != null ? ' $' + c.from.price : ''} → ${c.to.status}${c.to.price != null ? ' $' + c.to.price : ''}`);
  if (!changes.length || dry) return 0;
  await writeFile(DATA_FILE, JSON.stringify(next));
  console.log('Updated public/data/apartments.json');
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then((code) => process.exit(code), (e) => { console.error(e.message); process.exit(1); });
}
