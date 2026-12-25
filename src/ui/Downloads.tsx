import { useEffect, useState } from 'react';
import { audioStore, type Download } from '../audioStore';
import { downloadProgress } from '../library';
import { actions, useStore } from '../store';
import { ConfirmDelete, DownloadBar, DownloadButtons } from './Download';
import { bytesOf, size } from './format';
import { Cover, IconButton, Tip } from './parts';
import { go } from './route';

const every = () => true;

export function Downloads() {
  const s = useStore(), [free, setFree] = useState(0), [asking, setAsking] = useState(''), [picked, setPicked] = useState<Set<string> | null>(null);
  useEffect(() => { void audioStore.usage().then(u => setFree(u.available - u.used)); }, [s.saved]);
  const rows = s.books.map(book => {
    const parts = book.parts.filter(p => s.saved.has(p.id));
    return { book, count: parts.length, bytes: bytesOf(parts), queued: downloadProgress([book], s.downloads, s.saved) };
  }).filter(r => r.count || r.queued).sort((a, b) => +!!b.queued - +!!a.queued);
  const used = rows.reduce((n, r) => n + r.bytes, 0), total = downloadProgress(s.books, s.downloads, s.saved);
  const chosen = rows.filter(r => picked?.has(r.book.id)), inChosen = (d: Download) => !!picked?.has(d.bookId), chosenBytes = chosen.reduce((n, r) => n + r.bytes, 0);
  const pick = (id: string) => { const p = new Set(picked); if (!p.delete(id)) p.add(id); setPicked(p); setAsking(''); };
  const finish = () => { setPicked(null); setAsking(''); };
  return <>
    <div className="top"><h1>Downloads</h1>{rows.length > 0 && <button type="button" className="btn" onClick={() => picked ? finish() : (setPicked(new Set()), setAsking(''))}>{picked ? 'Done' : 'Select'}</button>}</div>
    {total && !picked && <section className="panel" aria-label="All downloads"><h2>{s.downloads.length} {s.downloads.length === 1 ? 'part' : 'parts'} to go</h2><DownloadBar progress={total} label="All downloads" />
      <div className="acts"><DownloadButtons list={s.downloads} match={every} suffix=" all" /></div></section>}
    {total && (total.state === 'saving' || total.state === 'waiting') && <Tip>Keep the app open until downloads finish.</Tip>}
    {picked && <section className="panel" aria-label="Selected books">
      <div className="between"><h2>{chosen.length} selected</h2><button type="button" className="btn" onClick={() => setPicked(new Set(chosen.length === rows.length ? [] : rows.map(r => r.book.id)))}>{chosen.length === rows.length ? 'Select none' : 'Select all'}</button></div>
      {asking === 'chosen' ? <ConfirmDelete books={chosen.map(r => r.book)} bytes={chosenBytes} onDone={finish} onKeep={() => setAsking('')} />
        : <div className="acts"><DownloadButtons list={s.downloads} match={inChosen} /><button type="button" className="btn" disabled={!chosenBytes} onClick={() => setAsking('chosen')}>Delete</button></div>}
    </section>}
    {rows.length ? <ul className="rows">{rows.map(({ book, count, bytes, queued }) => {
      const mine = (d: Download) => d.bookId === book.id, active = queued && queued.state !== 'held' && queued.state !== 'failed', on = !!picked?.has(book.id);
      const text = <><b>{book.title}</b><br /><span className="mut num">{count} of {book.parts.length} parts, {size(bytes)}</span></>;
      return <li key={book.id}><div className="row">
        <Cover book={book} />
        {picked ? <label className="pick"><span>{text}</span><input type="checkbox" checked={on} onChange={() => pick(book.id)} /></label> : <>
          <button type="button" onClick={() => go(`book-${book.id}`)}>{text}</button>
          <span className="end">{queued ? <><IconButton name={active ? 'pause' : 'play'} label={`${active ? 'Pause' : 'Resume'} download of ${book.title}`} onClick={() => active ? actions.pauseDownloads(mine) : actions.resumeDownloads(mine)} />
            <IconButton name="close" label={`Cancel download of ${book.title}`} onClick={() => actions.cancelDownloads(mine)} /></>
            : <IconButton name="bin" label={`Delete download of ${book.title}`} aria-expanded={asking === book.id} onClick={() => setAsking(asking === book.id ? '' : book.id)} />}</span></>}
        {queued && <div className="wide"><DownloadBar progress={queued} label={`Download of ${book.title}`} /></div>}
        {asking === book.id && !picked && <ConfirmDelete books={[book]} bytes={bytes} onDone={() => setAsking('')} />}
      </div></li>;
    })}</ul> : <div className="empty"><h2>Nothing downloaded yet</h2><p>Open a book and tap Download book to listen without internet.</p></div>}
    {rows.length > 0 && <><p className="space"><b className="num">{size(used)}</b> used{free > 0 && `, about ${size(free)} free for this app`}</p>
      {free > 0 && <div className="meter"><i style={{ width: `${used / (used + free) * 100}%` }} /></div>}</>}
  </>;
}
