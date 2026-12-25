import { beforeEach, describe, expect, test, vi } from 'vitest';
import { DriveError, fetchMedia, getFolderName, listFolder, mediaUrl, parseFolderLink, withRetry } from './drive';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const driveError = (status: number, reason: string) => json({ error: { errors: [{ reason }] } }, status);
let fetcher: ReturnType<typeof vi.fn<typeof fetch>>;
beforeEach(() => { fetcher = vi.fn<typeof fetch>(); vi.stubGlobal('fetch', fetcher); });
const failure = async (p: Promise<unknown>) => p.then(() => { throw new Error('did not fail'); }, e => e as DriveError);

describe('parseFolderLink', () => {
  test.each([
    ['https://drive.google.com/drive/folders/abc-DEF_1', { id: 'abc-DEF_1' }],
    ['  https://drive.google.com/drive/u/1/folders/abc?usp=sharing ', { id: 'abc' }],
    ['https://drive.google.com/open?id=abc', { id: 'abc' }],
    ['https://drive.google.com/drive/folders/abc?resourcekey=0-xyz&usp=sharing', { id: 'abc', resourceKey: '0-xyz' }],
  ])('reads %s', (link, ref) => expect(parseFolderLink(link)).toEqual(ref));

  test.each(['hello', '', 'https://drive.google.com/file/d/abc/view', 'https://evil.example/drive/folders/abc'])('refuses "%s"', link => expect(parseFolderLink(link)).toBeNull());
});

describe('listFolder', () => {
  test('collects every page', async () => {
    fetcher.mockResolvedValueOnce(json({ files: [{ id: '1', name: 'a', mimeType: 'x' }], nextPageToken: 'more' })).mockResolvedValueOnce(json({ files: [{ id: '2', name: 'b', mimeType: 'x' }] }));
    expect((await listFolder({ id: 'F' })).map(f => f.id)).toEqual(['1', '2']);
    const [first, second] = fetcher.mock.calls.map(c => new URL(String(c[0])).searchParams);
    expect(first!.get('pageSize')).toBe('1000');
    expect(first!.get('q')).toBe("'F' in parents and trashed=false");
    expect(second!.get('pageToken')).toBe('more');
  });

  test('sends a resource key only when there is one', async () => {
    fetcher.mockImplementation(async () => json({ files: [] }));
    await listFolder({ id: 'F' }); await listFolder({ id: 'F', resourceKey: 'K' });
    const sent = fetcher.mock.calls.map(c => new Headers(c[1]?.headers).get('X-Goog-Drive-Resource-Keys'));
    expect(sent).toEqual([null, 'F/K']);
  });
});

test('getFolderName returns the name', async () => {
  fetcher.mockResolvedValue(json({ name: 'My book' }));
  expect(await getFolderName({ id: 'F' })).toBe('My book');
});

test('mediaUrl asks for the file itself', () => {
  const u = new URL(mediaUrl('P'));
  expect(u.pathname).toBe('/drive/v3/files/P'); expect(u.searchParams.get('alt')).toBe('media');
});

describe('errors', () => {
  test.each([
    ['quota', () => driveError(403, 'downloadQuotaExceeded'), 'downloadQuotaExceeded', false],
    ['not shared', () => driveError(404, 'notFound'), 'notFound', false],
    ['rate limit', () => driveError(403, 'userRateLimitExceeded'), 'userRateLimitExceeded', true],
    ['too many', () => driveError(429, 'rateLimitExceeded'), 'rateLimitExceeded', true],
    ['server', () => driveError(500, 'backendError'), 'backendError', true],
    ['robot page', () => new Response('<p>sending automated queries</p>', { status: 403 }), 'automatedQueries', true],
  ])('%s', async (_n, res, reason, retryable) => {
    fetcher.mockResolvedValue(res());
    expect(await failure(fetchMedia({ id: 'P' }))).toMatchObject({ reason, retryable });
  });

  test('no answer is retryable and says what to do', async () => {
    fetcher.mockRejectedValue(new TypeError('Failed to fetch'));
    expect(await failure(fetchMedia({ id: 'P' }))).toMatchObject({ status: 0, retryable: true, help: 'No answer from Google. Check your internet and try again.' });
  });

  test('a private folder says how to share it', async () => {
    fetcher.mockResolvedValue(driveError(404, 'notFound'));
    expect((await failure(getFolderName({ id: 'F' }))).help).toBe('Google cannot open this folder. Share it as “Anyone with the link”, Viewer.');
  });

  test('stopping on purpose is not a Drive error', async () => {
    fetcher.mockRejectedValue(new DOMException('stopped', 'AbortError'));
    expect(await failure(fetchMedia({ id: 'P' }))).toMatchObject({ name: 'AbortError' });
  });
});

describe('withRetry', () => {
  test('tries a retryable job four times with growing waits', async () => {
    const waits: number[] = []; const job = vi.fn(async () => { throw new DriveError(500, 'backendError'); });
    await failure(withRetry(job, async ms => { waits.push(ms); }));
    expect(job).toHaveBeenCalledTimes(4);
    expect(waits.map(w => Math.floor(w / 1000))).toEqual([2, 4, 8]);
  });
  test('tries any other job once', async () => {
    const job = vi.fn(async () => { throw new DriveError(404, 'notFound'); });
    await failure(withRetry(job, async () => {}));
    expect(job).toHaveBeenCalledTimes(1);
  });
});
