import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { config } from './config.js';

/** Datos del proveedor. Llevan credenciales: solo viven en el servidor. */
export interface Source {
  kind: 'xtream' | 'm3u';
  host: string;
  user: string;
  pass: string;
  m3u: string;
}

/** Lo que puede ver el administrador en la pantalla de ajustes: nunca la contraseña. */
export interface PublicSource {
  kind: Source['kind'] | '';
  host: string;
  user: string;
  hasPass: boolean;
  /** Solo el principio de la dirección M3U: el resto suele llevar usuario y contraseña. */
  m3uSite: string;
  hasM3u: boolean;
}

export class SourceError extends Error {}

/** Canales en directo, películas y series. */
export type Section = 'live' | 'movie' | 'series';
export const SECTIONS: Section[] = ['live', 'movie', 'series'];

/** hls y mpegts se reproducen con sus librerías; file es un vídeo normal (mp4, mkv…) con saltos. */
export type Kind = 'hls' | 'mpegts' | 'file';

export interface Episode {
  id: string;
  name: string;
  season: number;
  episode: number;
  kind: Kind;
  /** URL real del proveedor. Contiene credenciales: nunca se envía al navegador. */
  url: string;
}

export interface Channel {
  id: string;
  name: string;
  logo: string;
  category: string;
  section: Section;
  kind: Kind;
  /** URL real del proveedor. Contiene credenciales: nunca se envía al navegador. Vacía en series. */
  url: string;
  /** Identificador del canal en la guía de programación (tvg-id o epg_channel_id). */
  epgId?: string;
  /** Directo de Xtream en HLS, para navegadores que no pueden con MPEG-TS (iPhone). */
  hlsUrl?: string;
  /** Series de Xtream: los capítulos se piden al abrirla. */
  seriesId?: string;
  /** Series de una lista M3U: los capítulos vienen ya en la lista. */
  episodes?: Episode[];
}

type Item = Omit<Channel, 'id'>;

interface Catalog {
  channels: Channel[];
  byId: Map<string, Channel>;
  categories: Record<Section, { name: string; count: number }[]>;
  totals: Record<Section, number>;
  /** Dirección de la guía XMLTV. Puede llevar credenciales: nunca se envía al navegador. */
  epgUrl: string;
  loadedAt: number;
}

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

const isConfigured = (s: Source) => (s.kind === 'xtream' ? Boolean(s.host && s.user && s.pass) : Boolean(s.m3u));

export async function loadSourceSettings() {
  try {
    saved = JSON.parse(await readFile(sourceFile, 'utf8'));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
  }
}

export function publicSource(): PublicSource {
  const s = currentSource();
  if (!isConfigured(s)) return { kind: '', host: '', user: '', hasPass: false, m3uSite: '', hasM3u: false };
  let m3uSite = '';
  try {
    if (s.m3u) m3uSite = new URL(s.m3u).origin;
  } catch {}
  return {
    kind: s.kind,
    host: s.kind === 'xtream' ? s.host : '',
    user: s.kind === 'xtream' ? s.user : '',
    hasPass: s.kind === 'xtream' && Boolean(s.pass),
    m3uSite: s.kind === 'm3u' ? m3uSite : '',
    hasM3u: s.kind === 'm3u' && Boolean(s.m3u),
  };
}

const isUrl = (v: string) => /^https?:\/\/[^\s/]+/i.test(v);

/**
 * Cambia la fuente desde la app. Antes de guardarla se prueba a descargar la lista:
 * si falla, se queda la anterior y se explica por qué.
 * Un campo secreto que llega vacío conserva el valor que ya había.
 */
