import { DRIVE_FILES, DRIVE_KEY } from './config';
import type { DriveFile, FolderRef } from './types';

const HELP: Record<string, string> = {
  network: 'No answer from Google. Check your internet and try again.',
  notFound: 'Google cannot open this folder. Share it as “Anyone with the link”, Viewer.',
  downloadQuotaExceeded: 'Google’s download limit for this file is used up. Try again tomorrow.',
  incomplete: 'The download stopped early. Try again.',
};

export class DriveError extends Error {
  readonly retryable: boolean;
  readonly help: string;
  constructor(readonly status: number, readonly reason: string) {
    super(`Drive ${status} ${reason}`);
    this.retryable = status === 0 || status === 429 || status >= 500 || /rateLimit|automatedQueries|incomplete/i.test(reason);
    this.help = HELP[reason] ?? (this.retryable ? 'Google is busy. Wait a few minutes and try again.' : 'Google refused the request. Try again later.');
  }
}

export function parseFolderLink(link: string): FolderRef | null {
  let url: URL;
  try { url = new URL(link.trim()); } catch { return null; }
  if (url.hostname !== 'drive.google.com') return null;
  const id = url.pathname.match(/^\/drive\/(?:u\/\d+\/)?folders\/([\w-]+)/)?.[1] ?? (url.pathname === '/open' ? url.searchParams.get('id') : null);
  if (!id || !/^[\w-]+$/.test(id)) return null;
  const resourceKey = url.searchParams.get('resourcekey');
  return resourceKey ? { id, resourceKey } : { id };
}

async function toError(res: Response): Promise<DriveError> {
  const text = await res.text().catch(() => '');
  try {
    const e = JSON.parse(text).error;
    return new DriveError(res.status, e.errors?.[0]?.reason ?? e.status ?? 'unknown');
  } catch { return new DriveError(res.status, /automated queries/i.test(text) ? 'automatedQueries' : 'unknown'); }
}

async function request(ref: FolderRef, params: Record<string, string>, path = '', signal?: AbortSignal, from = 0): Promise<Response> {
  const query = new URLSearchParams({ ...params, supportsAllDrives: 'true', key: DRIVE_KEY });
  const headers: HeadersInit = { ...(ref.resourceKey && { 'X-Goog-Drive-Resource-Keys': `${ref.id}/${ref.resourceKey}` }), ...(from > 0 && { Range: `bytes=${from}-` }) };
  let res: Response;
  try { res = await fetch(`${DRIVE_FILES}${path}?${query}`, { headers, signal }); }
  catch (e) { if ((e as Error).name === 'AbortError') throw e; throw new DriveError(0, 'network'); }
  if (!res.ok) throw await toError(res);
  return res;
}

export async function listFolder(ref: FolderRef, signal?: AbortSignal): Promise<DriveFile[]> {
  const files: DriveFile[] = [];
  let pageToken = '';
  do {
    const res = await request(ref, {
      q: `'${ref.id}' in parents and trashed=false`, pageSize: '1000', includeItemsFromAllDrives: 'true',
      fields: 'nextPageToken,files(id,name,mimeType,size,resourceKey)', ...(pageToken && { pageToken }),
    }, '', signal);
    const page: { files?: DriveFile[]; nextPageToken?: string } = await res.json();
    files.push(...(page.files ?? []));
    pageToken = page.nextPageToken ?? '';
  } while (pageToken);
  return files;
}

export async function getFolderName(ref: FolderRef): Promise<string> {
  return (await (await request(ref, { fields: 'name' }, `/${ref.id}`)).json()).name;
}

/** For an audio tag. It cannot send a resource key, so parts that need one go through fetchMedia. */
export const mediaUrl = (fileId: string) => `${DRIVE_FILES}/${fileId}?${new URLSearchParams({ alt: 'media', supportsAllDrives: 'true', key: DRIVE_KEY })}`;

/** `from` skips bytes already received. The answer has status 206 when Google did skip them. */
export const fetchMedia = (ref: FolderRef, signal?: AbortSignal, from = 0) => request(ref, { alt: 'media' }, `/${ref.id}`, signal, from);

export const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
export async function withRetry<T>(job: () => Promise<T>, wait: (ms: number) => Promise<void> = sleep): Promise<T> {
  for (let tries = 1; ; tries++) {
    try { return await job(); }
    catch (e) {
      if (!(e instanceof DriveError) || !e.retryable || tries === 4) throw e;
      await wait(2 ** tries * 1000 + Math.random() * 999);
    }
  }
}
