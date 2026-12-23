// «Ver en la tele»: elegir en el móvil y que lo ponga la tele.
// - La tele (la app abierta en modo tele, en el navegador o en la app de Fire TV) se apunta en el
//   servidor y pregunta cada pocos segundos si le han mandado algo.
// - El móvil, abierto con el mismo enlace (o el de «Compartir en la wifi» de la tele), ve qué teles
//   hay y les manda lo que se elige. Así solo la tele gasta la conexión con el proveedor.
// En la app de Android no hay servidor propio: lo lleva la parte de Android («Compartir en la wifi»).

import { useEffect, useRef, useState } from 'react';
import type { Media } from './api';
import { getSubLang, getVoice, t, tError } from './i18n';
import { enMiLista, nativo } from './nativo';
import { parseJson } from '../../server/src/catalogo';

/** Lo que está poniendo una tele. */
export interface EstadoTele {
  media: Media;
  /** Segundo por el que va y duración (0 si no se sabe). */
  t: number;
  d: number;
  pausa: boolean;
  /** Todavía se está abriendo (o se ha quedado sin señal un momento). */
  cargando?: boolean;
  /** La tele no consigue abrirlo. */
  error?: boolean;
}

export interface Tele {
  id: string;
  nombre: string;
  /** null si no tiene nada puesto. */
  estado?: EstadoTele | null;
  /** App a app: «pedido» (la tele está preguntando si deja mandar) o «no» (ha dicho que no). */
  permiso?: string;
  /** Nombre de lo último que se le mandó, si no está en la lista de la tele. */
  fallo?: string;
}

/** Lo que se puede hacer desde el móvil: «saltar» suma segundos (o resta) e «ir» va a uno. */
export type Accion = 'pausa' | 'seguir' | 'saltar' | 'ir' | 'parar';
export interface OrdenAccion {
  accion: Accion;
  valor: number;
}

