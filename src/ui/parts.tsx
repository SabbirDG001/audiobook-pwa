import type { CSSProperties } from 'react';
import { drawnCover, type Drawn } from '../covers';
import { partFill } from '../library';
import { actions, canPlay, livePlace, player, usePlayer, useStore } from '../store';
import type { Book } from '../types';
import { partName } from './format';
import { go } from './route';

const PATHS = {
  back: <path d="M15 5l-7 7 7 7" />, down: <path d="M5 9l7 7 7-7" />, play: <path className="f" d="M7 4.500v15l12-7.500z" />, pause: <path d="M8 5v14M16 5v14" strokeWidth="4" />,
  heart: <path d="M12 20S4 15 4 9.200A4.200 4.200 0 0 1 12 7a4.200 4.200 0 0 1 8 2.200C20 15 12 20 12 20z" />, get: <path d="M12 4v11M7 11l5 5 5-5M5 20h14" />, tick: <path d="M5 12.500l4.500 4.500L19 7.500" />,
  saved: <><circle className="f" cx="12" cy="12" r="9.500" /><path className="cut" d="M12 7v9M8.500 12.500L12 16l3.500-3.500" /></>, library: <path d="M4 4h5v16H4zM11 4h4v16h-4zM17.500 5l3 14.500" />, folder: <path d="M3 6h6l2 3h10v10H3z" />,
  find: <><circle cx="11" cy="11" r="6.500" /><path d="M16 16l4.500 4.500" /></>, previous: <><path className="f" d="M18 5v14L8 12z" /><path d="M6 5v14" /></>, next: <><path className="f" d="M6 5v14l10-7z" /><path d="M18 5v14" /></>,
  rewind: <path d="M5.500 7.500A8.500 8.500 0 1 1 3.500 13M5 3v5h5" />, forward: <path d="M18.500 7.500A8.500 8.500 0 1 0 20.500 13M19 3v5h-5" />, bin: <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" />,
  info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 7.500v.1" /></>, check: <path d="M20 11a8 8 0 0 0-14.500-3.500L4 9M4 4v5h5M4 13a8 8 0 0 0 14.500 3.500L20 15M20 20v-5h-5" />,
};
export type IconName = keyof typeof PATHS;
export const Icon = ({ name, small, filled }: { name: IconName; small?: boolean; filled?: boolean }) =>
  <svg className={`i${small ? ' s' : ''}${filled ? ' f' : ''}`} viewBox="0 0 24 24" aria-hidden="true">{PATHS[name]}</svg>;

/** Bold shapes in a 100 by 100 box, resting on its lower half so the title has room. */
export function Art({ drawn: { colours: [, , a, b], motif } }: { drawn: Drawn }) {
  const shapes = {
    sun: <>{[46, 32, 16].map((r, i) => <circle key={r} cx="62" cy="100" r={r} fill={i % 2 ? a : b} />)}</>,
    waves: <>{[56, 70, 84].map((y, i) => <path key={y} fill={i % 2 ? b : a} d={`M0 ${y}q12.500-11 25 0t25 0 25 0 25 0V100H0z`} />)}</>,
    steps: <>{[0, 1, 2, 3, 4].map(i => <path key={i} fill={i % 2 ? b : a} d={`M${i * 20} ${90 - i * 9}h20V100h-20z`} />)}</>,
    moon: <><circle cx="70" cy="74" r="22" fill={a} /><path fill={b} d="M0 100V84l18-10 16 12 20-14 22 16 24-10v22z" /></>,
    arches: <>{[0, 1, 2].map(i => <g key={i}><path fill={i % 2 ? b : a} d={`M${i * 33.4} 100V74a16.700 16.700 0 0 1 33.400 0v26z`} /><path fill={i % 2 ? a : b} d={`M${i * 33.4 + 9} 100V77a7.700 7.700 0 0 1 15.400 0v23z`} /></g>)}</>,
    peaks: <><path fill={b} d="M-5 100l35-46 35 46z" /><path fill={a} d="M35 100l34-36 36 36z" /></>,
    rays: <>{[0, 1, 2, 3, 4, 5].map(i => <path key={i} fill={i % 2 ? b : a} d={`M0 100L100 ${52 + i * 8}V${60 + i * 8}z`} />)}</>,
  };
  return <svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMax slice" aria-hidden="true">{shapes[motif]}</svg>;
}
export const colours = (title: string) => { const [ground, text, , band] = drawnCover(title).colours; return { '--b': ground, '--f': text, '--band': band } as CSSProperties; };

