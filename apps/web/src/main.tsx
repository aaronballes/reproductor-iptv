import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { PremiumDialogo } from './Premium';
import { PinDialogo } from './Parental';
import { startInstall } from './instalar';
import { avisarIdioma, iniciarAtras, nativo } from './nativo';
import { aplicarLetra } from './ajustes';
import { esServidor, servir } from './wifi';
import { iniciarPuntero } from './puntero';
import './styles.css';

// Página sin pantalla de la app de Android que atiende a «Compartir en la wifi»: no se pinta nada.
if (esServidor) servir();
else arrancar();

function arrancar() {
  startInstall();
  aplicarLetra();
  if (nativo) {
    avisarIdioma();
    iniciarAtras();
  }
  // Teles con flecha en vez de teclas (Hisense): la app de Android ya recibe las flechas.
  else iniciarPuntero();

  // Móvil o tableta: al poner un vídeo a pantalla completa se gira en horizontal (si el aparato deja).
  document.addEventListener('fullscreenchange', () => {
    const o = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
    if (!o || typeof o.lock !== 'function' || !matchMedia('(pointer: coarse)').matches) return;
    if (document.fullscreenElement) o.lock('landscape').catch(() => {});
    else o.unlock();
  });

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      {/* Va antes: si se abre encima de otra ventana, el mando la encuentra a ella. */}
      <PremiumDialogo />
      <PinDialogo />
      <App />
    </StrictMode>,
  );
}
