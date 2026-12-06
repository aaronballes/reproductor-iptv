import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { startInstall } from './instalar';
import { iniciarAtras, nativo } from './nativo';
import { aplicarLetra } from './ajustes';
import './styles.css';

startInstall();
aplicarLetra();
if (nativo) iniciarAtras();

// Móvil o tableta: al poner un vídeo a pantalla completa se gira en horizontal (si el aparato deja).
document.addEventListener('fullscreenchange', () => {
  const o = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
  if (!o || typeof o.lock !== 'function' || !matchMedia('(pointer: coarse)').matches) return;
  if (document.fullscreenElement) o.lock('landscape').catch(() => {});
  else o.unlock();
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