export interface Orden {
  media: Media;
  /** Idioma elegido en el móvil: voz ('es', 'en'…) y subtítulos ('' sin subtítulos). */
  voz?: string;
  subtitulos?: string;
  /** Segundo por el que iba en el móvil y cuántos segundos hace que se apuntó. */
  desde?: number;
  hace?: number;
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
/** La tele deja la pregunta abierta este tiempo: lo que se mande le llega al momento. */
const ESCUCHA_MS = 8000;
const LISTA_MS = 8000;
const SRC = /^\/api\/(stream|archivo|series)\/[^\s"<>\\]{1,400}$/;

const numero = (n: unknown) => (typeof n === 'number' && isFinite(n) ? n : 0);

function leerMedia(o: unknown): Media | null {
  const m = o && typeof o === 'object' ? (o as { media?: Record<string, unknown> }).media : null;
  if (!m || typeof m !== 'object') return null;
  if (typeof m.id !== 'string' || !m.id || typeof m.name !== 'string' || typeof m.src !== 'string' || !SRC.test(m.src)) return null;
  if (m.kind !== 'hls' && m.kind !== 'mpegts' && m.kind !== 'file') return null;
  const media: Media = { id: m.id, name: m.name, kind: m.kind, src: m.src, live: Boolean(m.live) };
  if (typeof m.logo === 'string') media.logo = m.logo;
  return media;
}

/** Lo que llega a la tele, comprobado: solo cosas de la propia app. */
export function leerOrden(o: unknown): Orden | null {
  const media = leerMedia(o);
  if (!media) return null;
  const orden: Orden = { media };
  const p = o as { desde?: unknown; hace?: unknown };
  if (typeof p.desde === 'number' && p.desde >= 0) orden.desde = p.desde;
  if (typeof p.hace === 'number' && p.hace >= 0) orden.hace = p.hace;
  const x = o as { voz?: unknown; subtitulos?: unknown };
  if (typeof x.voz === 'string' && x.voz && IDIOMA.test(x.voz)) orden.voz = x.voz;
  if (typeof x.subtitulos === 'string' && IDIOMA.test(x.subtitulos)) orden.subtitulos = x.subtitulos;
  return orden;
}

function leerAccion(o: unknown): OrdenAccion | null {
  const x = (o && typeof o === 'object' ? o : {}) as { accion?: unknown; valor?: unknown };
  return x.accion === 'pausa' || x.accion === 'seguir' || x.accion === 'saltar' || x.accion === 'ir' || x.accion === 'parar'
    ? { accion: x.accion, valor: numero(x.valor) }
    : null;
}

function leerEstado(texto: unknown): EstadoTele | null {
  const o = typeof texto === 'string' && texto ? parseJson(texto) : null;
  const media = leerMedia(o);
  return media ? { media, t: numero(o!.t), d: numero(o!.d), pausa: Boolean(o!.pausa), cargando: Boolean(o!.cargando), error: Boolean(o!.error) } : null;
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
  if (!Array.isArray(lista)) return [];
  return Promise.all(
    lista
      .filter((x) => x && typeof x.id === 'string' && typeof x.nombre === 'string')
      .map(async (x): Promise<Tele> => {
        const tele: Tele = { id: x.id, nombre: x.nombre, estado: leerEstado(x.estado) };
        if (!nativo) return tele;
        if (x.permiso === 'pedido' || x.permiso === 'no') tele.permiso = x.permiso;
        // De app a app cada aparato tiene su lista: aquí se usa lo mismo, pero de la de aquí.
        if (tele.estado) {
          const m = await enMiLista(tele.estado.media).catch(() => null);
          if (m) tele.estado.media = m;
        }
        const f = typeof x.estado === 'string' && x.estado ? (parseJson(x.estado) || {}).fallo : '';
        if (typeof f === 'string' && f) tele.fallo = f;
        return tele;
      }),
  );
}

/** Manda a una tele lo que tiene que poner, con la voz y los subtítulos elegidos en este aparato. */
export async function mandar(tele: string, media: Media, por?: { t: number; at?: number }): Promise<void> {
  // media va primero: la parte de Android comprueba que la orden empieza por él.
  const orden: Orden = { media: { id: media.id, name: media.name, kind: media.kind, src: media.src, live: media.live } };
  if (media.logo) orden.media.logo = media.logo;
  orden.voz = getVoice();
  orden.subtitulos = getSubLang();
  if (por && !media.live) {
    orden.desde = Math.floor(por.t);
    if (por.at) orden.hace = Math.max(0, Math.round((Date.now() - por.at) / 1000));
  }
  await enviar(tele, orden);
}

/** Pausa, adelanta, para… lo que está puesto en la tele. */
export const mandarAccion = (tele: string, accion: Accion, valor?: number) =>
  enviar(tele, valor === undefined ? { accion } : { accion, valor: Math.round(valor) });

/**
 * App de Android: cierra el vídeo que se estuviera viendo en la ventanita y espera un momento a que
 * diga por dónde iba (y a que suelte la conexión con el proveedor).
 */
export function soltarVideo(): Promise<void> {
  const p = window.IPTVNativo;
  if (!p || typeof p.mandoSoltar !== 'function' || !p.mandoSoltar()) return Promise.resolve();
  return new Promise((ok) => window.setTimeout(ok, 700));
}

async function enviar(tele: string, orden: Orden | { accion: Accion; valor?: number }): Promise<void> {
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

/** Tele en el navegador: cuenta qué está poniendo, para el móvil (null: nada). */
export function informar(estado: EstadoTele | null) {
  pedir(`/api/mando/estado?tele=${encodeURIComponent(idTele())}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(estado || {}),
  }).catch(() => {});
}

/**
 * Tele: mientras esté activo, lo que manden desde el móvil llega a fn (algo que poner) o a accion
 * (pausar, adelantar…). En la app de Fire TV las acciones van directas a su reproductor.
 */
export function useTeleEscucha(activo: boolean, fn: (o: Orden) => void, accion: (a: OrdenAccion) => void) {
  const ref = useRef(fn);
  ref.current = fn;
  const refAccion = useRef(accion);
  refAccion.current = accion;
  useEffect(() => {
    if (!activo) return;
    const recibir = (o: unknown) => {
      const orden = leerOrden(o);
      if (orden) ref.current(orden);
      const a = orden ? null : leerAccion(o);
      if (a) refAccion.current(a);
    };
    if (nativo) {
      // La parte de Android avisa al momento (también con el vídeo abierto a pantalla completa).
      const p = puente();
      if (!p) return;
      let ultima = 0;
      window.iptvOrden = (json) => {
        const o = parseJson(json);
        const orden = leerOrden(o);
        if (!orden) {
          recibir(o);
          return;
        }
        // El móvil puede tener otra lista: se busca lo mismo en la de aquí.
        const n = ++ultima;
        enMiLista(orden.media)
          .catch(() => orden.media)
          .then((media) => {
            if (n !== ultima || !window.iptvOrden) return;
            if (media) ref.current({ ...orden, media });
            else if (p.mandoFallo) p.mandoFallo(orden.media.name);
          });
      };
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
      pedir<{ orden?: unknown }>(`/api/mando/espera?tele=${encodeURIComponent(id)}&nombre=${encodeURIComponent(nombre)}&ms=${ESCUCHA_MS}`)
        .then((r) => {
          if (!parado && r.orden) recibir(r.orden);
          return 100;
        })
        .catch(() => ESPERA_MS)
        .then((ms) => {
          if (!parado) timer = window.setTimeout(preguntar, ms);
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
    // La app busca por detrás y lo cuenta a la siguiente: la segunda vez se mira enseguida.
    const pronto = nativo ? window.setTimeout(mirar, 1500) : 0;
    const timer = window.setInterval(mirar, cadaMs);
    return () => {
      parado = true;
      window.clearTimeout(pronto);
      window.clearInterval(timer);
    };
  }, [activo, cadaMs]);
  return lista;
}