export function Cover({ book }: { book: Book }) {
  const url = useStore().covers.get(book.id), n = [...book.title].length;
  if (url) return <div className="cover"><img src={url} alt="" /></div>;
  return <div className="cover" style={{ ...colours(book.title), '--z': `${n < 13 ? 18 : n < 25 ? 14.5 : n < 45 ? 12 : 9.5}cqw` } as CSSProperties}><Art drawn={drawnCover(book.title)} /><b aria-hidden="true">{book.title}</b></div>;
}

/** One segment per part, filled as you listen. */
export function Strip({ book }: { book: Book }) {
  const store = useStore(), { progress, durations } = store, now = usePlayer(), saved = progress.get(book.id);
  const place = livePlace(store, now, book), here = place.live && saved && !saved.done ? { ...saved, partIndex: place.index, seconds: place.seconds } : saved;
  const parts = partFill(book, here, durations), n = parts.length;
  if (n > 60) {
    const all = parts.reduce((s, p) => s + p.weight, 0), done = parts.reduce((s, p) => s + p.weight * p.percent, 0) / all;
    return <div className="strip" aria-hidden="true"><i style={{ flexGrow: 1 }}><u style={{ width: `${done}%` }} /></i></div>;
  }
  return <div className="strip" style={{ gap: n > 16 ? 1 : 2 }} aria-hidden="true">{parts.map((p, i) => <i key={i} style={{ flexGrow: p.weight }}><u style={{ width: `${p.percent}%` }} /></i>)}</div>;
}

export const Tip = ({ children }: { children: React.ReactNode }) => <p className="tip"><Icon name="info" /><span>{children}</span></p>;
export const IconButton = ({ name, label, filled, ...rest }: { name: IconName; label: string; filled?: boolean } & React.ComponentProps<'button'>) =>
  <button type="button" className="ico" aria-label={label} title={label} {...rest}><Icon name={name} filled={filled} /></button>;
export const Favourite = ({ book }: { book: Book }) => {
  const on = useStore().favourites.has(book.id);
  return <IconButton name="heart" filled={on} label={on ? 'Remove from favourites' : 'Add to favourites'} onClick={() => actions.toggleFavourite(book.id)} />;
};
/** Asks before a download goes, because it can be more than a gigabyte. */
export const ConfirmRemove = ({ book, onDone }: { book: Book; onDone: () => void }) => <div className="wide" role="group" aria-label={`Remove download of ${book.title}`}>
  <p>{book.sourceIds.length ? 'Remove the saved audio? You can download it again.' : 'Remove the saved audio? Its folder is gone from the app, so you cannot download it again.'}</p>
  <div className="acts"><button type="button" className="btn" onClick={() => { onDone(); void actions.removeDownload(book.id); }}>Remove now</button><button type="button" className="btn" onClick={onDone}>Keep</button></div>
</div>;
export const openPlayer = () => go('player');

export function MiniPlayer() {
  const store = useStore(), { book, index, playing, error } = usePlayer();
  if (!book) return null;
  return <div className="mini" style={colours(book.title)}>
    <button type="button" className="open" aria-label="Open player" onClick={openPlayer}><b>{error ?? `${book.title}, ${partName(book.parts[index]!.name)}`}</b><Strip book={book} /></button>
    <IconButton name={playing ? 'pause' : 'play'} label={playing ? 'Pause' : 'Play'} disabled={!playing && !canPlay(store, book, index)} onClick={() => playing ? player.pause() : actions.togglePlay()} />
  </div>;
}
