// App de Fire TV: la misma interfaz va dentro de una app de Android que habla directamente con el
// proveedor desde el propio aparato, sin servidor. Aquí está lo que en la web hace el servidor:
// los datos del proveedor se guardan en el aparato y la lista se lee con el mismo código
// (catalogo.ts y xmltv.ts). El vídeo lo pone el reproductor de Android.

import {
  conGuia,
  connectionsOf,
  findChannels,
  guardaPasado,
  horasArchivo,
  idsNuevos,
  kindOf,
  fuenteEfectiva,
  leerTexto,
  loadCatalog,
  parseJson,
  publicSource,
  sectionOf,
  urlArchivo,
  SourceError,
  xtreamApi,
  xtreamSeries,
  xtreamVodInfo,
  FICHA_VACIA,
  type Catalog,
  type Ficha,
  type Channel,
  type Episode,
  type Source,
} from '../../server/src/catalogo';
import {
  activaDe,
  guardarEnListas,
  listasDe,
  listasPublicas,
  quitarDeListas,
  resumenListas,
  usarEnListas,
  type Listas,
} from '../../server/src/listas';
import type { Media } from './api';
import { idiomaApp, t } from './i18n';
import { parseXmltv, upcoming, type Guide } from '../../server/src/xmltv';

/** Lo que la app de Android pone a disposición de la página. */
interface Puente {
  /** Abre el reproductor de Android con una lista (JSON de Reproduccion). */
  reproducir(json: string): void;
  /** Tele: pone un canal en pequeño encima de la página (JSON de EnPequeno; vacío para quitarlo) y dónde. */
  pantallita?(json: string): void;
  sitioPantallita?(json: string): void;
  /** Versión nueva de la app: JSON de Actualizacion, o vacío. (No existe en las primeras versiones.) */
  actualizacion?(): string;
  /** Mira ahora si hay versión nueva; y la versión instalada (Ajustes). */
  buscarActualizacion?(): void;
  version?(): string;
  /** Descarga e instala la versión nueva. */
  actualizar?(): void;
  /** ¿Es la versión de una tienda, Google Play o Amazon? (Solo existe en las versiones nuevas.) */
  tienda?(): boolean;
  /** Premium (premium.ts): JSON de EstadoPremium, o vacío si está todo desbloqueado; y abrir el pago. */
  premium?(): string;
  comprarPremium?(): void;
  restaurarPremium?(): void;
  /** ¿Es una tele (Fire TV, Android TV) y no un móvil o una tableta? (No existe en las primeras versiones.) */
  esTele?(): boolean;
  /** Guarda la copia de seguridad en la carpeta Descargas: JSON {donde} o {error}. */
  guardarCopia?(nombre: string, texto: string): string;
  /** Lee la última copia de la carpeta Descargas: JSON {texto} o {error} («no-encontrada» si no hay). */
  leerCopia?(): string;
  /** «Compartir en la wifi» (wifi.ts): JSON de EstadoCompartir. (No existe en las primeras versiones.) */
  estadoCompartir?(): string;
  compartir?(activar: boolean): string;
  nuevoPin?(): string;
  /** Idioma de los textos que pone Android (reproductor, avisos): 'es' o 'en'. */
  idioma?(id: string): void;
  /** Avisos de programas (avisos.ts): JSON con los pendientes; y el canal del aviso con el que se ha abierto la app. */
  avisos?(json: string): void;
  avisoPendiente?(): string;
  /** «Ver en la tele» (mando.ts): teles abiertas (JSON {teles}), mandar a una y apuntarse como tele. */
  mandoTeles?(): string;
  mandoMandar?(tele: string, orden: string): boolean;
  mandoSoyTele?(nombre: string): void;
  /** Tele: lo que ha pedido el móvil no está en la lista de aquí. */
  mandoFallo?(nombre: string): void;
  /** Móvil: cierra el vídeo de la ventanita antes de mandarlo a la tele. true si había uno. */
  mandoSoltar?(): boolean;
}

