import { useState } from 'react';
import type { Download } from '../audioStore';
import { findCover } from '../covers';
import { downloadProgress } from '../library';
import { actions, canPlay, livePlace, usePlayer, useStore } from '../store';
import type { Book } from '../types';
import { bytesOf, partName, size, time } from './format';
import { ConfirmDelete, describe, DownloadBar, DownloadButtons, DownloadMark, type MarkState } from './Download';
import { Cover, Favourite, Icon, IconButton, openPlayer, Strip, Tip } from './parts';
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
  const s = useStore(), now = usePlayer(), [asking, setAsking] = useState(''), p = s.progress.get(book.id), started = !!p && !p.done;
  const place = livePlace(s, now, book), { live } = place, total = book.parts.reduce((n, x) => n + x.size, 0);
  const saved = book.parts.filter(x => s.saved.has(x.id)).length, all = saved === book.parts.length, queued = downloadProgress([book], s.downloads, s.saved);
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
        {!queued && !all && <button type="button" className="btn" disabled={!s.online} onClick={() => actions.download(book.id)}><Icon name="get" />Download {saved ? 'the rest' : 'book'}</button>}
        {!queued && saved > 0 && <button type="button" className="btn" aria-expanded={asking === 'book'} onClick={() => setAsking(asking === 'book' ? '' : 'book')}><Icon name="bin" />Delete download</button>}
      </div>
      {queued && <div className="panel"><DownloadBar progress={queued} label={`Download of ${book.title}`} /><div className="acts"><DownloadButtons list={s.downloads} match={d => d.bookId === book.id} /></div></div>}
      {asking === 'book' && saved > 0 && <ConfirmDelete books={[book]} bytes={bytesOf(book.parts.filter(x => s.saved.has(x.id)))} onDone={() => setAsking('')} />}
      {queued && (queued.state === 'saving' || queued.state === 'waiting') && <Tip>Keep the app open until the download finishes.</Tip>}
      {!s.online && !all && <Tip>No internet. You can play the parts marked as downloaded.</Tip>}
      <h2>Parts</h2>
      <ul className="rows">{book.parts.map((x, i) => {
        const current = started && i === place.index, played = !!p && (p.done || i < place.index), length = s.durations.get(x.id), here = s.saved.has(x.id), name = partName(x.name), d = here ? undefined : s.downloads.find(q => q.partId === x.id), one = (q: Download) => q.partId === x.id;
        const percent = d ? Math.floor(d.bytes / (d.size || 1) * 100) : 0, state: MarkState = here ? 'saved' : d?.state ?? 'none';
        const [label, tap] = here ? [`Delete ${name} from this phone`, () => setAsking(asking === x.id ? '' : x.id)] as const
          : !d ? [`Download ${name}`, () => actions.download(book.id, [x.id])] as const
            : d.state === 'held' || d.state === 'failed' ? [`${d.state === 'held' ? 'Resume' : 'Try again'} download of ${name}`, () => actions.resumeDownloads(one)] as const
              : [`Pause download of ${name}`, () => actions.pauseDownloads(one)] as const;
        return <li key={x.id}>
          <button type="button" className={`part${current ? ' cur' : ''}`} disabled={!canPlay(s, book, i)} aria-current={current || undefined} onClick={() => play(i)}>
            {current && !p?.done ? <Icon name={live && now.playing ? 'pause' : 'play'} small /> : <span />}
            <b>{name}</b><small className="num">{current && length ? `${time(length - place.seconds)} left` : played ? 'Played' : size(x.size)}{d && `, ${describe({ state: d.state, percent, speed: d.speed }).replace(/^[A-Z]/, c => c.toLowerCase())}`}</small>
          </button>
          <button type="button" className="ico" aria-label={label} title={label} aria-expanded={here ? asking === x.id : undefined} disabled={!here && !d && !s.online} onClick={tap}><DownloadMark state={state} percent={percent} /></button>
          {d && <IconButton name="close" label={`Cancel download of ${name}`} onClick={() => actions.cancelDownloads(one)} />}
          {here && asking === x.id && <ConfirmDelete books={[book]} partIds={[x.id]} bytes={x.size} onDone={() => setAsking('')} />}
        </li>;
      })}</ul>
      <FindCover book={book} />
    </div></div>
  </>;
}
