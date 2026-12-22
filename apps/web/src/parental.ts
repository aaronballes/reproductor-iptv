// Control parental: categorías que en este aparato no se ven sin escribir un PIN. Lo de esas
// categorías tampoco sale en el inicio, el buscador ni la guía. Se guarda en el aparato: el PIN,
// solo como resumen. Es un freno para los niños de casa, no una protección contra un experto.

import { useEffect, useState } from 'react';
import { resumen } from '../../server/src/catalogo';
import type { Section } from './api';
import { leer } from './comun';
import { t } from './i18n';

const CLAVE = 'iptv.parental';
/** Con el PIN puesto se ve todo este rato; al cerrar la app se vuelve a bloquear. */
const ABIERTO_MS = 2 * 3_600_000;

interface Datos {
  sal: string;
  pin: string;
  /** Categorías bloqueadas: «sección|nombre». */
  cats: string[];
}

export const PIN_VALIDO = /^\d{4}$/;
export const claveCat = (section: Section, name: string) => `${section}|${name}`;
/** Las que casi siempre se quieren bloquear: se proponen al activarlo. */
export const pareceAdulta = (name: string) => /adult|xxx|porn|er[oó]tic|\+\s?18|18\s?\+/i.test(name);

function datos(): Datos | null {
  const d = leer<Datos | null>(CLAVE, null);
  return d && typeof d.pin === 'string' && d.pin && Array.isArray(d.cats) ? d : null;
}

let abiertoHasta = 0;
const oyentes: (() => void)[] = [];
const avisar = () => oyentes.slice().forEach((fn) => fn());

export const parentalActivo = () => Boolean(datos());
export const categoriasBloqueadas = () => datos()?.cats ?? [];
const cerrado = () => Date.now() >= abiertoHasta;

/** ¿Hay que esconder ahora alguna categoría? */
export const hayOcultas = () => cerrado() && categoriasBloqueadas().length > 0;

export const bloqueada = (section: Section, name: string) => cerrado() && categoriasBloqueadas().indexOf(claveCat(section, name)) >= 0;

/** Categorías de una sección que no se deben enseñar ahora. */
export function ocultas(section: Section): string[] {
  if (!cerrado()) return [];
  const pre = claveCat(section, '');
  return categoriasBloqueadas()
    .filter((c) => c.indexOf(pre) === 0)
    .map((c) => c.slice(pre.length));
}

/** Cambia cada vez que se bloquea o se desbloquea, para volver a pedir las listas. */
export function useParental(): number {
  const [n, setN] = useState(0);
  useEffect(() => {
    const fn = () => setN((x) => x + 1);
    oyentes.push(fn);
    return () => {
      oyentes.splice(oyentes.indexOf(fn), 1);
    };
  }, []);
  return n;
}

function guardar(d: Datos | null) {
  try {
    if (d) localStorage.setItem(CLAVE, JSON.stringify(d));
    else localStorage.removeItem(CLAVE);
  } catch {
    // Sin almacenamiento no hay control parental.
  }
  avisar();
}

export function activarParental(pin: string, cats: string[]) {
  const sal = Math.random().toString(36).slice(2);
  guardar({ sal, pin: resumen(sal + pin), cats });
}

export function cambiarCategorias(cats: string[]) {
  const d = datos();
  if (d) guardar({ ...d, cats });
}

export const quitarParental = () => guardar(null);

export function bloquearYa() {
  abiertoHasta = 0;
  avisar();
}

// Cinco fallos seguidos y a esperar un minuto.
let fallos = 0;
let esperaHasta = 0;

/** Prueba un PIN: '' si vale (y desbloquea) o lo que hay que decir. */
export function probarPin(pin: string): string {
  const d = datos();
  if (!d) return '';
  if (Date.now() < esperaHasta) return t('Demasiados intentos. Espera un minuto y vuelve a probar.');
  if (resumen(d.sal + pin) !== d.pin) {
    if (++fallos >= 5) {
      fallos = 0;
      esperaHasta = Date.now() + 60_000;
    }
    return t('Ese PIN no es. Vuelve a escribirlo.');
  }
  fallos = 0;
  abiertoHasta = Date.now() + ABIERTO_MS;
  avisar();
  return '';
}

let abrir: (fin: (ok: boolean) => void) => void = (fin) => fin(false);

/** La ventana del PIN (Parental.tsx) dice cómo abrirla. */
export function alPedirPin(fn: (fin: (ok: boolean) => void) => void) {
  abrir = fn;
}

/** Pide el PIN. true si se ha escrito bien. */
export const pedirPin = () => new Promise<boolean>((fin) => abrir(fin));