declare global {
  interface Window {
    IPTVNativo?: Puente;
    /** La app avisa al cerrar el reproductor (JSON de Cierre). */
    iptvNativoCerrado?: (json: string) => void;
    /** La app pregunta qué hacer con el botón "atrás" del mando: true si lo gestiona la página. */
    iptvAtras?: () => boolean;
    /** Se ha elegido «Ver ahora» en un aviso de Android: hay que poner ese canal. */
    iptvAviso?: (id: string) => void;
    /** Android ha avisado de un programa de ese canal (encima del vídeo): la página ya no avisa. */
    iptvAvisado?: (id: string) => void;
    /** Móvil: el reproductor de Android pasa a la ventanita (true) o vuelve a pantalla completa. */
    iptvNativoMinimizado?: (enVentana: boolean) => void;
    /** La app avisa de cambios en la actualización (JSON de Actualizacion). */
    iptvActualizacion?: (json: string) => void;
  }
}

/** ¿Estamos dentro de la app de Android (Fire TV, móvil o tableta)? */
export const nativo = typeof window !== 'undefined' && Boolean(window.IPTVNativo);

/**
 * ¿Es la versión de una tienda (Google Play o Amazon)? La descarga cualquiera: no pide usuario y contraseña al abrirla
 * y avisa de que no incluye canales.
 */
export const tienda = nativo && typeof window.IPTVNativo!.tienda === 'function' && Boolean(window.IPTVNativo!.tienda());

/** En la app: ¿se maneja con mando? Las versiones que no lo dicen solo eran para Fire TV. */
export function nativoEsTele(): boolean {
  const puente = window.IPTVNativo;
  if (!puente || typeof puente.esTele !== 'function') return true;
  try {
    return Boolean(puente.esTele());
  } catch {
    return true;
  }
}

// ---------- Descargas a través de la app (sin CORS: las hace Android) ----------

const SIN_CONEXION = 'No se ha podido conectar con el proveedor. Revisa la dirección del servidor y la conexión a internet de este aparato.';

async function pedir(url: string, ms: number): Promise<Response> {
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = window.setTimeout(() => ctrl?.abort(), ms);
  let res: Response;
  try {
    res = await fetch(`/nativo/get?u=${encodeURIComponent(url)}`, { signal: ctrl?.signal });
  } catch {
    throw new Error(SIN_CONEXION);
  } finally {
    window.clearTimeout(timer);
  }
  if (res.headers.get('x-nativo') === 'sin-conexion') throw new Error(SIN_CONEXION);
  if (!res.ok) {
    throw new Error(`El proveedor ha respondido con un error (${res.status}). Revisa los datos o inténtalo más tarde.`);
  }
  return res;
}

const getText = async (url: string) => {
  const res = await pedir(url, 60_000);
  return typeof TextDecoder === 'function' ? leerTexto(await res.arrayBuffer()) : res.text();
};

/** La guía puede ser enorme: se lee por trozos. La app ya la descomprime si viene en .gz. */
async function* trozos(url: string): AsyncIterable<string> {
  const res = await pedir(url, 5 * 60_000);
  const reader = res.body && typeof TextDecoder === 'function' ? res.body.getReader() : null;
  if (!reader) {
    yield await res.text();
    return;
  }
  const dec = new TextDecoder('utf-8');
  for (;;) {
    const r = await reader.read();
    if (r.done) break;
    yield dec.decode(r.value, { stream: true });
  }
  yield dec.decode();
}

// ---------- Proveedor guardado en este aparato ----------

const FUENTE = 'iptv.fuente';
/** Todas las listas guardadas; la que se usa va además en FUENTE, como siempre. */
const LISTAS = 'iptv.listas';
const REFRESCO = 12 * 3_600_000;

const vacia: Source = { kind: 'm3u', host: '', user: '', pass: '', m3u: '' };

/** Proveedor con el que se cargó lo que hay en memoria. */
let usada: string | null = null;

function fuente(): Source {
  try {
    const raw = localStorage.getItem(FUENTE);
    // Lo ha cambiado otra página de la app (la que atiende a «Compartir en la wifi» lee el mismo dato).
    if (usada !== null && raw !== usada) olvidar();
    usada = raw;
    const s = JSON.parse(raw || 'null');
    if (s && (s.kind === 'xtream' || s.kind === 'm3u')) return { ...vacia, ...s };
  } catch {
    // Sin datos guardados.
  }
  return vacia;
}

function listas(): Listas {
  let g: unknown = null;
  try {
    g = JSON.parse(localStorage.getItem(LISTAS) || 'null');
  } catch {
    // Como si no hubiera.
  }
  return listasDe(g, fuente());
}

