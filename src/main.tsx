import { createRoot } from 'react-dom/client';
import '@fontsource-variable/anek-latin/standard.css';
import '@fontsource-variable/anek-bangla/standard.css';
import './ui/app.css';
import { App, Safety } from './ui/App';
import { audio, boot } from './store';

audio.hidden = true;
document.body.append(audio);
createRoot(document.getElementById('root')!).render(<Safety><App /></Safety>);
void boot();
