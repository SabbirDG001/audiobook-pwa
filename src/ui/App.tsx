import { Component, useLayoutEffect, useRef, type ReactNode } from 'react';
import { useStore } from '../store';
import { BookPage } from './BookPage';
import { Downloads } from './Downloads';
import { AddFirstFolder, Folders } from './Folders';
import { Library } from './Library';
import { Icon, MiniPlayer, type IconName } from './parts';
import { Player } from './Player';
import { go, useRoute, type View } from './route';

const TABS: [View, string, IconName][] = [['library', 'Library', 'library'], ['downloads', 'Downloads', 'get'], ['folders', 'Folders', 'folder']];
const scrolls = new Map<string, number>();

const Trouble = ({ title, children }: { title: string; children: ReactNode }) =>
  <main><div className="empty" role="alert"><h1>{title}</h1><p>{children}</p><button type="button" className="btn main" onClick={() => { history.replaceState(null, '', '#library'); location.reload(); }}>Open again</button></div></main>;
/** Instead of an empty white screen. */
export class Safety extends Component<{ children: ReactNode }, { broken: boolean }> {
  override state = { broken: false };
  static getDerivedStateFromError() { return { broken: true }; }
  override render() { return this.state.broken ? <Trouble title="Something went wrong">Your books and places are safe on this phone.</Trouble> : this.props.children; }
}

export function App() {
  const { ready, failed, books, sources } = useStore(), route = useRoute(), key = route.view + route.bookId, shown = useRef(key);
  useLayoutEffect(() => {
    if (!ready) return;
    if (shown.current !== key) { const h = document.querySelector<HTMLElement>('main h1'); if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); } }
    shown.current = key; scrollTo(0, route.view === 'book' ? 0 : scrolls.get(key) ?? 0);
    const keep = () => { if (shown.current === key) scrolls.set(key, scrollY); };
    addEventListener('scroll', keep, { passive: true }); return () => removeEventListener('scroll', keep);
  }, [key, ready, route.view]);
  if (failed) return <Trouble title="Your library could not be opened">Nothing is lost. Close the app and open it again.</Trouble>;
  if (!ready) return null;
  const empty = !books.length && !sources.length, book = books.find(b => b.id === route.bookId);
  return <>
    <main>
      {route.view === 'downloads' ? <Downloads /> : route.view === 'folders' ? <Folders /> : empty ? <AddFirstFolder /> : route.view === 'book' && book ? <BookPage key={book.id} book={book} /> : <Library />}
    </main>
    <MiniPlayer />
    <nav aria-label="Main">{TABS.map(([view, label, icon]) =>
      <button type="button" key={view} aria-current={route.view === view || (view === 'library' && route.view === 'book') ? 'page' : undefined} onClick={() => go(view)}><Icon name={icon} />{label}</button>)}</nav>
    <Player open={route.player} />
  </>;
}
