import { useRef } from 'react';
import type { Download, Match } from '../audioStore';
import type { DownloadProgress } from '../library';
import { actions } from '../store';
import type { Book } from '../types';
import { rate, size, wait } from './format';
import { Icon } from './parts';

export type MarkState = Download['state'] | 'none' | 'saved';
/** The download icon. A ring turns while the part waits its turn, then fills as it arrives, then becomes a tick. */
export function DownloadMark({ state, percent = 0, small }: { state: MarkState; percent?: number; small?: boolean }) {
  // The tick is drawn only for a part that finished while you were looking.
  const first = useRef(state);
  if (state === 'none' || state === 'saved') return <span className={`mark ${state}${state === 'saved' && first.current !== 'saved' ? ' new' : ''}${small ? ' s' : ''}`}><Icon name={state === 'none' ? 'get' : 'saved'} small={small} /></span>;
  return <svg className={`mark ${state}${small ? ' s' : ''}`} viewBox="0 0 32 32" aria-hidden="true">
    <circle className="track" cx="16" cy="16" r="13.500" />
    <circle className="ring" cx="16" cy="16" r="13.500" pathLength="100" strokeDasharray={state === 'waiting' ? '22 78' : `${percent} 100`} />
    {state === 'held' || state === 'offline' ? <path d="M13 11.500v9M19 11.500v9" /> : state === 'failed' ? <path d="M16 10v7.500M16 21.500v.1" /> : state === 'waiting' ? <path className="dots" d="M10.500 16v.1M16 16v.1M21.500 16v.1" /> : <path className="arrow" d="M16 10v11M11.500 17l4.500 4.500 4.500-4.500" />}
  </svg>;
}

export function describe({ state, percent, speed, secondsLeft }: DownloadProgress): string {
  if (state === 'saving') return [`${percent}%`, speed ? rate(speed) : 'starting', secondsLeft !== undefined && wait(secondsLeft)].filter(Boolean).join(', ');
  return `${{ waiting: 'Waiting in line', held: 'Paused', offline: 'Waiting for internet', failed: 'Stopped' }[state]}, ${percent}%`;
}
export const DownloadBar = ({ progress, label }: { progress: DownloadProgress; label: string }) => <span className={`dl ${progress.state}`}>
  <span className="meter" role="progressbar" aria-label={label} aria-valuenow={progress.percent} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${progress.percent}%` }} /></span>
  <span className="num mut">{describe(progress)}</span>
  {progress.message && <span className="err">{progress.message}</span>}
</span>;

/** Pause, resume and cancel for whatever `match` picks: one part, a book, or everything. */
export function DownloadButtons({ list, match, suffix = '' }: { list: Download[]; match: Match; suffix?: string }) {
  const mine = list.filter(match), active = mine.some(d => d.state === 'saving' || d.state === 'waiting' || d.state === 'offline'), failed = mine.some(d => d.state === 'failed'), held = mine.some(d => d.state === 'held');
  return <>
    {active && <button type="button" className="btn" onClick={() => actions.pauseDownloads(match)}><Icon name="pause" />Pause{suffix}</button>}
    {(held || failed) && <button type="button" className="btn" onClick={() => actions.resumeDownloads(match)}><Icon name="play" />{held ? 'Resume' : 'Try again'}{suffix}</button>}
    {mine.length > 0 && <button type="button" className="btn" onClick={() => actions.cancelDownloads(match)}><Icon name="close" />Cancel{suffix}</button>}
  </>;
}

/** Asks before saved audio goes, because it can be more than a gigabyte. */
export function ConfirmDelete({ books, partIds, bytes, onDone, onKeep = onDone }: { books: Book[]; partIds?: string[]; bytes: number; onDone: () => void; onKeep?: () => void }) {
  const lost = books.some(b => !b.sourceIds.length || b.parts.some(p => p.gone && (!partIds || partIds.includes(p.id))));
  return <div className="wide" role="group" aria-label="Delete from this phone">
    <p>Delete {size(bytes)} from this phone? {lost ? 'Some of it is no longer in your folders, so you cannot download it again.' : 'Your Drive files stay, so you can download it again.'}</p>
    <div className="acts"><button type="button" className="btn danger" onClick={() => { onDone(); void actions.deleteDownloads(books.map(b => b.id), partIds); }}>Delete now</button><button type="button" className="btn" onClick={onKeep}>Keep</button></div>
  </div>;
}
