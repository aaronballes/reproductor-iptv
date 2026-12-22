// Avisos de programas: los que se han marcado en la guía para que la app avise cuando empiezan.
// Son de cada perfil y se guardan en el aparato. Con la app abierta avisa la página (Avisos.tsx);
// con ella cerrada, en los móviles, una notificación de Android (Avisos.java).

import { useEffect, useState } from 'react';
import type { Programme } from './api';
import { deEstaLista, leer } from './comun';
import { avisosNativos, nativo } from './nativo';
import { clave } from './perfil';
import { visibles } from './visibles';

export interface Aviso {
  /** Id del canal. */
  id: string;
  canal: string;
  logo?: string;
  titulo: string;
  start: number;
  stop: number;
}

/** Se avisa un minuto antes de que empiece. */
export const ANTELACION = 60_000;
const MAX = 50;
const oyentes: (() => void)[] = [];

const valido = (a: Aviso) => a && typeof a.id === 'string' && typeof a.titulo === 'string' && a.start > 0 && a.stop > a.start;

/** Los que aún no han terminado, el primero que empieza delante. */
export function avisos(): Aviso[] {
  const l = leer<Aviso[]>(clave('avisos'), []);
  return (Array.isArray(l) ? l : []).filter((a) => valido(a) && a.stop > Date.now()).sort((a, b) => a.start - b.start);
}

function guardar(l: Aviso[]) {
  try {
    localStorage.setItem(clave('avisos'), JSON.stringify(l));
  } catch {
    // Sin almacenamiento no hay avisos.
  }
  mandarAvisos();
  oyentes.slice().forEach((fn) => fn());
}

/** Los pasa a Android, que avisa aunque la app esté cerrada. */
export function mandarAvisos() {
  if (!nativo) return;
  const l = avisos();
  // Lo de una categoría bloqueada con el control parental no se anuncia.
  void visibles(l.map((a) => ({ id: a.id, name: a.canal, kind: 'hls' as const, src: '', live: true }))).then((v) => {
    const ids = v.map((m) => m.id);
    avisosNativos(l.filter((a) => !deEstaLista(a.id) || ids.indexOf(a.id) >= 0).map(({ id, canal, titulo, start }) => ({ id, canal, titulo, start })));
  });
}

const mismo = (id: string, start: number) => (a: Aviso) => a.id === id && a.start === start;

export const hayAviso = (id: string, start: number) => avisos().some(mismo(id, start));

export function quitarAviso(id: string, start: number) {
  const es = mismo(id, start);
  guardar(avisos().filter((a) => !es(a)));
}

/** Android ya ha avisado de lo que empieza ahora en ese canal: la página no lo repite. */
export function avisado(id: string) {
  guardar(avisos().filter((a) => a.id !== id || a.start - 2 * ANTELACION > Date.now()));
}

export function ponerAviso(ch: { id: string; name: string; logo?: string }, p: Programme) {
  if (hayAviso(ch.id, p.start)) return;
  guardar([{ id: ch.id, canal: ch.name, logo: ch.logo || undefined, titulo: p.title, start: p.start, stop: p.stop }].concat(avisos() as never[]).slice(0, MAX));
}

/** Los avisos, al día: cambia al poner o quitar alguno. */
export function useAvisos(): Aviso[] {
  const [l, setL] = useState(avisos);
  useEffect(() => {
    const fn = () => setL(avisos());
    oyentes.push(fn);
    return () => {
      oyentes.splice(oyentes.indexOf(fn), 1);
    };
  }, []);
  return l;
}