function guardarListas(l: Listas) {
  localStorage.setItem(LISTAS, JSON.stringify(l));
  localStorage.setItem(FUENTE, JSON.stringify(activaDe(l)!.fuente));
}

/** Pasa a usar esas listas. Antes prueba a descargar la activa: si falla, no cambia nada. */
async function cambiarA(l: Listas, fallo: string) {
  const activa = activaDe(l)!;
  let fresca: Catalog;
  try {
    fresca = await loadCatalog(activa.fuente, getText, activa.id);
  } catch (err) {
    throw new SourceError(`${fallo}: ${(err as Error).message}`);
  }
  guardarListas(l);
  olvidar();
  usada = localStorage.getItem(FUENTE);
  catalogo = fresca;
  return { ...fuentes(), total: fresca.channels.length };
}

const fuentes = () => ({ source: publicSource(fuente()), listas: listasPublicas(listas()) });

let catalogo: Catalog | null = null;
let cargando: Promise<Catalog> | null = null;
let guia: Guide | null = null;
let cargandoGuia: Promise<Guide | null> | null = null;
let falloGuia = 0;
const capitulos = new Map<string, { episodes: Episode[]; ficha: Ficha }>();
const fichas = new Map<string, Ficha>();

function olvidar() {
  catalogo = null;
  cargando = null;
  guia = null;
  cargandoGuia = null;
  falloGuia = 0;
  capitulos.clear();
  fichas.clear();
}

/** Si falla una recarga, lo que se espera para volver a intentarlo mientras se usa la lista anterior. */
const REINTENTO = 2 * 60_000;
let falloLista = 0;

/** La lista. La caducada se sigue usando mientras se renueva por detrás: en una tele tarda mucho. */
async function lista(force = false): Promise<Catalog> {
  fuente(); // Por si otra página de la app ha cambiado el proveedor.
  if (force || !catalogo) return recargar();
  const ahora = Date.now();
  if (ahora - catalogo.loadedAt >= REFRESCO && ahora - falloLista > REINTENTO) {
    recargar().catch(() => (falloLista = Date.now()));
  }
  return catalogo;
}

function recargar(): Promise<Catalog> {
  if (!cargando) {
    const p: Promise<Catalog> = loadCatalog(fuente(), getText, listas().activa)
      .then((c) => {
        // Mientras bajaba se ha cambiado de lista: esta ya no vale.
        if (cargando !== p) return catalogo ?? c;
        capitulos.clear();
        return (catalogo = c);
      })
      .finally(() => {
        if (cargando === p) cargando = null;
      });
    cargando = p;
  }
  return cargando;
}

async function laGuia(c: Catalog): Promise<Guide | null> {
  if (!c.epgUrl) return null;
  const misma = guia && guia.url === c.epgUrl ? guia : null;
  if (misma && Date.now() - misma.loadedAt < REFRESCO) return misma;
  if (Date.now() - falloGuia < 10 * 60_000) return guia;
  if (!cargandoGuia) {
    const url = c.epgUrl;
    // En una tele hay poca memoria: de lo ya emitido, solo los dos últimos días.
    cargandoGuia = parseXmltv(trozos(url), guardaPasado(c, 2), Date.now(), conGuia(c))
      .then(({ byId, byName }) => (guia = { url, byId, byName, loadedAt: Date.now() }))
      .catch(() => {
        falloGuia = Date.now();
        return guia;
      })
      .finally(() => (cargandoGuia = null));
  }
  // La caducada se sigue enseñando mientras llega la nueva, que puede tardar minutos.
  return misma ?? cargandoGuia;
}

async function serieDe(serie: Channel) {
  const hit = capitulos.get(serie.id);
  if (hit) return hit;
  const r = await xtreamSeries(fuenteEfectiva(fuente()), serie.seriesId!, getText);
  capitulos.set(serie.id, r);
  return r;
}

async function episodiosDe(serie: Channel): Promise<Episode[]> {
  if (serie.episodes) return serie.episodes;
  if (!serie.seriesId) return [];
  return (await serieDe(serie)).episodes;
}

