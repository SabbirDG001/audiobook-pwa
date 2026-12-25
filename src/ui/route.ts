import { useSyncExternalStore } from 'react';

export type View = 'library' | 'downloads' | 'folders' | 'book';
export type Route = { view: View; bookId: string; player: boolean };
const read = (last?: Route): Route => {
  let name = ''; try { name = decodeURIComponent(location.hash.slice(1)); } catch { /* a broken link opens the library */ }
  // The player opens over a screen, so the phone's back gesture closes it.
  if (name === 'player') return last ? { ...last, player: true } : { view: 'library', bookId: '', player: false };
  if (name.startsWith('book-')) return { view: 'book', bookId: name.slice(5), player: false };
  return { view: name === 'downloads' || name === 'folders' ? name : 'library', bookId: '', player: false };
};
let route = read(), steps = 0;
export const go = (name: string) => { if (location.hash !== `#${name}`) { steps++; location.hash = name; } };
/** Goes back if this app opened the screen, else to the library. */
export const back = () => { if (steps) { steps--; history.back(); } else location.replace('#library'); };
export const useRoute = () => useSyncExternalStore(fn => {
  const change = () => { route = read(route); fn(); };
  addEventListener('hashchange', change); return () => removeEventListener('hashchange', change);
}, () => route);