export async function setSource(input: Record<string, unknown>): Promise<{ total: number }> {
  const text = (k: string) => String(input[k] ?? '').trim();
  const prev = currentSource();
  let next: Source;
  if (text('kind') === 'xtream') {
    const host = text('host').replace(/\/+$/, '');
    const user = text('user');
    const pass = text('pass') || (prev.kind === 'xtream' ? prev.pass : '');
    if (!isUrl(host)) throw new SourceError('La dirección del servidor tiene que empezar por http:// o https://');
    if (!user) throw new SourceError('Falta el usuario del proveedor');
    if (!pass) throw new SourceError('Falta la contraseña del proveedor');
    next = { kind: 'xtream', host, user, pass, m3u: '' };
  } else if (text('kind') === 'm3u') {
    const m3u = text('m3u') || (prev.kind === 'm3u' ? prev.m3u : '');
    if (!isUrl(m3u)) throw new SourceError('La dirección de la lista tiene que empezar por http:// o https://');
    next = { kind: 'm3u', host: '', user: '', pass: '', m3u };
  } else {
    throw new SourceError('Elige el tipo de proveedor: servidor con usuario o lista M3U');
  }
  if (text('host').length > 500 || text('user').length > 200 || text('pass').length > 200 || text('m3u').length > 2000) {
    throw new SourceError('Alguno de los datos es demasiado largo');
  }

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

const VIDEO_FILE = /\.(mp4|mkv|avi|mov|m4v|webm|wmv|flv|mpg|mpeg)($|\?)/i;

export const kindOf = (url: string): Kind =>
  /\.m3u8?($|\?)/i.test(url) ? 'hls' : VIDEO_FILE.test(url) ? 'file' : 'mpegts';

// "Nombre S01E02", "Nombre S1 E2" o "Nombre - 1x02".
const EPISODE = /^(.*?)[\s._-]*(?:S(\d{1,2})\s*E(\d{1,3})|\b(\d{1,2})x(\d{1,3}))\b\s*[-:]?\s*(.*)$/i;

export function parseM3u(text: string): Item[] {
  const out: Item[] = [];
  const series = new Map<string, Item>();
  let pending: { name: string; logo: string; category: string; epgId: string } | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith('#EXTINF')) {
      const attr = (k: string) => line.match(new RegExp(`${k}="([^"]*)"`))?.[1] ?? '';
      const comma = line.lastIndexOf(',');
      pending = {
        name: (comma >= 0 ? line.slice(comma + 1).trim() : '') || attr('tvg-name') || 'Sin nombre',
        logo: attr('tvg-logo'),
        category: attr('group-title') || 'Sin categoría',
        epgId: attr('tvg-id'),
      };
    } else if (line && !line.startsWith('#') && pending) {
      const kind = kindOf(line);
      const ep = /\/series\//i.test(line) || kind === 'file' ? pending.name.match(EPISODE) : null;
      if (ep) {
        // Los capítulos de una misma serie se agrupan por nombre y categoría.
        const title = ep[1].trim() || pending.name;
        const key = `${pending.category}\n${title.toLowerCase()}`;
        let s = series.get(key);
        if (!s) {
          s = { name: title, logo: pending.logo, category: pending.category, section: 'series', kind: 'file', url: '', episodes: [] };
          series.set(key, s);
          out.push(s);
        }
        const season = Number(ep[2] ?? ep[4]);
        const episode = Number(ep[3] ?? ep[5]);
        s.episodes!.push({
          id: String(s.episodes!.length + 1),
          name: ep[6].trim() || `Capítulo ${episode}`,
          season,
          episode,
          kind,
          url: line,
        });
      } else {
        const section: Section = /\/movie\//i.test(line) || kind === 'file' ? 'movie' : 'live';
        const { epgId, ...rest } = pending;
        out.push(section === 'live' ? { ...pending, section, url: line, kind } : { ...rest, section, url: line, kind });
      }
      pending = null;
    }
  }
  for (const s of series.values()) {
    s.episodes!.sort((a, b) => a.season - b.season || a.episode - b.episode);
  }
  return out;
}

/** Guía que anuncia la cabecera de la lista: #EXTM3U url-tvg="…" (o x-tvg-url). */
export function m3uGuideUrl(text: string): string {
  const head = text.slice(0, 4096).split(/\r?\n/).find((l) => l.trim().startsWith('#EXTM3U')) ?? '';
  const url = head.match(/(?:url-tvg|x-tvg-url)="([^"]*)"/)?.[1] ?? '';
  // Algunas listas ponen varias guías separadas por comas: se usa la primera.
  return url.split(',')[0].trim();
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

