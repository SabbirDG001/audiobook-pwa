import { useEffect, useRef, useState } from 'react';
import { drawnCover } from '../covers';
import { actions, useStore } from '../store';
import { day } from './format';
import { Art, Icon, IconButton, Tip } from './parts';
import { go } from './route';

const iphoneBrowser = /iPhone|iPad/.test(navigator.userAgent) && !matchMedia('(display-mode: standalone)').matches;

function AddFolder() {
  const { adding: busy, addProblem: error } = useStore(), [link, setLink] = useState(''), [name, setName] = useState(''), here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    // Someone who moved on to another screen stays there.
    if (await actions.addSource(link, name) && here.current) go('library');
  }
  return <form onSubmit={e => void submit(e)} noValidate>
    {iphoneBrowser && <Tip>Install the app first: tap Share, then Add to Home Screen. The installed app keeps its own library.</Tip>}
    <label>Google Drive folder link<input inputMode="url" autoComplete="off" autoCapitalize="off" spellCheck={false} placeholder="https://drive.google.com/drive/folders/…" value={link} onChange={e => setLink(e.target.value)} aria-invalid={!!error} aria-describedby="add-error" /></label>
    <p className="err" id="add-error" role="alert">{error}</p>
    <label>Name for this folder<input autoComplete="off" placeholder="Uses the Drive name if empty" value={name} onChange={e => setName(e.target.value)} /></label>
    <button className="btn main" aria-disabled={busy}>{busy ? 'Reading the folder…' : 'Check and add folder'}</button>
    <div><h2>Getting the link</h2><ol><li>Open the folder in Google Drive and tap Share.</li><li>Set General access to “Anyone with the link”, Viewer.</li><li>Tap Copy link and paste it here.</li></ol></div>
  </form>;
}

function Backup({ restoreOnly }: { restoreOnly?: boolean }) {
  const [message, setMessage] = useState(''), [failed, setFailed] = useState(false);
  const say = (text: string, bad = false) => { setMessage(text); setFailed(bad); };
  async function save() {
    const file = new File([actions.makeBackup()], `audiobooks-${new Date().toLocaleDateString('sv')}.json`, { type: 'application/json' });
    // An installed iPhone app has no download folder of its own, so it uses the share sheet.
    if (/iPhone|iPad/.test(navigator.userAgent) && navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file] }); } catch { /* closed by the person */ } return; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  }
  async function restore(input: HTMLInputElement) {
    const file = input.files?.[0]; if (!file) return;
    say('Restoring…');
    const { ok, message } = await file.text().then(actions.restoreBackup).catch(() => ({ ok: false, message: 'The backup could not be restored. Try again.' }));
    input.value = ''; say(message, !ok);
  }
  return <section><h2>Backup</h2>
    <p className="prose">{restoreOnly ? 'Moving from another phone? Bring back your favourites, places and folder links.' : 'Save your favourites, places and folder links to a file, or bring them back on a new phone. Audio is not included. This file contains your folder links. Share it only with people you trust.'}</p>
    <div className="acts">{!restoreOnly && <button type="button" className="btn" onClick={() => void save()}>Save backup</button>}
      <label className="btn file">Restore backup<input type="file" accept=".json,application/json" onChange={e => void restore(e.target)} /></label></div>
    <p role="status" className={failed ? 'err' : 'mut'}>{message}</p>
  </section>;
}

const WELCOME = 'Add a folder to fill your library';
export const AddFirstFolder = () => <>
  <div className="first"><Art drawn={{ ...drawnCover(''), colours: ['#232b5c', '#ffffff', '#f5bd12', '#4a57a8'], motif: 'sun' }} /><h1>{WELCOME}</h1></div>
  <AddFolder />
  <Backup restoreOnly />
</>;

export function Folders() {
  const s = useStore(), [removing, setRemoving] = useState('');
  const remove = (id: string, keep: boolean) => { setRemoving(''); void actions.removeSource(id, keep); };
  return <>
    <div className="top"><h1>Folders</h1></div>
    {s.sources.length > 0 && <ul className="rows">{s.sources.map(f => {
      const count = s.books.filter(b => b.sourceIds.includes(f.id)).length, checking = s.checking.has(f.id), problem = s.problems.get(f.id);
      return <li key={f.id} className="source"><Icon name="folder" />
        <div><b>{f.name}</b><br /><span className="mut">{count} {count === 1 ? 'book' : 'books'}, {checking ? 'checking now…' : f.checkedAt ? `checked ${day(f.checkedAt)}` : 'not read yet'}</span></div>
        <IconButton name="check" label={`Check ${f.name} for new books`} disabled={checking} onClick={() => void actions.refreshSource(f.id)} />
        <IconButton name="bin" label={`Remove ${f.name}`} aria-expanded={removing === f.id} onClick={() => setRemoving(removing === f.id ? '' : f.id)} />
        {problem && <p className="err wide" role="alert">{problem}</p>}
        {removing === f.id && <div className="wide"><p>Remove this folder? Your Drive files are not touched.</p><div className="acts">
          <button type="button" className="btn" onClick={() => remove(f.id, true)}>Remove, keep downloads</button>
          <button type="button" className="btn" onClick={() => remove(f.id, false)}>Remove both</button>
          <button type="button" className="btn" onClick={() => setRemoving('')}>Cancel</button></div></div>}
      </li>;
    })}</ul>}
    <section><h2>Add a folder</h2><AddFolder /></section>
    <Backup />
  </>;
}
