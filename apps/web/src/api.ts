import { llamadaLocal, nativo } from './nativo';
import { ocultas } from './parental';
import { t, tError } from './i18n';

export type Section = 'live' | 'movie' | 'series';
/** Orden de películas y series ('' es el del proveedor). */
export type Orden = '' | 'fecha' | 'nombre' | 'nota';
export type Kind = 'hls' | 'mpegts' | 'file';

export interface Channel {
  id: string;
  name: string;
  logo: string;
  category: string;
  section: Section;
  kind: Kind;
  /** Películas y series: cuándo las añadió el proveedor (segundos desde 1970), si lo dice. */
  added?: number;
  /** Valoración sobre 10, si la da el proveedor. */
  rating?: number;
  /** Directos: cuántos días guarda el proveedor lo ya emitido. */
  archivo?: number;
}

export interface Episode {
  id: string;
  name: string;
  season: number;
  episode: number;
  kind: Kind;
}

/** Lo que está sonando: un canal, una película o un capítulo. */
export interface Media {
  id: string;
  name: string;
  kind: Kind;
  src: string;
  /** En directo se cambia de canal con el mando; lo demás se puede adelantar y pausar. */
  live: boolean;
  /** Logotipo del canal o la serie, para enseñarlo en el inicio. */
  logo?: string;
}

/** Ficha de una película o serie: lo que cuente el proveedor (vacío lo que no diga). */
export interface Ficha {
  cover: string;
  backdrop: string;
  plot: string;
  year: string;
  /** Minutos (en series, de cada capítulo), o 0. */
  minutes: number;
  /** Sobre 10, o 0. */
  rating: number;
  genre: string;
  director: string;
  cast: string;
}

export interface Programme {
  start: number;
  stop: number;
  title: string;
  desc: string;
}

export interface Category {
  name: string;
  count: number;
  /** Películas y series: algunas carátulas de lo que hay dentro. */
  logos?: string[];
}

export interface User {
  name: string;
  admin: boolean;
}

export interface Account {
  name: string;
  createdAt: number;
}

export interface SourceInfo {
  kind: 'xtream' | 'm3u' | '';
  host: string;
  user: string;
  hasPass: boolean;
  m3uSite: string;
  hasM3u: boolean;
}

/** Una de las listas guardadas (sin contraseña). */
export interface Lista extends SourceInfo {
  id: string;
  nombre: string;
  activa: boolean;
}

export interface Fuentes {
  source: SourceInfo;
  listas: Lista[];
}

export interface SourceInput {
  /** Qué lista se cambia, o «nueva». */
  lista?: string;
  nombre?: string;
  kind: 'xtream' | 'm3u';
  host: string;
  user: string;
  pass: string;
  m3u: string;
}

export interface AudioTrack {
  index: number;
  lang: string;
  title: string;
  codec: string;
}

export interface SubTrack {
  index: number;
  lang: string;
  title: string;
}

export interface Cue {
  start: number;
  end: number;
  text: string;
}

export class Unauthorized extends Error {}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  // En la app de Fire TV no hay servidor: lo hace el propio aparato.
  if (nativo) {
    return llamadaLocal<T>(path, init).catch((e: Error) => {
      throw new Error(tError(e.message));
    });
  }
  const res = await fetch(path, init);
  const body = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== '/api/login') throw new Unauthorized();
  if (!res.ok) throw new Error(tError(body.error ?? `Error ${res.status}`));
  return body as T;
}

