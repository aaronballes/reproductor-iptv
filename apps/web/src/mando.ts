// «Ver en la tele»: elegir en el móvil y que lo ponga la tele.
// - La tele (la app abierta en modo tele, en el navegador o en la app de Fire TV) se apunta en el
//   servidor y pregunta cada pocos segundos si le han mandado algo.
// - El móvil, abierto con el mismo enlace (o el de «Compartir en la wifi» de la tele), ve qué teles
//   hay y les manda lo que se elige. Así solo la tele gasta la conexión con el proveedor.
// En la app de Android no hay servidor propio: lo lleva la parte de Android («Compartir en la wifi»).

import { useEffect, useRef, useState } from 'react';
import type { Media } from './api';
import { t, tError } from './i18n';
import { nativo } from './nativo';
import { parseJson } from '../../server/src/catalogo';

export interface Tele {
  id: string;
  nombre: string;
}

export interface Orden {
  media: Media;
  /** Idioma elegido en la ficha del móvil: voz ('es', 'en'…) y subtítulos ('' sin subtítulos). */
  voz?: string;
  subtitulos?: string;
}

/** Idioma de voz o de subtítulos tal como se guarda ('es', 'spa', 'sí'…; '' sin subtítulos). */
export const IDIOMA = /^(?:[a-z0-9-]{0,12}|sí)$/;

declare global {
  interface Window {
    /** La app de Android avisa de que han mandado algo a esta tele (JSON de Orden). */
    iptvOrden?: (json: string) => void;
  }
}

const ESPERA_MS = 2500;
const LISTA_MS = 8000;
const SRC = /^\/api\/(stream|archivo|series)\/[^\s"<>\\]{1,400}$/;

/** Lo que llega a la tele, comprobado: solo cosas de la propia app. */
export function leerOrden(o: unknown): Orden | null {
  const m = o && typeof o === 'object' ? (o as { media?: Record<string, unknown> }).media : null;
  if (!m || typeof m !== 'object') return null;
  if (typeof m.id !== 'string' || !m.id || typeof m.name !== 'string' || typeof m.src !== 'string' || !SRC.test(m.src)) return null;
  if (m.kind !== 'hls' && m.kind !== 'mpegts' && m.kind !== 'file') return null;
  const media: Media = { id: m.id, name: m.name, kind: m.kind, src: m.src, live: Boolean(m.live) };
  if (typeof m.logo === 'string') media.logo = m.logo;
  const orden: Orden = { media };
  const x = o as { voz?: unknown; subtitulos?: unknown };
  if (typeof x.voz === 'string' && x.voz && IDIOMA.test(x.voz)) orden.voz = x.voz;
  if (typeof x.subtitulos === 'string' && IDIOMA.test(x.subtitulos)) orden.subtitulos = x.subtitulos;
  return orden;
}

/** Número de esta tele: se inventa la primera vez y se guarda en el aparato. */
function idTele(): string {
  const KEY = 'iptv.tele';
  try {
    const v = localStorage.getItem(KEY);
    if (v && /^[A-Za-z0-9_-]{6,40}$/.test(v)) return v;
    const nuevo = (Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2)).slice(0, 16);
    localStorage.setItem(KEY, nuevo);
    return nuevo;
  } catch {
    return 'tele-sin-memoria';
  }
}

/** Nombre con el que sale la tele en el móvil. */
export function nombreTele(): string {
  const ua = navigator.userAgent;
  if (/AFT|Fire TV|Silk/i.test(ua)) return 'Fire TV';
  if (/VIDAA|Hisense/i.test(ua)) return t('Tele Hisense');
  if (/Tizen/i.test(ua)) return t('Tele Samsung');
  if (/Web0S|webOS/i.test(ua)) return t('Tele LG');
  if (/Android TV|GoogleTV|BRAVIA|CrKey/i.test(ua)) return 'Android TV';
  return t('Tele');
}

const puente = () => {
  const p = window.IPTVNativo;
  return p && typeof p.mandoTeles === 'function' && typeof p.mandoMandar === 'function' && typeof p.mandoSoyTele === 'function'
    ? p
    : null;
};