async function fichaDeCanal(ch: Channel): Promise<Ficha> {
  if (ch.section === 'series' && ch.seriesId) return (await serieDe(ch)).ficha;
  if (ch.section !== 'movie' || !ch.vodId) return { ...FICHA_VACIA };
  const hit = fichas.get(ch.id);
  if (hit) return hit;
  const f = await xtreamVodInfo(fuenteEfectiva(fuente()), ch.vodId, getText);
  fichas.set(ch.id, f);
  return f;
}

// ---------- Las mismas rutas que el servidor, resueltas aquí ----------

class Fallo extends Error {}

async function ruta(method: string, path: string, body: any): Promise<unknown> {
  const [p, qs] = path.split('?');
  const q: Record<string, string> = {};
  new URLSearchParams(qs || '').forEach((v, k) => (q[k] = v));
  const parts = p.split('/').slice(2).map(decodeURIComponent); // ['channels'] o ['series', '5']

  // En la app no hay cuentas: el aparato es de quien lo tiene en casa.
  if (parts[0] === 'session') return { authRequired: false, admin: true, ...resumenListas(listas()) };
  if (parts[0] === 'login' || parts[0] === 'logout') return { ok: true };
  if (parts[0] === 'users') throw new Fallo('En la app de la tele no hay cuentas de usuario.');

  if (parts[0] === 'settings' && parts[1] === 'source') {
    if (method === 'GET') return fuentes();
    return cambiarA(guardarEnListas(listas(), body ?? {}), 'No se han guardado los cambios');
  }
  if (parts[0] === 'settings' && parts[1] === 'lista') {
    if (method !== 'DELETE') return cambiarA(usarEnListas(listas(), String((body && body.id) ?? '')), 'No se ha cambiado de lista');
    guardarListas(quitarDeListas(listas(), q.id ?? ''));
    return fuentes();
  }

  if (parts[0] === 'refresh') {
    const c = await lista(true);
    guia = null;
    void laGuia(c);
    return { total: c.channels.length };
  }

  if (parts[0] === 'categories') {
    const c = await lista();
    const section = sectionOf(q.section);
    return { total: c.totals[section], totals: c.totals, categories: c.categories[section], loadedAt: c.loadedAt };
  }

  if (parts[0] === 'channels') return findChannels(await lista(), q);

  if (parts[0] === 'ids') return { ids: idsNuevos(await lista(), q.viejos ?? '') };

  if (parts[0] === 'epg') {
    const c = await lista().catch(() => null);
    const g = c && (await laGuia(c));
    const out: Record<string, unknown> = {};
    if (!c || !g) return { available: false, guide: out };
    const limit = Math.min(500, Math.max(1, Number(q.limit) || 2));
    const desde = Math.min(Date.now(), Number(q.desde) || Date.now());
    for (const id of (q.ids ?? '').split(',').filter(Boolean).slice(0, 500)) {
      const ch = c.byId.get(id);
      const list = ch && ch.section === 'live' ? upcoming(g, ch, limit, ch.archivo ? desde : undefined) : [];
      if (list.length) out[id] = list;
    }
    return { available: true, guide: out };
  }

  if (parts[0] === 'series' && parts.length === 2) {
    const s = (await lista()).byId.get(parts[1]);
    if (!s || s.section !== 'series') throw new Fallo('Serie no encontrada');
    try {
      return { episodes: (await episodiosDe(s)).map(({ url: _u, ...pub }) => pub) };
    } catch {
      throw new Fallo('No se pudieron cargar los capítulos de esta serie');
    }
  }

  if (parts[0] === 'ficha' && parts.length === 2) {
    const ch = (await lista()).byId.get(parts[1]);
    if (!ch || ch.section === 'live') throw new Fallo('Película o serie no encontrada');
    try {
      return { ficha: await fichaDeCanal(ch) };
    } catch {
      throw new Fallo('El proveedor no ha dado los datos de esta película o serie. Inténtalo más tarde.');
    }
  }

  if (parts[0] === 'conexiones') {
    const s = fuenteEfectiva(fuente());
    const c = s.kind === 'xtream' && s.host ? connectionsOf(parseJson(await getText(xtreamApi(s, '')).catch(() => ''))) : null;
    return { full: c !== null && c.active >= c.max, active: c?.active ?? null, max: c?.max ?? null };
  }

  // Voces y subtítulos los elige el reproductor de Android desde su propio menú.
  if (parts[parts.length - 1] === 'audio') return { available: false, tracks: [], duration: 0 };

  throw new Fallo('Esta opción no está disponible en la app de la tele.');
}

