import { useEffect, useRef, useState } from 'react';
import { drawnCover } from '../covers';
import type { Sleep } from '../player';
import { actions, canPlay, player, usePlayer, useStore } from '../store';
import { partName, time } from './format';
import { Art, colours, Favourite, Icon, IconButton, Strip } from './parts';
import { back, leavePlayerFor } from './route';

const SPEEDS = [0.8, 1, 1.2, 1.5, 1.75, 2];
const SLEEPS: [string, Sleep][] = [['Off', { kind: 'off' }], ['15 min', { kind: 'time', left: 900 }], ['30 min', { kind: 'time', left: 1800 }], ['1 hour', { kind: 'time', left: 3600 }], ['End of part', { kind: 'part' }]];

export function Player({ open }: { open: boolean }) {
  const s = useStore(), { book, index, seconds, duration, playing, loading, sleep, error } = usePlayer(), dialog = useRef<HTMLDialogElement>(null), [panel, setPanel] = useState<'' | 'speed' | 'sleep'>('');
  const shown = open && !!book;
  useEffect(() => { const d = dialog.current!; if (shown && !d.open) d.showModal(); else if (!shown && d.open) d.close(); }, [shown]);
  const part = book?.parts[index], cover = book && s.covers.get(book.id);
  const toggle = (p: 'speed' | 'sleep') => setPanel(panel === p ? '' : p);
  const sleepText = sleep.kind === 'off' ? 'Sleep timer' : sleep.kind === 'part' ? 'Stops at end' : `Sleep ${Math.ceil(sleep.left / 60)} min`;
  return <dialog ref={dialog} aria-label="Player" onCancel={e => { e.preventDefault(); back(); }}>{shown && part && <>
    <div className="poster" style={colours(book.title)}>
      {cover ? <img src={cover} alt="" /> : <Art drawn={drawnCover(book.title)} />}
      <div className="top"><IconButton name="down" label="Close player" onClick={back} /><Favourite book={book} /></div>
      {!cover && <h2>{book.title}</h2>}
    </div>
    <div className="ctl">
      {cover && <b>{book.title}</b>}
      <div className="between"><h2 className="part-name">{partName(part.name)}</h2><span className="mut num">{index + 1} of {book.parts.length}</span></div>
      <Strip book={book} />
      <div><input type="range" min="0" max={duration || 1} step="1" value={Math.min(seconds, duration || 0)} disabled={!duration} aria-label="Position in part" aria-valuetext={`${time(seconds)} of ${time(duration)}`} onChange={e => player.seek(+e.target.value)} />
        <div className="between num"><span>{time(seconds)}</span><span>{duration ? `${time(duration - seconds)} left` : loading ? 'Loading…' : ''}</span></div></div>
      {error && <p className="err" role="alert">{error}</p>}
      <div className="between">
        <IconButton name="previous" label="Previous part" disabled={!index || !canPlay(s, book, index - 1)} onClick={() => player.go(index - 1)} />
        <button type="button" className="ico skip" aria-label="Back 15 seconds" onClick={() => player.skip(-15)}><Icon name="rewind" /><span>15</span></button>
        <button type="button" className={`round${loading ? ' wait' : ''}`} aria-label={playing ? 'Pause' : 'Play'} disabled={!playing && !canPlay(s, book, index)} onClick={actions.togglePlay}><Icon name={playing ? 'pause' : 'play'} /></button>
        <button type="button" className="ico skip" aria-label="Forward 15 seconds" onClick={() => player.skip(15)}><Icon name="forward" /><span>15</span></button>
        <IconButton name="next" label="Next part" disabled={index + 1 >= book.parts.length || !canPlay(s, book, index + 1)} onClick={() => player.go(index + 1)} />
      </div>
      {panel === 'speed' && <div className="opts">{SPEEDS.map(v => <button type="button" className="chip" key={v} aria-pressed={s.speed === v} onClick={() => actions.setSpeed(v)}>{v}×</button>)}</div>}
      {panel === 'sleep' && <div className="opts">{SLEEPS.map(([label, v]) => <button type="button" className="chip" key={label} aria-pressed={v.kind !== 'time' && sleep.kind === v.kind} onClick={() => player.setSleep(v)}>{label}</button>)}</div>}
      <div className="tools">
        <button type="button" className="btn" aria-expanded={panel === 'speed'} onClick={() => toggle('speed')}>Speed {s.speed}×</button>
        <button type="button" className="btn" aria-expanded={panel === 'sleep'} onClick={() => toggle('sleep')}>{sleepText}</button>
        <button type="button" className="btn" onClick={() => leavePlayerFor(book.id)}>All parts</button>
      </div>
    </div></>}</dialog>;
}
