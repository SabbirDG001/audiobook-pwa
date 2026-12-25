import { useState } from 'react';
import { findCover } from '../covers';
import { actions, canPlay, livePlace, usePlayer, useStore } from '../store';
import type { Book } from '../types';
import { partName, size, time } from './format';
import { ConfirmRemove, Cover, Favourite, Icon, IconButton, openPlayer, Strip, Tip } from './parts';
import { back } from './route';

function FindCover({ book }: { book: Book }) {
  const s = useStore(), [found, setFound] = useState<string[]>([]), [message, setMessage] = useState('');
  // A cover.jpg in the folder is the owner's choice and stays.
  if (book.coverId) return null;
  async function look() {
    setMessage('Looking…');
    try { const list = await findCover(book.title); setFound(list); setMessage(list.length ? 'Tap a picture to use it.' : 'Open Library has no cover for this title.'); }
    catch { setMessage('Open Library did not answer. Try again later.'); }
  }
  const use = (url: string) => actions.saveCover(book.id, url.replace('-M.jpg', '-L.jpg')).then(() => { setFound([]); setMessage(''); }, () => setMessage('That picture could not be saved. Try another one.'));
  return <section><h2>Cover</h2>
    <p className="prose">Find a cover sends this book’s title to Open Library.</p>
    <div className="acts"><button type="button" className="btn" disabled={!s.online} onClick={() => void look()}>Find a cover</button>
      {s.covers.has(book.id) && <button type="button" className="btn" onClick={() => void actions.removeCover(book.id)}>Use the drawn cover</button>}</div>
    <p role="status" className="mut">{message}</p>
    {found.length > 0 && <div className="found">{found.map((url, i) => <button type="button" key={url} aria-label={`Use cover ${i + 1}`} onClick={() => void use(url)}><img src={url} alt="" /></button>)}</div>}
  </section>;
}

export function BookPage({ book }: { book: Book }) {
  const s = useStore(), now = usePlayer(), [asking, setAsking] = useState(false), p = s.progress.get(book.id), started = !!p && !p.done;
  const place = livePlace(s, now, book), { live } = place, total = book.parts.reduce((n, x) => n + x.size, 0);
  const saved = book.parts.filter(x => s.saved.has(x.id)).length, all = saved === book.parts.length, job = s.jobs.find(j => j.bookId === book.id);
  const from = s.sources.filter(x => book.sourceIds.includes(x.id)).map(x => x.name).join(', ');
  const play = (index?: number) => { actions.start(book.id, index); openPlayer(); };
  return <>
    <div className="top"><IconButton name="back" label="Back" onClick={back} /><Favourite book={book} /></div>
    <div className="book"><Cover book={book} /><div>
      <h1>{book.title}</h1>
      <p className="mut about">{[book.genre, `${book.parts.length} ${book.parts.length === 1 ? 'part' : 'parts'}`, size(total), from && `from ${from}`].filter(Boolean).join(', ')}</p>
      {started && <Strip book={book} />}
      <div className="acts">
        <button type="button" className="btn main" disabled={!canPlay(s, book, place.index)} onClick={() => play()}><Icon name="play" />{started ? `Resume ${partName(book.parts[place.index]!.name)}` : p?.done ? 'Listen again' : 'Start listening'}</button>
        {job?.state === 'failed' ? <button type="button" className="btn" onClick={() => actions.retryDownload(book.id)}><Icon name="get" />Try download again</button>
          : job ? <button type="button" className="btn" onClick={() => actions.stopDownload(book.id)}>Stop download, {saved} of {book.parts.length}</button>
            : all ? <button type="button" className="btn" aria-expanded={asking} onClick={() => setAsking(!asking)}><Icon name="bin" />Remove download</button>
              : <button type="button" className="btn" disabled={!s.online} onClick={() => actions.download(book.id)}><Icon name="get" />Download {saved ? 'the rest' : 'book'}</button>}
      </div>
      {asking && all && <ConfirmRemove book={book} onDone={() => setAsking(false)} />}
      {job?.message && <p className="err" role="alert">{job.message}</p>}
      {job && job.state !== 'failed' && <Tip>{job.state === 'paused' ? 'Paused. The download continues when the internet is back.' : 'Keep the app open until the download finishes.'}</Tip>}
      {!s.online && !all && <Tip>No internet. You can play the parts marked as downloaded.</Tip>}
      <h2>Parts</h2>
      <ul className="rows">{book.parts.map((x, i) => {
        const current = started && i === place.index, played = !!p && (p.done || i < place.index), length = s.durations.get(x.id), here = s.saved.has(x.id), name = partName(x.name);
        return <li key={x.id}>
          <button type="button" className={`part${current ? ' cur' : ''}`} disabled={!canPlay(s, book, i)} aria-current={current || undefined} onClick={() => play(i)}>
            {played ? <Icon name="tick" small /> : current ? <Icon name={live && now.playing ? 'pause' : 'play'} small /> : <span />}
            <b>{name}</b><small className="num">{current && length ? `${time(length - place.seconds)} left` : played ? 'Played' : size(x.size)}</small>
          </button>
          {here ? <span className="ico mut" role="img" aria-label="Downloaded"><Icon name="saved" /></span>
            : <IconButton name="get" label={`Download ${name}`} disabled={!s.online || !!job} onClick={() => actions.download(book.id, [x.id])} />}
        </li>;
      })}</ul>
      <FindCover book={book} />
    </div></div>
  </>;
}