/** Hace en el propio aparato lo que en la web hace el servidor. Mismas respuestas, mismos errores. */
export async function llamadaLocal<T>(path: string, init?: RequestInit): Promise<T> {
  const body = init && typeof init.body === 'string' ? JSON.parse(init.body) : undefined;
  return (await ruta((init && init.method) || 'GET', path, body)) as T;
}

// ---------- Reproductor de Android ----------

export interface Reproduccion {
  /** En directo, ▲▼ cambian de canal; en capítulos, al acabar uno empieza el siguiente. */
  live: boolean;
  start: number;
  /** Segundo por el que empezar el primero (seguir donde se dejó). */
  startAt: number;
  /** alt: el mismo canal pedido de otra forma (HLS), por si así no arranca. src y kind: para contarle al móvil qué se está viendo. */
  items: { id: string; name: string; url: string; hls: boolean; alt?: string; src?: string; kind?: string }[];
  /** En directo: posición en items del canal que se veía antes (◀ o la tecla de canal anterior vuelve a él). */
  anterior?: number;
  /** Temporizador para dormir: hora (ms) a la que parar el vídeo. */
  apagarEn?: number;
  /** Idioma de voz preferido ('es', 'en'…) y de subtítulos ('' sin subtítulos). */
  voz?: string;
  subtitulos?: string;
}

/** Lo que cuenta la app al volver del reproductor: lo último que se vio y por dónde se quedó. */
export interface Cierre {
  last: string;
  progress: { id: string; t: number; d: number; done: boolean }[];
  /** Temporizador para dormir: «apagado» (se paró solo), «cancelado» (se siguió viendo) o nada. */
  temporizador?: string;
  /** Se ha cerrado porque se abría otra cosa (desde «Ver en la tele» o con la ventanita en el móvil). */
  reemplazado?: boolean;
  /** Lo han parado desde el móvil que hace de mando. */
  parado?: boolean;
  /** Se ha tocado algo de Premium sin tenerlo: «tele» o «mini». */
  premium?: string;
  /** Se ha pedido seguir en esta tele (id y nombre). */
  tele?: string;
  teleNombre?: string;
  /** Voz o subtítulos elegidos en el reproductor (para las siguientes veces), si se cambiaron. */
  voz?: string;
  subtitulos?: string;
}

/** Dirección real de un canal, película o capítulo a partir de su dirección en la app. */
export async function direccion(src: string): Promise<{ url: string; hls: boolean; alt?: string } | null> {
  const c = await lista();
  const m = src.match(/^\/api\/(stream|archivo|series)\/([^/?]+)(?:\/([^/?]+))?/);
  if (!m) return null;
  const ch = c.byId.get(decodeURIComponent(m[2]));
  if (!ch) return null;
  if (m[1] === 'archivo') {
    const q: Record<string, string> = {};
    new URLSearchParams(src.split('?')[1] || '').forEach((v, k) => (q[k] = v));
    const h = horasArchivo(ch, q);
    if (!h) return null;
    const url = urlArchivo(ch, h.desde, h.hasta);
    const alt = urlArchivo(ch, h.desde, h.hasta, true);
    return { url, hls: kindOf(url) === 'hls', ...(alt !== url ? { alt } : {}) };
  }
  if (m[1] === 'stream') {
    if (ch.section === 'series') return null;
    return ch.kind === 'mpegts' && ch.hlsUrl ? { url: ch.url, hls: false, alt: ch.hlsUrl } : { url: ch.url, hls: ch.kind === 'hls' };
  }
  const ep = (await episodiosDe(ch).catch(() => [])).find((e) => e.id === decodeURIComponent(m[3] ?? ''));
  return ep ? { url: ep.url, hls: ep.kind === 'hls' } : null;
}

/** Lo ya emparejado entre listas: «número|nombre» → lo mismo en la lista de aquí (null si no está). */
const parejas = new Map<string, Media | null>();
let parejasDe: Catalog | null = null;

/**
 * Lo que manda otro aparato, en la lista de este. Cada uno tiene la suya: el número puede ser de otra
 * cosa si el proveedor es distinto, así que también tiene que cuadrar el nombre. null si no está.
 */