async function pedir<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { cache: 'no-store', ...init });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(tError(body.error || 'No se ha podido hablar con la tele. Vuelve a intentarlo.'));
  return body as T;
}

/** ¿Se puede mandar desde aquí? En las primeras versiones de la app de Android, no. */
export const puedeMandar = () => !nativo || Boolean(puente());

/** Teles encendidas a las que se puede mandar algo ahora. */
export async function teles(): Promise<Tele[]> {
  let lista: unknown;
  if (nativo) {
    const p = puente();
    if (!p) return [];
    lista = (parseJson(p.mandoTeles!()) || {}).teles;
  } else {
    lista = (await pedir<{ teles?: unknown }>('/api/mando/teles')).teles;
  }
  return Array.isArray(lista)
    ? lista.filter((x): x is Tele => x && typeof x.id === 'string' && typeof x.nombre === 'string')
    : [];
}

/** Manda a una tele lo que tiene que poner (y, si se eligió en la ficha, en qué idioma). */
export async function mandar(tele: string, media: Media, idioma?: { voz: string; subtitulos: string } | null): Promise<void> {
  // media va primero: la parte de Android comprueba que la orden empieza por él.
  const orden: Orden = { media: { id: media.id, name: media.name, kind: media.kind, src: media.src, live: media.live } };
  if (media.logo) orden.media.logo = media.logo;
  if (idioma) {
    orden.voz = idioma.voz;
    orden.subtitulos = idioma.subtitulos;
  }
  if (nativo) {
    const p = puente();
    if (!p || !p.mandoMandar!(tele, JSON.stringify(orden))) {
      throw new Error(tError('Esa tele ya no está abierta. Abre la app en la tele y vuelve a intentarlo.'));
    }
    return;
  }
  await pedir(`/api/mando?tele=${encodeURIComponent(tele)}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(orden),
  });
}

/** Tele: mientras esté activo, lo que manden desde el móvil llega a fn. */
export function useTeleEscucha(activo: boolean, fn: (o: Orden) => void) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    if (!activo) return;
    const recibir = (o: unknown) => {
      const orden = leerOrden(o);
      if (orden) ref.current(orden);
    };
    if (nativo) {
      // La parte de Android avisa al momento (también con el vídeo abierto a pantalla completa).
      const p = puente();
      if (!p) return;
      window.iptvOrden = (json) => recibir(parseJson(json));
      p.mandoSoyTele!(nombreTele());
      return () => {
        window.iptvOrden = undefined;
        p.mandoSoyTele!('');
      };
    }
    const id = idTele();
    const nombre = nombreTele();
    let parado = false;
    let timer = 0;
    const preguntar = () => {
      pedir<{ orden?: unknown }>(`/api/mando/espera?tele=${encodeURIComponent(id)}&nombre=${encodeURIComponent(nombre)}`)
        .then((r) => !parado && r.orden && recibir(r.orden))
        .catch(() => {})
        .then(() => {
          if (!parado) timer = window.setTimeout(preguntar, ESPERA_MS);
        });
    };
    preguntar();
    return () => {
      parado = true;
      window.clearTimeout(timer);
    };
  }, [activo]);
}

/** Móvil u ordenador: teles a las que se puede mandar (se mira cada pocos segundos). */
export function useTeles(activo: boolean, cadaMs = LISTA_MS): Tele[] {
  const [lista, setLista] = useState<Tele[]>([]);
  useEffect(() => {
    if (!activo) {
      setLista([]);
      return;
    }
    let parado = false;
    const mirar = () =>
      teles()
        .then((l) => !parado && setLista((antes) => (JSON.stringify(antes) === JSON.stringify(l) ? antes : l)))
        .catch(() => !parado && setLista([]));
    mirar();
    const timer = window.setInterval(mirar, cadaMs);
    return () => {
      parado = true;
      window.clearInterval(timer);
    };
  }, [activo, cadaMs]);
  return lista;
}