export const api = {
  /** compartida: abierta desde otro aparato con «Compartir en la wifi» de la app de Android. */
  session: () => call<{ authRequired: boolean; admin: boolean; compartida?: boolean; sinLista?: boolean; listaId?: string; lista?: string }>('/api/session'),
  /** Entrada del administrador: solo con su contraseña. */
  login: (password: string) => call<{ ok: true; user: User }>('/api/login', json('POST', { password })),
  users: () => call<{ users: Account[] }>('/api/users'),
  createUser: (username: string, password: string) =>
    call<{ users: Account[] }>('/api/users', json('POST', { username, password })),
  setPassword: (name: string, password: string) =>
    call<{ users: Account[] }>(`/api/users/${encodeURIComponent(name)}/password`, json('PUT', { password })),
  deleteUser: (name: string) =>
    call<{ users: Account[] }>(`/api/users/${encodeURIComponent(name)}`, { method: 'DELETE' }),
  source: () => call<Fuentes>('/api/settings/source'),
  setSource: (s: SourceInput) =>
    call<Fuentes & { total: number }>('/api/settings/source', json('PUT', s)),
  usarLista: (id: string) => call<Fuentes & { total: number }>('/api/settings/lista', json('PUT', { id })),
  quitarLista: (id: string) => call<Fuentes>(`/api/settings/lista?id=${encodeURIComponent(id)}`, { method: 'DELETE' }),
  logout: () => call<{ ok: true }>('/api/logout', { method: 'POST' }),
  refresh: () => call<{ total: number }>('/api/refresh', { method: 'POST' }),
  categories: (section: Section) =>
    call<{ total: number; totals: Record<Section, number>; categories: Category[] }>(
      `/api/categories?section=${section}`,
    ),
  /** desde (ms): también lo ya emitido desde entonces, en los canales que lo guardan. */
  epg: (ids: string[], limit = 2, desde = 0) =>
    call<{ available: boolean; guide: Record<string, Programme[]> }>(
      `/api/epg?ids=${encodeURIComponent(ids.join(','))}&limit=${limit}${desde ? `&desde=${desde}` : ''}`,
    ).then((r) => {
      // Así llama xmltv.ts a los programas que vienen sin título.
      for (const id in r.guide) for (const p of r.guide[id]) if (p.title === 'Sin título') p.title = t('Sin título');
      return r;
    }),
  /** Qué es ahora cada id antiguo (solo cifras) de lo guardado en este aparato (migrar.ts). */
  ids: (viejos: string[]) =>
    call<{ ids: Record<string, { id: string; name: string }> }>(`/api/ids?viejos=${viejos.join(',')}`),
  /** Voces y subtítulos de una película o capítulo (src es su dirección de reproducción). */
  audio: (src: string) =>
    call<{ available: boolean; tracks: AudioTrack[]; subs?: SubTrack[]; duration: number }>(`${src}/audio`),
  /** Subtítulos que han ido saliendo de la reproducción con esa clave, desde el número "from". */
  subs: (key: string, from: number) => call<{ cues: Cue[]; done: boolean }>(`/api/subs/${key}?from=${from}`),
  /** Si la cuenta del proveedor ya está usando todas las conexiones que permite. */
  connections: () => call<{ full: boolean; active: number | null; max: number | null }>('/api/conexiones'),
  ficha: (id: string) => call<{ ficha: Ficha }>(`/api/ficha/${encodeURIComponent(id)}`),
  series: (id: string) => call<{ episodes: Episode[] }>(`/api/series/${encodeURIComponent(id)}`),
  channels: (p: {
    section: Section;
    category?: string;
    q?: string;
    ids?: string[];
    offset?: number;
    limit?: number;
    /** «nuevos»: solo lo que tiene fecha, lo último primero. Los demás ordenan todo. */
    orden?: 'nuevos' | Orden;
  }) => {
    const qs = new URLSearchParams();
    qs.set('section', p.section);
    if (p.category) qs.set('category', p.category);
    if (p.q) qs.set('q', p.q);
    if (p.ids) qs.set('ids', p.ids.join(','));
    if (p.offset) qs.set('offset', String(p.offset));
    if (p.limit) qs.set('limit', String(p.limit));
    if (p.orden) qs.set('orden', p.orden);
    // Lo bloqueado con el control parental no sale en ninguna lista.
    const sin = ocultas(p.section);
    if (sin.length) qs.set('sin', JSON.stringify(sin));
    return call<{ total: number; items: Channel[] }>(`/api/channels?${qs}`);
  },
};
