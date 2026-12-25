import { useMemo, useState } from 'react';
import { drawnCover } from '../covers';
import { downloadProgress, filterBooks, type Filter } from '../library';
import { actions, canPlay, livePlace, placeOf, usePlayer, useStore, type State } from '../store';
import type { Book } from '../types';
import { DownloadMark } from './Download';
import { time } from './format';
import { Art, colours, Cover, Icon, openPlayer, Strip, Tip } from './parts';
import { go } from './route';

const ALL: Filter = { query: '', status: 'all', genre: '', sourceId: '' };
const STATUS: [Filter['status'], string][] = [['all', 'All'], ['progress', 'In progress'], ['favourites', 'Favourites'], ['downloaded', 'Downloaded'], ['finished', 'Finished']];
let remembered = ALL;

export function status(s: State, book: Book): string {
  const p = s.progress.get(book.id), n = book.parts.length;
  return p?.done ? 'Finished' : p ? `Part ${placeOf(s, book).index + 1} of ${n}` : `${n} ${n === 1 ? 'part' : 'parts'}`;
}

function Continue({ book }: { book: Book }) {
  const s = useStore(), now = usePlayer(), place = livePlace(s, now, book), { live } = place;
  const length = s.durations.get(book.parts[place.index]!.id), playing = live && now.playing;
  return <div className="now" style={colours(book.title)}>
    <Art drawn={drawnCover(book.title)} />
    <button type="button" className="open" aria-label={`Open player for ${book.title}`} onClick={() => { if (!live) actions.start(book.id); openPlayer(); }} />
    <h2>{book.title}</h2>
    <div className="bar">
      <button type="button" className="round" aria-label={playing ? 'Pause' : 'Resume'} disabled={!playing && !canPlay(s, book, place.index)} onClick={() => playing ? actions.togglePlay() : actions.start(book.id)}><Icon name={playing ? 'pause' : 'play'} /></button>
      <div><span className="num">Part {place.index + 1} of {book.parts.length}{length ? `, ${time(length - place.seconds)} left` : ''}</span><Strip book={book} /></div>
    </div>
  </div>;
}

function Card({ book }: { book: Book }) {
  const s = useStore(), saved = book.parts.filter(p => s.saved.has(p.id)).length, all = saved === book.parts.length, favourite = s.favourites.has(book.id), p = s.progress.get(book.id), text = status(s, book), getting = downloadProgress([book], s.downloads, s.saved);
  return <button type="button" className={`card${!s.online && !saved ? ' off' : ''}`} aria-label={[book.title, book.genre, text, favourite && 'favourite', getting ? 'downloading' : all && 'downloaded'].filter(Boolean).join(', ')} onClick={() => go(`book-${book.id}`)}>
    <Cover book={book} />
    {s.covers.has(book.id) && <b className="name">{book.title}</b>}
    {p && !p.done && <Strip book={book} />}
    <span className="line"><span>{text}</span><span>{favourite && <Icon name="heart" small filled />}{getting ? <DownloadMark small state={getting.state} percent={getting.percent} /> : all && <DownloadMark small state="saved" />}</span></span>
  </button>;
}

export function Library() {
  const s = useStore(), [filter, setFilter] = useState(remembered);
  const change = (f: Partial<Filter>) => setFilter(remembered = { ...filter, ...f });
  const genres = useMemo(() => [...new Set(s.books.map(b => b.genre).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [s.books]);
  // A genre or folder that is gone must not hide the whole library.
  const active = { ...filter, genre: genres.includes(filter.genre) ? filter.genre : '', sourceId: s.sources.some(x => x.id === filter.sourceId) ? filter.sourceId : '' };
  const books = filterBooks(s.books, active, { progress: s.progress, favourites: s.favourites, savedIds: s.saved });
  const [problem] = s.problems.values();
  const current = s.books.find(b => b.id === s.currentBookId), listening = current && s.progress.get(current.id)?.done === false ? current : undefined;
  return <>
    <div className="top"><h1>Library</h1></div>
    {!s.online && <Tip>No internet. Downloaded parts still play. Faded books need a connection.</Tip>}
    {listening && <Continue book={listening} />}
    <div className="search"><Icon name="find" /><input type="search" placeholder="Search books" aria-label="Search books" value={filter.query} onChange={e => change({ query: e.target.value })} /></div>
    <div className="chips">
      {STATUS.map(([k, label]) => <button type="button" className="chip" key={k} aria-pressed={active.status === k} onClick={() => change({ status: k })}>{label}</button>)}
      {genres.length > 0 && <select className={`chip${active.genre ? ' on' : ''}`} aria-label="Genre" value={active.genre} onChange={e => change({ genre: e.target.value })}><option value="">Any genre</option>{genres.map(g => <option key={g}>{g}</option>)}</select>}
      {s.sources.length > 1 && <select className={`chip${active.sourceId ? ' on' : ''}`} aria-label="Folder" value={active.sourceId} onChange={e => change({ sourceId: e.target.value })}><option value="">Any folder</option>{s.sources.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select>}
    </div>
    {books.length ? <div className="grid">{books.map(b => <Card key={b.id} book={b} />)}</div>
      : s.books.length ? <div className="empty"><h2>No books match</h2><p>Try another word or remove a filter.</p><button type="button" className="btn" onClick={() => change(ALL)}>Clear search and filters</button></div>
        : s.checking.size ? <div className="empty" role="status"><h2>Reading your folders…</h2></div>
        : problem ? <div className="empty" role="alert"><h2>Your folders could not be read</h2><p>{problem}</p><button type="button" className="btn" onClick={() => go('folders')}>Go to Folders</button></div>
        : <div className="empty"><h2>No books yet</h2><p>Your folders have no audio right now. Add files in Drive, then check the folder again.</p><button type="button" className="btn" onClick={() => go('folders')}>Go to Folders</button></div>}
  </>;
}
