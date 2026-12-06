// Ajustes de la app en este aparato (para todos los perfiles): tamaño de letra y qué hacer al
// abrirla. La voz y los subtítulos preferidos se guardan aparte (i18n.ts), como siempre.

import { leer } from './comun';

export interface Ajustes {
  /** Tamaño de letra: 0 normal, 1 grande, 2 muy grande. */
  letra: number;
  /** Al abrir la app: enseñar el inicio o poner directamente el último canal que se vio. */
  arranque: 'inicio' | 'ultimo';
}

const CLAVE = 'iptv.ajustes';
const DEFECTO: Ajustes = { letra: 0, arranque: 'inicio' };

export function ajustes(): Ajustes {
  const a = leer<Partial<Ajustes>>(CLAVE, {});
  return {
    letra: a && (a.letra === 1 || a.letra === 2) ? a.letra : 0,
    arranque: a && a.arranque === 'ultimo' ? 'ultimo' : DEFECTO.arranque,
  };
}

export function guardarAjustes(a: Ajustes) {
  try {
    localStorage.setItem(CLAVE, JSON.stringify(a));
  } catch {
    // Sin almacenamiento solo dura hasta cerrar la app.
  }
  aplicarLetra(a.letra);
}

/** Todo va en rem: cambiar la letra de la raíz agranda la app entera (también en modo tele). */
export function aplicarLetra(letra = ajustes().letra) {
  const raiz = document.documentElement;
  raiz.classList.toggle('letra-1', letra === 1);
  raiz.classList.toggle('letra-2', letra === 2);
}
