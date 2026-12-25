import { useEffect, useState } from 'react';
import { audioStore } from '../audioStore';
import { actions, useStore } from '../store';
import { size } from './format';
import { ConfirmRemove, Cover, IconButton, Tip } from './parts';
import { go } from './route';

export function Downloads() {
  const s = useStore(), [free, setFree] = useState(0), [asking, setAsking] = useState('');
  useEffect(() => { void audioStore.usage().then(u => setFree(u.available - u.used)); }, [s.saved]);
  const rows = s.books.map(book => {
    const parts = book.parts.filter(p => s.saved.has(p.id));
    return { book, count: parts.length, bytes: parts.reduce((n, p) => n + p.size, 0), job: s.jobs.find(j => j.bookId === book.id) };
  }).filter(r => r.count || r.job);
  const used = rows.reduce((n, r) => n + r.bytes, 0), active = s.jobs.filter(j => j.state !== 'failed');
  return <>
    <div className="top"><h1>Downloads</h1></div>
    <p><b className="num">{size(used)}</b> used{free > 0 && `, about ${size(free)} free for this app`}</p>
    {free > 0 && <div className="meter"><i style={{ width: `${used / (used + free) * 100}%` }} /></div>}
    {active.length > 0 && <Tip>{active.every(j => j.state === 'paused') ? 'Paused. Downloads continue when the internet is back.' : 'Keep the app open until downloads finish.'}</Tip>}
    {rows.length ? <ul className="rows">{rows.map(({ book, count, bytes, job }) => <li key={book.id}><div className="row">
      <Cover book={book} />
      <button type="button" onClick={() => go(`book-${book.id}`)}><b>{book.title}</b><br /><span className="mut num">{count} of {book.parts.length} parts, {size(bytes)}</span>
        {job && job.state !== 'failed' && <span className="meter thin"><i style={{ width: `${(count + (job.total ? job.bytes / job.total : 0)) / book.parts.length * 100}%` }} /></span>}
        {job?.message && <span className="err">{job.message}</span>}</button>
      <span className="end">{job?.state === 'failed' && <IconButton name="check" label={`Try downloading ${book.title} again`} onClick={() => actions.retryDownload(book.id)} />}
        <IconButton name="bin" label={`Remove download of ${book.title}`} aria-expanded={asking === book.id} onClick={() => setAsking(asking === book.id ? '' : book.id)} /></span>
      {asking === book.id && <ConfirmRemove book={book} onDone={() => setAsking('')} />}
    </div></li>)}</ul> : <div className="empty"><h2>Nothing downloaded yet</h2><p>Open a book and tap Download book to listen without internet.</p></div>}
  </>;
}