export async function enMiLista(m: Media): Promise<Media | null> {
  const c = await lista();
  if (parejasDe !== c) {
    parejas.clear();
    parejasDe = c;
  }
  const k = `${m.id}|${m.name}`;
  const ya = parejas.get(k);
  if (ya !== undefined) return ya;
  const p = m.src.match(/^\/api\/(stream|archivo|series)\/([^/?]+)/);
  if (!p) return null;
  const mio = c.byId.get(decodeURIComponent(p[2]));
  let r: Media | null = null;
  if (p[1] === 'archivo') {
    // Lo ya emitido lleva el nombre del programa: solo vale si el canal es el mismo.
    r = mio ? m : null;
  } else if (p[1] === 'stream') {
    const vale = (x: Channel) => x.section === (m.live ? 'live' : 'movie') && x.name === m.name;
    const ch = mio && vale(mio) ? mio : c.channels.find(vale);
    if (ch) r = ch === mio ? m : { ...m, id: ch.id, kind: ch.kind, src: `/api/stream/${ch.id}` };
  } else {
    const vale = (x: Channel) => x.section === 'series' && m.name.indexOf(`${x.name} · `) === 0;
    const serie = mio && vale(mio) ? mio : c.channels.find(vale);
    if (serie) {
      const eps = await episodiosDe(serie);
      const n = m.name.slice(serie.name.length).match(/^ · [TS](\d+) E(\d+)/);
      const ep = eps.find((e) => m.id === `${serie.id}/${e.id}`) || (n && eps.find((e) => Number(e.season) === Number(n[1]) && Number(e.episode) === Number(n[2])));
      if (ep) r = { ...m, id: `${serie.id}/${ep.id}`, kind: ep.kind, src: `/api/series/${serie.id}/${ep.id}` };
    }
  }
  if (parejas.size > 500) parejas.clear();
  parejas.set(k, r);
  return r;
}

export function reproducir(r: Reproduccion) {
  window.IPTVNativo?.reproducir(JSON.stringify(r));
}

/** El canal que se ve en pequeño al lado de la lista (en la tele). */
export type EnPequeno = Reproduccion['items'][number] & { voz: string; subtitulos: string };

/** ¿Puede la app poner un canal en pequeño al lado de la lista? */
export const hayPantallita = nativo && typeof window.IPTVNativo!.pantallita === 'function';

export function pantallita(c: EnPequeno | null) {
  window.IPTVNativo?.pantallita?.(c ? JSON.stringify(c) : '');
}

/** Dónde va, en partes de la pantalla (de 0 a 1). tapada: hay algo de la página encima. */
export function sitioPantallita(s: { x: number; y: number; w: number; h: number; tapada: boolean }) {
  window.IPTVNativo?.sitioPantallita?.(JSON.stringify(s));
}

/** Avisa cuando se cierra el reproductor de Android. */
export function alCerrar(fn: (c: Cierre) => void) {
  window.iptvNativoCerrado = (json: string) => {
    const c = parseJson(json);
    if (c && typeof c.last === 'string') {
      fn({
        last: c.last,
        progress: Array.isArray(c.progress) ? c.progress : [],
        temporizador: typeof c.temporizador === 'string' ? c.temporizador : '',
        reemplazado: c.reemplazado === true,
        parado: c.parado === true,
        premium: typeof c.premium === 'string' ? c.premium : '',
        tele: typeof c.tele === 'string' ? c.tele : '',
        teleNombre: typeof c.teleNombre === 'string' ? c.teleNombre : '',
        voz: typeof c.voz === 'string' ? c.voz : undefined,
        subtitulos: typeof c.subtitulos === 'string' ? c.subtitulos : undefined,
      });
    }
  };
  return () => {
    window.iptvNativoCerrado = undefined;
  };
}

/**
 * Botón "atrás" del mando: Android no se lo pasa a la página, así que la app pregunta aquí.
 * Cierra un diálogo abierto o hace lo mismo que la tecla Escape; en el inicio sale de la app.
 */
export function iniciarAtras() {
  window.iptvAtras = () => {
    // La de encima, que es la que tiene el foco (tv.ts, dialogoAbierto).
    const a = document.activeElement;
    const dialog = ((a && a.closest('dialog[open]')) || document.querySelector('dialog[open]')) as HTMLDialogElement | null;
    if (dialog) {
      dialog.close();
      return true;
    }
    // El aviso de que empieza un programa se cierra lo primero, también en el inicio.
    const cerrar = document.querySelector('.aviso-cerrar') as HTMLElement | null;
    if (cerrar) {
      cerrar.click();
      return true;
    }
    // En el inicio, «atrás» sale de la app.
    if (document.querySelector('[data-salir]')) return false;
    const target = document.activeElement || document.body;
    target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    return true;
  };
}

