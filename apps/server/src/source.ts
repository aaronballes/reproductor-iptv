import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { config } from './config.js';
import { UA } from './proxy.js';
import {
  connectionsOf,
  fuenteEfectiva,
  leerTexto,
  loadCatalog,
  parseJson,
  publicSource as toPublic,
  SourceError,
  xtreamApi,
  xtreamSeries,
  xtreamVodInfo,
  FICHA_VACIA,
  type Catalog,
  type Ficha,
  type Channel,
  type Episode,
  type PublicSource,
  type Source,
} from './catalogo.js';

import {
  activaDe,
  guardarEnListas,
  listasDe,
  listasPublicas,
  quitarDeListas,
  resumenListas,
  usarEnListas,
  type Listas,
} from './listas.js';

export { SECTIONS, SourceError, type Channel, type Episode, type Section } from './catalogo.js';

let catalog: Catalog | null = null;
let loading: Promise<Catalog> | null = null;
// Sube cada vez que cambia la fuente: una carga que empezó con la fuente anterior se descarta.
let generation = 0;

// ---------- Fuente: la guardada desde la app manda sobre la de .env ----------

// La que se usa va también en fuente.json, como siempre; listas.json las lleva todas.
const sourceFile = join(config.dataDir, 'fuente.json');
const listasFile = join(config.dataDir, 'listas.json');
let guardadas: Listas | null = null;

const fromEnv = (): Source => {
  const { host, user, pass } = config.xtream;
  return host && user && pass
    ? { kind: 'xtream', host, user, pass, m3u: '' }
    : { kind: 'm3u', host: '', user: '', pass: '', m3u: config.m3uUrl };
};

const listas = (): Listas => guardadas ?? listasDe(null, fromEnv());

export const currentSource = (): Source => activaDe(listas())?.fuente ?? fromEnv();

export async function loadSourceSettings() {
  const leer = async (f: string) => {
    try {
      return JSON.parse(await readFile(f, 'utf8'));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
      return null;
    }
  };
  const fuente: Source | null = await leer(sourceFile);
  const todas = await leer(listasFile);
  if (fuente || todas) guardadas = listasDe(todas, fuente ?? fromEnv());
}

export const publicSource = (): PublicSource => toPublic(currentSource());
export const publicListas = () => listasPublicas(listas());
export const listaEnUso = () => resumenListas(listas());

async function escribir(l: Listas) {
  await mkdir(config.dataDir, { recursive: true });
  const poner = async (f: string, v: unknown) => {
    await writeFile(`${f}.tmp`, JSON.stringify(v, null, 2), { mode: 0o600 });
    await rename(`${f}.tmp`, f);
  };
  await poner(listasFile, l);
  await poner(sourceFile, activaDe(l)!.fuente);
  guardadas = l;
}

/** Pasa a usar esas listas. Antes prueba a descargar la activa: si falla, no cambia nada. */
async function cambiarA(l: Listas, fallo: string): Promise<{ total: number }> {
  let fresh: Catalog;
  try {
    fresh = await load(activaDe(l)!.fuente, l.activa);
  } catch (err) {
    throw new SourceError(`${fallo}: ${(err as Error).message}`);
  }
  await escribir(l);
  generation++;
  loading = null;
  catalog = fresh;
  return { total: fresh.channels.length };
}

export const usarLista = (id: string) => cambiarA(usarEnListas(listas(), id), 'No se ha cambiado de lista');

export const quitarLista = (id: string) => escribir(quitarDeListas(listas(), id));

/**
 * Cambia la fuente desde la app. Antes de guardarla se prueba a descargar la lista:
 * si falla, se queda la anterior y se explica por qué.
 */
export const setSource = (input: Record<string, unknown>) =>
  cambiarA(guardarEnListas(listas(), input), 'No se han guardado los cambios');

