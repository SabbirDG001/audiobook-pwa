/** Ground, text, shape, second shape. Text must be readable on the ground and on the second shape. */
export const PALETTES = [
  ['#b3202e', '#ffffff', '#ff9b85', '#7a0f20'], ['#14467c', '#ffffff', '#6fb7e9', '#0c2d55'], ['#f5bd12', '#2a1a00', '#d9480f', '#fff0b8'], ['#0f5b46', '#ffffff', '#8fd3a4', '#083a2d'],
  ['#5c2a72', '#ffffff', '#e58fc1', '#3c174d'], ['#8fcdf0', '#0d2740', '#1f62a8', '#ffffff'], ['#ff8f6b', '#3a0f08', '#b3202e', '#ffd9c2'], ['#232b5c', '#ffffff', '#f5bd12', '#4a57a8'],
] as const;
export const MOTIFS = ['sun', 'waves', 'steps', 'moon', 'arches', 'peaks', 'rays'] as const;
export type Drawn = { colours: (typeof PALETTES)[number]; motif: (typeof MOTIFS)[number] };

function hash(text: string): number {
  let h = 2166136261;
  for (const c of text) h = Math.imul(h ^ c.codePointAt(0)!, 16777619);
  h ^= h >>> 15; h = Math.imul(h, 2246822507);
  return (h ^ h >>> 13) >>> 0;
}
export function drawnCover(title: string): Drawn {
  const h = hash(title.trim().normalize('NFC').toLocaleLowerCase());
  return { colours: PALETTES[h % PALETTES.length]!, motif: MOTIFS[Math.floor(h / 64) % MOTIFS.length]! };
}

/** Runs only when someone taps "Find a cover". Sends the title and nothing else. */
export async function findCover(title: string): Promise<string[]> {
  const res = await fetch(`https://openlibrary.org/search.json?${new URLSearchParams({ title, fields: 'cover_i', limit: '20' })}`);
  if (!res.ok) throw new Error(`Open Library ${res.status}`);
  const { docs = [] }: { docs?: { cover_i?: number }[] } = await res.json();
  return [...new Set(docs.flatMap(d => d.cover_i && d.cover_i > 0 ? [d.cover_i] : []))].slice(0, 6).map(id => `https://covers.openlibrary.org/b/id/${id}-M.jpg`);
}
