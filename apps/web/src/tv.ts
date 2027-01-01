// Manejo con mando a distancia: detección de tele, teclas del mando y movimiento del foco.

import { nativo, nativoEsTele } from './nativo';

const TV_UA =
  /Tizen|Web0S|WebOS|SMART-TV|SmartTV|Smart TV|Android TV|AndroidTV|GoogleTV|BRAVIA|AFT[A-Z]|HbbTV|NetCast|VIDAA|Hisense|Roku|CrKey/i;
const KEY = 'iptv.tv';

/** Modo tele: lo que haya elegido la persona en este aparato o, si no, lo que diga el navegador. */
export function detectTv(): boolean {
  // En la app no hay botón de modo tele: lo decide el aparato.
  if (nativo) return nativoEsTele();
  try {
    const saved = localStorage.getItem(KEY);
    if (saved) return saved === '1';
  } catch {
    // Sin almacenamiento disponible se decide solo por el navegador.
  }
  return TV_UA.test(navigator.userAgent);
}

export function saveTv(on: boolean) {
  try {
    localStorage.setItem(KEY, on ? '1' : '0');
  } catch {
    // No pasa nada: solo se pierde la preferencia.
  }
}

export type Dir = 'up' | 'down' | 'left' | 'right';

const DIRS: Record<string, Dir> = {
  ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
  Up: 'up', Down: 'down', Left: 'left', Right: 'right',
  38: 'up', 40: 'down', 37: 'left', 39: 'right',
};

export const keyDir = (e: KeyboardEvent): Dir | null => DIRS[e.key] ?? DIRS[e.keyCode] ?? null;

const modoTele = () => document.documentElement.classList.contains('tv');

// 10009 es "atrás" en Samsung (Tizen), 461 en LG (webOS) y 8 (la tecla de borrar) en Hisense
// (VIDAA): esa solo en modo tele y fuera de los campos de texto, donde borra.
export const isBack = (e: KeyboardEvent) =>
  e.key === 'Escape' || e.key === 'GoBack' || e.key === 'BrowserBack' || e.keyCode === 10009 || e.keyCode === 461 ||
  ((e.key === 'Backspace' || e.keyCode === 8) && modoTele() && !isTextInput(e.target));

export const isOk = (e: KeyboardEvent) => e.key === 'Enter' || e.keyCode === 13;

/** Teclas de canal +/- del mando (o RePág/AvPág en un teclado). Devuelve -1, 1 o 0. */
export const channelStep = (e: KeyboardEvent): -1 | 0 | 1 => {
  if (e.key === 'ChannelUp' || e.key === 'PageUp' || e.keyCode === 427 || e.keyCode === 33) return -1;
  if (e.key === 'ChannelDown' || e.key === 'PageDown' || e.keyCode === 428 || e.keyCode === 34) return 1;
  return 0;
};

/** Tecla «canal anterior» de algunos mandos (Android TV la llama LAST_CHANNEL). */
export const esCanalAnterior = (e: KeyboardEvent) => e.key === 'LastChannel' || e.key === 'MediaLast';

/** Tecla numérica (fila de arriba, teclado numérico o mando). Devuelve la cifra o null. */
export const digitOf = (e: KeyboardEvent): number | null => {
  if (/^[0-9]$/.test(e.key)) return Number(e.key);
  if (e.keyCode >= 48 && e.keyCode <= 57) return e.keyCode - 48;
  if (e.keyCode >= 96 && e.keyCode <= 105) return e.keyCode - 96;
  return null;
};

export const isTextInput = (el: EventTarget | null) =>
  el instanceof HTMLInputElement && el.type !== 'checkbox' && el.type !== 'radio';

/**
 * ¿Esa flecha es para moverse por el texto que se está escribiendo? En la orilla (o con el campo
 * vacío) ya no: si no, con el mando no se podría salir del buscador hacia los lados.
 */