async function getText(url: string): Promise<string> {
  let res: Response;
  try {
    res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(60_000) });
  } catch {
    throw new Error('No se ha podido conectar con el proveedor. Revisa la dirección del servidor y tu conexión.');
  }
  if (!res.ok) throw new Error(`El proveedor ha respondido con un error (${res.status}). Revisa los datos o inténtalo más tarde.`);
  return leerTexto(await res.arrayBuffer());
}

/**
 * Conexiones de la cuenta: cuántas hay abiertas ahora y cuántas permite el proveedor.
 * Solo lo dice Xtream; con una lista M3U no se puede saber (null).
 */
export async function accountConnections(): Promise<{ active: number; max: number } | null> {
  const src = fuenteEfectiva(currentSource());
  if (src.kind !== 'xtream' || !src.host) return null;
  try {
    const res = await fetch(xtreamApi(src, ''), { headers: UA, signal: AbortSignal.timeout(8_000) });
    return connectionsOf(res.ok ? parseJson(await res.text()) : null);
  } catch {
    return null;
  }
}

async function load(source: Source, lista: string): Promise<Catalog> {
  const c = await loadCatalog(source, getText, lista);
  episodeCache.clear();
  fichaCache.clear();
  return { ...c, epgUrl: config.epgUrl || c.epgUrl };
}

/** Si falla una recarga, lo que se espera para volver a intentarlo mientras se sirve la lista anterior. */
const REINTENTO_MS = 2 * 60_000;
let falloEn = 0;

/** Lista cacheada. La caducada se sigue sirviendo mientras se renueva por detrás: puede tardar mucho. */
export async function getCatalog(force = false): Promise<Catalog> {
  if (force || !catalog) return recargar();
  const ahora = Date.now();
  if (ahora - catalog.loadedAt > config.refreshHours * 3_600_000 && ahora - falloEn > REINTENTO_MS) {
    recargar().catch(() => (falloEn = Date.now()));
  }
  return catalog;
}

function recargar(): Promise<Catalog> {
  if (!loading) {
    const gen = generation;
    const p: Promise<Catalog> = load(currentSource(), listas().activa)
      .then((c) => (gen === generation ? (catalog = c) : catalog ?? c))
      .finally(() => {
        if (loading === p) loading = null;
      });
    loading = p;
  }
  return loading;
}

// Capítulos (y ficha) de series de Xtream ya pedidos, para no preguntar al proveedor en cada capítulo.
const episodeCache = new Map<string, { at: number; episodes: Episode[]; ficha: Ficha }>();
const EPISODES_TTL = 60 * 60_000;
// Fichas de películas de Xtream ya pedidas.
const fichaCache = new Map<string, { at: number; ficha: Ficha }>();

async function seriesInfo(series: Channel) {
  const hit = episodeCache.get(series.id);
  if (hit && Date.now() - hit.at < EPISODES_TTL) return hit;
  const r = { at: Date.now(), ...(await xtreamSeries(fuenteEfectiva(currentSource()), series.seriesId!, getText)) };
  episodeCache.set(series.id, r);
  return r;
}

/** Capítulos de una serie, ordenados por temporada y número. */
export async function getEpisodes(series: Channel): Promise<Episode[]> {
  if (series.episodes) return series.episodes;
  if (!series.seriesId) return [];
  return (await seriesInfo(series)).episodes;
}

/** Ficha de una película o serie (sinopsis, año, carátula…). Con una lista M3U no hay: vacía. */
export async function getFicha(ch: Channel): Promise<Ficha> {
  if (ch.section === 'series' && ch.seriesId) return (await seriesInfo(ch)).ficha;
  if (ch.section !== 'movie' || !ch.vodId) return { ...FICHA_VACIA };
  const hit = fichaCache.get(ch.id);
  if (hit && Date.now() - hit.at < EPISODES_TTL) return hit.ficha;
  const ficha = await xtreamVodInfo(fuenteEfectiva(currentSource()), ch.vodId, getText);
  fichaCache.set(ch.id, { at: Date.now(), ficha });
  return ficha;
}