// ---------- Versiones nuevas de la app ----------

export type Actualizacion =
  | { estado: 'disponible'; version: string }
  | { estado: 'descargando' }
  | { estado: 'error'; mensaje: string };

const leerActualizacion = (json: string | undefined): Actualizacion | null => {
  const a = json ? parseJson(json) : null;
  return a && (a.estado === 'disponible' || a.estado === 'descargando' || a.estado === 'error') ? a : null;
};

type Busqueda = 'buscando' | 'al-dia' | 'sin-respuesta';
const oyentes: ((a: Actualizacion | null, b: Busqueda | null) => void)[] = [];

function oir(fn: (typeof oyentes)[number]) {
  oyentes.push(fn);
  window.iptvActualizacion = (json: string) => {
    const e = (parseJson(json) || {}).estado;
    const b: Busqueda | null = e === 'buscando' || e === 'al-dia' || e === 'sin-respuesta' ? e : null;
    oyentes.slice().forEach((o) => o(leerActualizacion(json), b));
  };
  return () => {
    oyentes.splice(oyentes.indexOf(fn), 1);
  };
}

/** Lo que se sabe ahora y, después, cada cambio (la app mira en GitHub al abrirse y al volver a ella). */
export function alActualizacion(fn: (a: Actualizacion | null) => void) {
  const puente = window.IPTVNativo;
  if (!puente || typeof puente.actualizacion !== 'function') return () => {};
  fn(leerActualizacion(puente.actualizacion()));
  // Lo que se busca a mano se cuenta en Ajustes: el aviso del inicio se queda como estaba.
  return oir((a, b) => !b && fn(a));
}

/** Versión instalada de la app, o vacío si no lo dice. */
export function versionApp(): string {
  const p = window.IPTVNativo;
  return p && typeof p.version === 'function' ? p.version() : '';
}

/** «Buscar versión nueva» de Ajustes: cuenta cómo va. */
export const alBuscar = (fn: (a: Actualizacion | null, b: Busqueda | null) => void) => oir(fn);
export function buscarActualizacion() {
  window.IPTVNativo?.buscarActualizacion?.();
}

/** Copia de seguridad en la app: la guarda o la lee Android en la carpeta Descargas. */
export function copiaNativa(): { guardar(nombre: string, texto: string): { donde?: string; error?: string }; leer(): { texto?: string; error?: string } } | null {
  const puente = window.IPTVNativo;
  if (!puente || typeof puente.guardarCopia !== 'function' || typeof puente.leerCopia !== 'function') return null;
  const json = (s: string) => parseJson(s) || { error: t('La app no ha respondido. Vuelve a intentarlo.') };
  return {
    guardar: (nombre, texto) => json(puente.guardarCopia!(nombre, texto)),
    leer: () => json(puente.leerCopia!()),
  };
}

/** Pasa a Android los avisos de programas pendientes. */
export function avisosNativos(l: { id: string; canal: string; titulo: string; start: number }[]) {
  const p = window.IPTVNativo;
  if (p && typeof p.avisos === 'function') p.avisos(JSON.stringify(l));
}

/** Llama a «ver» con el canal de un aviso de Android (también si la app se ha abierto desde él) y a «avisado» cuando avisa. */
export function alAviso(ver: (id: string) => void, avisado: (id: string) => void) {
  const p = window.IPTVNativo;
  if (!p || typeof p.avisoPendiente !== 'function') return () => {};
  window.iptvAviso = ver;
  window.iptvAvisado = avisado;
  const id = p.avisoPendiente();
  if (id) ver(id);
  return () => {
    window.iptvAviso = undefined;
    window.iptvAvisado = undefined;
  };
}

/** Le dice a Android en qué idioma poner sus textos. */
export function avisarIdioma() {
  const p = window.IPTVNativo;
  if (p && typeof p.idioma === 'function') p.idioma(idiomaApp());
}

export function actualizar() {
  window.IPTVNativo?.actualizar?.();
}
