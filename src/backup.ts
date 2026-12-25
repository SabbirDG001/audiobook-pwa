import { APP_NAME } from './config';
import type { Progress, Source } from './types';

export type BackupData = { sources: Source[]; progress: Progress[]; favourites: string[] };
const APP = 'audiobook-pwa', VERSION = 1;

export const makeBackup = (data: BackupData) => JSON.stringify({ app: APP, version: VERSION, ...data });

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null;
const isText = (x: unknown): x is string => typeof x === 'string' && x.length > 0;
// Ids go into Drive addresses, so only real ones may pass.
const isDriveId = (x: unknown) => typeof x === 'string' && /^[\w-]+$/.test(x);
const isAmount = (x: unknown) => typeof x === 'number' && Number.isFinite(x) && x >= 0;
const isSource = (x: unknown): x is Source => isObject(x) && isText(x.id) && isText(x.name) && isObject(x.ref) && isDriveId(x.ref.id) && (x.ref.resourceKey === undefined || isDriveId(x.ref.resourceKey)) && isAmount(x.checkedAt);
const isProgress = (x: unknown): x is Progress => isObject(x) && isText(x.bookId) && isText(x.partId) && Number.isInteger(x.partIndex) && isAmount(x.partIndex) && isAmount(x.seconds) && typeof x.done === 'boolean' && isAmount(x.updatedAt);
const listOf = <T>(x: unknown, check: (v: unknown) => v is T): x is T[] => Array.isArray(x) && x.every(check);

export function readBackup(text: string): BackupData {
  let x: unknown; try { x = JSON.parse(text); } catch { /* handled below */ }
  if (!isObject(x) || x.app !== APP || x.version !== VERSION || !listOf(x.sources, isSource) || !listOf(x.progress, isProgress) || !listOf(x.favourites, isText)) throw new Error(`This file is not an ${APP_NAME} backup.`);
  return { sources: x.sources, progress: x.progress, favourites: x.favourites };
}

/** Adds a backup to what is on the phone. The newer place wins, and nothing is removed. */
export function mergeBackup(mine: BackupData, file: BackupData): BackupData {
  const progress = new Map(mine.progress.map(p => [p.bookId, p]));
  for (const p of file.progress) if (p.updatedAt > (progress.get(p.bookId)?.updatedAt ?? -1)) progress.set(p.bookId, p);
  const known = new Set(mine.sources.map(s => s.ref.id)), added = file.sources.filter(s => !known.has(s.ref.id) && known.add(s.ref.id));
  return { sources: [...mine.sources, ...added], progress: [...progress.values()], favourites: [...new Set([...mine.favourites, ...file.favourites])] };
}