export const mueveCursor = (e: KeyboardEvent, dir: Dir | null): boolean => {
  if (!isTextInput(e.target) || (dir !== 'left' && dir !== 'right')) return false;
  const campo = e.target as HTMLInputElement;
  // Algunos campos (los de números) no dicen por dónde va el cursor.
  if (campo.selectionStart === null || campo.selectionStart !== campo.selectionEnd) return campo.value !== '';
  return campo.selectionStart !== (dir === 'left' ? 0 : campo.value.length);
};

/** La ventana abierta (la de encima, que es la que tiene el foco, si hay varias). */
export const dialogoAbierto = (): HTMLDialogElement | null => {
  const a = document.activeElement;
  return ((a && a.closest && a.closest('dialog[open]')) || document.querySelector('dialog[open]')) as HTMLDialogElement | null;
};

const FOCUSABLE = 'button, input, select';
/** En una lista larga solo se miran las filas de alrededor: lo que se busca está siempre ahí al lado. */
const VECINAS = 40;

/** Los controles entre los que puede moverse el foco desde «from». */
function candidatos(scope: ParentNode & Node, from: HTMLElement | null): HTMLElement[] {
  const todos = Array.prototype.slice.call(scope.querySelectorAll(FOCUSABLE)) as HTMLElement[];
  const fila = from && from.closest('li');
  const lista = fila && (fila.parentNode as HTMLElement | null);
  if (!fila || !lista || !scope.contains(lista) || lista.children.length <= VECINAS * 3) return todos;
  const i = Array.prototype.indexOf.call(lista.children, fila);
  const cerca = (Array.prototype.slice.call(lista.children, Math.max(0, i - VECINAS), i + VECINAS + 1) as HTMLElement[]).map(
    (li) => Array.prototype.slice.call(li.querySelectorAll(FOCUSABLE)) as HTMLElement[],
  );
  return ([] as HTMLElement[]).concat(todos.filter((el) => !lista.contains(el)), ...cerca);
}

/**
 * Lleva el foco al control más cercano en la dirección pulsada, según su posición en pantalla.
 * Devuelve false si no hay nada en esa dirección.
 */
export function moveFocus(dir: Dir, scope: ParentNode & Node = document): boolean {
  const active = document.activeElement;
  const from = active instanceof HTMLElement && active !== document.body && scope.contains(active) ? active : null;
  const all = candidatos(scope, from).filter((el: HTMLElement & { disabled?: boolean }) => !el.disabled && el.offsetParent !== null);

  if (!from) {
    const start = scope.querySelector<HTMLElement>('.channels li.active .channel') ?? all[0];
    if (start) start.focus();
    return Boolean(start);
  }

  const a = from.getBoundingClientRect();
  const gap = (lo1: number, hi1: number, lo2: number, hi2: number) =>
    Math.max(0, lo2 - hi1, lo1 - hi2);
  let best: HTMLElement | null = null;
  let bestScore = Infinity;

  for (const el of all) {
    if (el === from) continue;
    const b = el.getBoundingClientRect();
    const ahead =
      dir === 'up' ? a.top - b.bottom
      : dir === 'down' ? b.top - a.bottom
      : dir === 'left' ? a.left - b.right
      : b.left - a.right;
    if (ahead < -1) continue;
    const aside =
      dir === 'up' || dir === 'down'
        ? gap(a.left, a.right, b.left, b.right)
        : gap(a.top, a.bottom, b.top, b.bottom);
    // A los lados solo se va a lo que está en la misma fila: desde la lista, ◀ no salta a
    // un botón de la cabecera, sino que pone el vídeo a pantalla completa.
    // Las filas de carátulas se tocan: rozarse no es estar en la misma fila.
    if ((dir === 'left' || dir === 'right') && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) <= 1) continue;
    // Se prefiere lo que está alineado con el control actual.
    // Dos carátulas seguidas se tocan: sin mirar también el centro, ▼ se iría a la de al lado.
    const centro =
      dir === 'up' || dir === 'down'
        ? Math.abs(a.left + a.right - b.left - b.right)
        : Math.abs(a.top + a.bottom - b.top - b.bottom);
    const score = Math.max(0, ahead) + aside * 3 + centro * 0.01;
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }
  if (best) best.focus();
  return Boolean(best);
}
