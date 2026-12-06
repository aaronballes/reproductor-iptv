import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { config } from './config.js';
import {
  connectionsOf,
  fuenteEfectiva,
  loadCatalog,
  parseJson,
  publicSource as toPublic,
  readSourceInput,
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

export { SECTIONS, SourceError, type Channel, type Episode, type Section } from './catalogo.js';

let catalog: Catalog | null = null;
let loading: Promise<Catalog> | null = null;
// Sube cada vez que cambia la fuente: una carga que empezó con la fuente anterior se descarta.
let generation = 0;

// ---------- Fuente: la guardada desde la app manda sobre la de .env ----------

const sourceFile = join(config.dataDir, 'fuente.json');
let saved: Source | null = null;

const fromEnv = (): Source => {
  const { host, user, pass } = config.xtream;
  return host && user && pass
    ? { kind: 'xtream', host, user, pass, m3u: '' }
    : { kind: 'm3u', host: '', user: '', pass: '', m3u: config.m3uUrl };
};

export const currentSource = (): Source => saved ?? fromEnv();

export async function loadSourceSettings() {
  try {
    saved = JSON.parse(await readFile(sourceFile, 'utf8'));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
  }
}

export const publicSource = (): PublicSource => toPublic(currentSource());

/**
 * Cambia la fuente desde la app. Antes de guardarla se prueba a descargar la lista:
 * si falla, se queda la anterior y se explica por qué.
 */
export async function setSource(input: Record<string, unknown>): Promise<{ total: number }> {
  const next = readSourceInput(input, currentSource());
  let fresh: Catalog;
  try {
    fresh = await load(next);
  } catch (err) {
    throw new SourceError(`No se han guardado los cambios: ${(err as Error).message}`);
  }
  await mkdir(config.dataDir, { recursive: true });
  const tmp = `${sourceFile}.tmp`;
  await writeFile(tmp, JSON.stringify(next, null, 2), { mode: 0o600 });
  await rename(tmp, sourceFile);
  saved = next;
  generation++;
  loading = null;
  catalog = fresh;
  return { total: fresh.channels.length };
}

async function getText(url: string): Promise<string> {
  let res: Response;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  } catch {
    throw new Error('No se ha podido conectar con el proveedor. Revisa la dirección del servidor y tu conexión.');
  }
  if (!res.ok) throw new Error(`El proveedor ha respondido con un error (${res.status}). Revisa los datos o inténtalo más tarde.`);
  return res.text();
}

/**
 * Conexiones de la cuenta: cuántas hay abiertas ahora y cuántas permite el proveedor.
 * Solo lo dice Xtream; con una lista M3U no se puede saber (null).
 */
export async function accountConnections(): Promise<{ active: number; max: number } | null> {
  const src = fuenteEfectiva(currentSource());
  if (src.kind !== 'xtream' || !src.host) return null;
  try {
    const res = await fetch(xtreamApi(src, ''), { signal: AbortSignal.timeout(8_000) });
    return connectionsOf(res.ok ? parseJson(await res.text()) : null);
  } catch {
    return null;
  }
}

async function load(source: Source): Promise<Catalog> {
  const c = await loadCatalog(source, getText);
  episodeCache.clear();
  fichaCache.clear();
  return { ...c, epgUrl: config.epgUrl || c.epgUrl };
}

export async function getCatalog(force = false): Promise<Catalog> {
  const stale = !catalog || Date.now() - catalog.loadedAt > config.refreshHours * 3_600_000;
  if (!force && !stale) return catalog!;
  if (!loading) {
    const gen = generation;
    const p: Promise<Catalog> = load(currentSource())
      .then((c) => (gen === generation ? (catalog = c) : catalog ?? c))
      .finally(() => {
        if (loading === p) loading = null;
      });
    loading = p;
  }
  try {
    return await loading;
  } catch (err) {
    // Si falla una recarga, se sigue sirviendo la lista anterior.
    if (catalog && !force) return catalog;
    throw err;
  }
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