const parseJson = (t: string) => {
  try {
    return JSON.parse(t);
  } catch {
    return null;
  }
};

const xtreamApi = ({ host, user, pass }: Source, action: string) =>
  `${host}/player_api.php?username=${encodeURIComponent(user)}&password=${encodeURIComponent(pass)}${action ? `&action=${action}` : ''}`;

const xtreamFile = ({ host, user, pass }: Source, type: 'live' | 'movie' | 'series', id: unknown, ext: string) =>
  `${host}/${type}/${encodeURIComponent(user)}/${encodeURIComponent(pass)}/${encodeURIComponent(String(id))}.${ext}`;

const extOf = (v: unknown) => (/^[a-z0-9]{2,5}$/i.test(String(v ?? '')) ? String(v) : 'mp4');

async function xtreamList(src: Source, catAction: string, listAction: string, required: boolean) {
  try {
    const [cats, list] = await Promise.all([
      getText(xtreamApi(src, catAction)).then(parseJson),
      getText(xtreamApi(src, listAction)).then(parseJson),
    ]);
    if (!Array.isArray(cats) || !Array.isArray(list)) {
      throw new Error('El proveedor no ha aceptado el usuario o la contraseña. Revísalos.');
    }
    const catName = new Map<string, string>(
      cats.map((c: any) => [String(c.category_id), String(c.category_name)]),
    );
    return list.map((s: any) => ({ s, category: catName.get(String(s.category_id)) ?? 'Sin categoría' }));
  } catch (err) {
    // Si el proveedor no ofrece películas o series, los canales siguen funcionando.
    if (required) throw err;
    return [];
  }
}

/**
 * Formato de los directos de Xtream. Se prefiere MPEG-TS: es una sola conexión continua, como
 * en VLC. Con HLS el reproductor vuelve a pedir la lista cada pocos segundos y muchos
 * proveedores con límite de una conexión lo toman como una conexión nueva y la rechazan.
 */
async function xtreamLiveExt(src: Source): Promise<'ts' | 'm3u8'> {
  const info = await getText(xtreamApi(src, '')).then(parseJson).catch(() => null);
  const formats = info?.user_info?.allowed_output_formats;
  return !Array.isArray(formats) || formats.map(String).includes('ts') ? 'ts' : 'm3u8';
}

/**
 * Conexiones de la cuenta: cuántas hay abiertas ahora y cuántas permite el proveedor.
 * Solo lo dice Xtream; con una lista M3U no se puede saber (null).
 */
export async function accountConnections(): Promise<{ active: number; max: number } | null> {
  const src = currentSource();
  if (src.kind !== 'xtream' || !src.host) return null;
  try {
    const res = await fetch(xtreamApi(src, ''), { signal: AbortSignal.timeout(8_000) });
    const info = res.ok ? parseJson(await res.text()) : null;
    const u = info?.user_info;
    const active = Number(u?.active_cons);
    const max = Number(u?.max_connections);
    if (!Number.isFinite(active) || !Number.isFinite(max) || max <= 0) return null;
    return { active, max };
  } catch {
    return null;
  }
}

