import { useLayoutEffect, useRef } from 'react';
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

export function App() {
  const { ready, books, sources } = useStore(), route = useRoute(), key = route.view + route.bookId, shown = useRef(key);
  useLayoutEffect(() => {
    if (!ready) return;
    shown.current = key; scrollTo(0, route.view === 'book' ? 0 : scrolls.get(key) ?? 0);
    const keep = () => { if (shown.current === key) scrolls.set(key, scrollY); };
    addEventListener('scroll', keep, { passive: true }); return () => removeEventListener('scroll', keep);
  }, [key, ready, route.view]);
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
