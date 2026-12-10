#!/usr/bin/env node
/**
 * Decide whether a scheduled refresh should call Bitrix.
 * Backup crons no-op when a successful refresh already started in this
 * 10:00 or 22:00 Asia/Tbilisi window. A manual run does not call this.
 */
import { readFileSync, appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const MORNING_START = 5 * 60; // 05:00 UTC = 09:00 Asia/Tbilisi
const EVENING_START = 17 * 60; // 17:00 UTC = 21:00 Asia/Tbilisi

/** @param {Date|string|number} now */
export function slotWindow(now) {
  const t = new Date(now);
  if (Number.isNaN(t.getTime())) throw new Error('bad time');
  const minutes = t.getUTCHours() * 60 + t.getUTCMinutes();
  if (minutes >= MORNING_START && minutes < EVENING_START) {
    return {
      name: 'morning',
      label: '10:00 Asia/Tbilisi',
      start: Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate(), 5, 0, 0),
    };
  }
  const start = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate(), 17, 0, 0));
  if (minutes < MORNING_START) start.setUTCDate(start.getUTCDate() - 1);
  return { name: 'evening', label: '22:00 Asia/Tbilisi', start: start.getTime() };
}

/** Successful runs in this window, excluding the run that is deciding. */
export function priorSuccess(runs, { start, currentId }) {
  const id = String(currentId ?? '');
  return (runs || []).filter((run) => {
    if (run.conclusion !== 'success') return false;
    if (id && String(run.databaseId) === id) return false;
    const created = new Date(run.createdAt).getTime();
    return Number.isFinite(created) && created >= start;
  });
}

export function decide(runs, now, currentId) {
  const window = slotWindow(now);
  const prior = priorSuccess(runs, { start: window.start, currentId });
  const skip = prior.length > 0;
  const when = new Date(window.start).toISOString().replace('.000Z', 'Z');
  const note = skip
    ? `Skipped. A successful refresh already ran for the ${window.label} slot (${prior[0].htmlUrl || prior[0].databaseId}).`
    : `Running the ${window.label} refresh. No successful run since ${when}.`;
  return { skip, note, window, prior };
}

function arg(name) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const now = arg('--now') || new Date().toISOString();
  const current = arg('--current') || process.env.GITHUB_RUN_ID || '';
  const runs = JSON.parse(readFileSync(0, 'utf8') || '[]');
  const { skip, note } = decide(runs, now, current);
  console.log(note);
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `skip=${skip}\nnote=${note}\n`);
  }
}