async function loadXtream(src: Source): Promise<Item[]> {
  const [live, movies, series, ext] = await Promise.all([
    xtreamList(src, 'get_live_categories', 'get_live_streams', true),
    xtreamList(src, 'get_vod_categories', 'get_vod_streams', false),
    xtreamList(src, 'get_series_categories', 'get_series', false),
    xtreamLiveExt(src),
  ]);
  return [
    ...live.map(({ s, category }) => ({
      name: String(s.name ?? 'Sin nombre'),
      logo: String(s.stream_icon ?? ''),
      category,
      section: 'live' as const,
      kind: ext === 'ts' ? ('mpegts' as const) : ('hls' as const),
      url: xtreamFile(src, 'live', s.stream_id, ext),
      epgId: String(s.epg_channel_id ?? ''),
      hlsUrl: xtreamFile(src, 'live', s.stream_id, 'm3u8'),
    })),
    ...movies.map(({ s, category }) => {
      const url = xtreamFile(src, 'movie', s.stream_id, extOf(s.container_extension));
      return {
        name: String(s.name ?? 'Sin nombre'),
        logo: String(s.stream_icon ?? ''),
        category,
        section: 'movie' as const,
        kind: kindOf(url),
        url,
      };
    }),
    ...series.map(({ s, category }) => ({
      name: String(s.name ?? 'Sin nombre'),
      logo: String(s.cover ?? ''),
      category,
      section: 'series' as const,
      kind: 'file' as const,
      url: '',
      seriesId: String(s.series_id),
    })),
  ];
}

async function load(source: Source): Promise<Catalog> {
  if (!isConfigured(source)) {
    throw new Error('Todavía no hay proveedor configurado. El administrador puede añadirlo en el botón "Proveedor".');
  }
  let items: Item[];
  let epgUrl = '';
  if (source.kind === 'xtream') {
    items = await loadXtream(source);
    const { host, user, pass } = source;
    epgUrl = `${host}/xmltv.php?username=${encodeURIComponent(user)}&password=${encodeURIComponent(pass)}`;
  } else {
    const text = await getText(source.m3u);
    items = parseM3u(text);
    epgUrl = m3uGuideUrl(text);
    if (items.length === 0) throw new Error('La dirección no contiene una lista de canales válida. Revísala.');
  }

  const channels = items.map((c, i) => ({ ...c, id: String(i + 1) }));
  const categories = { live: [], movie: [], series: [] } as Catalog['categories'];
  const totals = { live: 0, movie: 0, series: 0 };
  const counts = new Map<string, { name: string; count: number }>();
  for (const c of channels) {
    totals[c.section]++;
    const key = `${c.section}\n${c.category}`;
    let cat = counts.get(key);
    if (!cat) {
      cat = { name: c.category, count: 0 };
      counts.set(key, cat);
      categories[c.section].push(cat);
    }
    cat.count++;
  }
  episodeCache.clear();
  return {
    channels,
    byId: new Map(channels.map((c) => [c.id, c])),
    categories,
    totals,
    epgUrl: config.epgUrl || epgUrl,
    loadedAt: Date.now(),
  };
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

// Capítulos de series de Xtream ya pedidos, para no preguntar al proveedor en cada capítulo.
const episodeCache = new Map<string, { at: number; episodes: Episode[] }>();
const EPISODES_TTL = 60 * 60_000;

/** Capítulos de una serie, ordenados por temporada y número. */
export async function getEpisodes(series: Channel): Promise<Episode[]> {
  if (series.episodes) return series.episodes;
  if (!series.seriesId) return [];
  const hit = episodeCache.get(series.id);
  if (hit && Date.now() - hit.at < EPISODES_TTL) return hit.episodes;

  const src = currentSource();
  const info = parseJson(
    await getText(`${xtreamApi(src, 'get_series_info')}&series_id=${encodeURIComponent(series.seriesId)}`),
  );
  // Según el proveedor, "episodes" es un objeto por temporada o una lista.
  const groups: any[] = info && info.episodes ? Object.values(info.episodes) : [];
  const episodes: Episode[] = [];
  for (const group of groups) {
    for (const e of Array.isArray(group) ? group : [group]) {
      if (!e || e.id === undefined) continue;
      const url = xtreamFile(src, 'series', e.id, extOf(e.container_extension));
      const episode = Number(e.episode_num) || episodes.length + 1;
      episodes.push({
        id: String(e.id),
        name: String(e.title || `Capítulo ${episode}`),
        season: Number(e.season) || 1,
        episode,
        kind: kindOf(url),
        url,
      });
    }
  }
  episodes.sort((a, b) => a.season - b.season || a.episode - b.episode);
  episodeCache.set(series.id, { at: Date.now(), episodes });
  return episodes;
}
