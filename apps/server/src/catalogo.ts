/**
 * Lectura de la lista del proveedor (M3U o Xtream Codes) sin nada propio de Node.
 * La usan el servidor y la app de Fire TV, que lleva la misma lógica dentro y habla
 * directamente con el proveedor. Quien la usa le da su forma de descargar texto.
 */

/** Datos del proveedor. Llevan credenciales: solo viven en el servidor (o en el propio aparato). */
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
  /** Películas de Xtream: la ficha (sinopsis, año…) se pide al abrirla. */
  vodId?: string;
  /** Series de una lista M3U: los capítulos vienen ya en la lista. */
  episodes?: Episode[];
  /** Películas y series de Xtream: cuándo las añadió el proveedor (segundos desde 1970). */
  added?: number;
  /** Películas y series de Xtream: valoración sobre 10, si la dan. */
  rating?: number;
  /** Directos cuyo proveedor guarda lo ya emitido: durante cuántos días. */
  archivo?: number;
  /** Dirección de lo ya emitido, con huecos para la hora (ver urlArchivo). Lleva credenciales. */
  plantilla?: string;
}

/** Lo que se enseña de un canal: sin direcciones ni datos internos. */
export type PublicChannel = Pick<Channel, 'id' | 'name' | 'logo' | 'category' | 'section' | 'kind' | 'added' | 'rating' | 'archivo'>;

/** clave: cómo reconoce el proveedor ese canal, película o serie (sale de ahí su id). */
type Item = Omit<Channel, 'id'> & { clave?: string };

/** Busca por id. También entiende los números de versiones anteriores (la posición en la lista). */
export interface Buscador {
  get(id: string): Channel | undefined;
}

/** Una categoría del proveedor. logos: algunas carátulas de lo que tiene (solo películas y series). */
export interface Categoria {
  name: string;
  count: number;
  logos?: string[];
}

/** Se dan de sobra porque muchas direcciones de imagen ya no existen. */
const LOGOS_POR_CATEGORIA = 8;

export interface Catalog {
  channels: Channel[];
  byId: Buscador;
  categories: Record<Section, Categoria[]>;
  totals: Record<Section, number>;
  /** Dirección de la guía XMLTV. Puede llevar credenciales: nunca se envía al navegador. */
  epgUrl: string;
  loadedAt: number;
}

/** Descarga una dirección y devuelve el texto, o lanza un error con un mensaje para el usuario. */
export type GetText = (url: string) => Promise<string>;

/**
 * Texto de lo que manda el proveedor. Casi todo viene en UTF-8, pero aún hay listas .m3u en la
 * codificación antigua de Windows (Latin-1): leídas como UTF-8, las eñes y tildes salen como «\ufffd».
 */
export function leerTexto(datos: ArrayBuffer): string {
  const s = new TextDecoder('utf-8').decode(datos);
  const malas = s.split('\ufffd').length - 1;
  // Una letra suelta estropeada en una lista que sí es UTF-8 no cuenta.
  if (!malas || malas < (s.match(/[\u0080-\ufffc]/g) || []).length) return s;
  return new TextDecoder('windows-1252').decode(datos);
}

export const NO_SOURCE =
  'Todavía no hay proveedor configurado. Añádelo en el botón "Enlace" del inicio.';

export const isConfigured = (s: Source) =>
  s.kind === 'xtream' ? Boolean(s.host && s.user && s.pass) : Boolean(s.m3u);

export function publicSource(s: Source): PublicSource {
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

/** Mucha gente escribe la dirección sin http:// delante: se le pone. */
const conHttp = (v: string) => (v && !/^[a-z][a-z0-9+.-]*:\/\//i.test(v) ? `http://${v.replace(/^\/+/, '')}` : v);

/**
 * Los proveedores suelen dar un enlace con todo dentro (…/get.php?username=U&password=P o
 * …/player_api.php?…): de ahí salen el servidor, el usuario y la contraseña. null si no es de esos.
 */
export function partirEnlace(v: string): { host: string; user: string; pass: string } | null {
  try {
    const u = new URL(conHttp(v.trim()));
    const user = u.searchParams.get('username');
    const pass = u.searchParams.get('password');
    if (!/^https?:$/.test(u.protocol) || !user || !pass) return null;
    return { host: u.origin + u.pathname.replace(/\/[^/]*\.php$/i, '').replace(/\/+$/, ''), user, pass };
  } catch {
    return null;
  }
}

const isUrl = (v: string) => /^https?:\/\/[^\s/]+/i.test(v);

/**
 * Comprueba los datos que llegan del formulario "Enlace" y devuelve la fuente nueva.
 * Un campo secreto que llega vacío conserva el valor que ya había.
 */
export function readSourceInput(input: Record<string, unknown>, prev: Source): Source {
  const text = (k: string) => String(input[k] ?? '').trim();
  if (text('host').length > 500 || text('user').length > 200 || text('pass').length > 200 || text('m3u').length > 2000) {
    throw new SourceError('Alguno de los datos es demasiado largo');
  }
  if (text('kind') === 'xtream') {
    const enlace = partirEnlace(text('host'));
    const host = enlace ? enlace.host : conHttp(text('host')).replace(/\/+$/, '');
    const user = enlace ? enlace.user : text('user');
    const pass = (enlace ? enlace.pass : text('pass')) || (prev.kind === 'xtream' ? prev.pass : '');
    if (!isUrl(host)) throw new SourceError('La dirección del servidor no es válida. Escríbela como te la dio tu proveedor, por ejemplo http://ejemplo.com:8080');
    if (!user) throw new SourceError('Falta el usuario del proveedor');
    if (!pass) throw new SourceError('Falta la contraseña del proveedor');
    return { kind: 'xtream', host, user, pass, m3u: '' };
  }
  if (text('kind') === 'm3u') {
    const m3u = conHttp(text('m3u')) || (prev.kind === 'm3u' ? prev.m3u : '');
    if (!isUrl(m3u)) throw new SourceError('La dirección de la lista no es válida. Cópiala entera, como te la dio tu proveedor.');
    return { kind: 'm3u', host: '', user: '', pass: '', m3u };
  }
  throw new SourceError('Elige el tipo de proveedor: servidor con usuario o lista M3U');
}

const VIDEO_FILE = /\.(mp4|mkv|avi|mov|m4v|webm|wmv|flv|mpg|mpeg)($|\?)/i;

export const kindOf = (url: string): Kind =>
  /\.m3u8?($|\?)/i.test(url) ? 'hls' : VIDEO_FILE.test(url) ? 'file' : 'mpegts';

// "Nombre S01E02", "Nombre S1 E2" o "Nombre - 1x02".
const EPISODE = /^(.*?)[\s._-]*(?:S(\d{1,2})\s*E(\d{1,3})|\b(\d{1,2})x(\d{1,3}))\b\s*[-:]?\s*(.*)$/i;

// Lo que lleva cada canal antes del nombre: clave="valor".
const ATRIBUTO = /([\w-]+)="([^"]*)"/g;
const CONOCIDO = /^(tvg-|group-title$|catchup|timeshift$)/;

/**
 * Parte una línea #EXTINF en sus atributos y el nombre, que va detrás de la primera coma y puede llevar
 * más comas («Tres anuncios, en las afueras»). viejo: lo que se tomaba antes por nombre (desde la última
 * coma), si era otro: de él salió el id de los favoritos ya guardados.
 */
function partirExtinf(line: string): { attrs: Record<string, string>; name: string; viejo: string } {
  const attrs: Record<string, string> = {};
  let fin = 0;
  ATRIBUTO.lastIndex = 0;
  for (let m = ATRIBUTO.exec(line); m; m = ATRIBUTO.exec(line)) {
    // Detrás de una coma ya es el nombre, salvo que unas comillas mal puestas hayan descolocado la línea.
    if (!CONOCIDO.test(m[1]) && line.slice(fin, m.index).indexOf(',') >= 0) break;
    if (!(m[1] in attrs)) attrs[m[1]] = m[2];
    fin = ATRIBUTO.lastIndex;
  }
  const ultima = line.lastIndexOf(',');
  const coma = line.indexOf(',', fin);
  const viejo = ultima >= 0 ? line.slice(ultima + 1).trim() : '';
  const name = coma >= 0 ? line.slice(coma + 1).trim() : viejo;
  return { attrs, name, viejo: viejo && viejo !== name ? viejo : '' };
}

export function parseM3u(text: string): Item[] {
  const out: Item[] = [];
  const series = new Map<string, Item>();
  let pending: { name: string; logo: string; category: string; epgId: string } | null = null;
  let viejo = '';
  const claveDe = (section: Section, name: string) => `m${resumen(`${section}\n${pending!.category}\n${name}`)}`;
  let archivo: (url: string) => ReturnType<typeof archivoM3u> = () => undefined;
  // Lo que dice la cabecera vale para los canales que no digan otra cosa.
  const cabecera = text.slice(0, 4096).split(/\r?\n/).find((l) => l.trim().startsWith('#EXTM3U')) ?? '';
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith('#EXTINF')) {
      const linea = partirExtinf(line);
      const attr = (k: string) => linea.attrs[k] ?? '';
      viejo = linea.viejo;
      archivo = (url) => archivoM3u(url, (k) => attr(k) || (/^catchup/.test(k) ? cabecera.match(new RegExp(`${k}="([^"]*)"`))?.[1] ?? '' : ''));
      pending = {
        name: linea.name || attr('tvg-name') || 'Sin nombre',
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
          const epViejo = viejo.match(EPISODE);
          if (epViejo) s.clave = claveDe('series', epViejo[1].trim() || viejo);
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
        const item: Item = section === 'live' ? { ...pending, section, url: line, kind, ...archivo(line) } : { ...rest, section, url: line, kind };
        if (viejo) item.clave = claveDe(section, viejo);
        out.push(item);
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

export const parseJson = (t: string) => {
  try {
    return JSON.parse(t);
  } catch {
    return null;
  }
};

export const xtreamApi = ({ host, user, pass }: Source, action: string) =>
  `${host}/player_api.php?username=${encodeURIComponent(user)}&password=${encodeURIComponent(pass)}${action ? `&action=${action}` : ''}`;

const xtreamFile = ({ host, user, pass }: Source, type: 'live' | 'movie' | 'series', id: unknown, ext: string) =>
  `${host}/${type}/${encodeURIComponent(user)}/${encodeURIComponent(pass)}/${encodeURIComponent(String(id))}.${ext}`;

const extOf = (v: unknown) => (/^[a-z0-9]{2,5}$/i.test(String(v ?? '')) ? String(v) : 'mp4');

/** Lista de un panel. Algunos (PHP) la dan como objeto con números; lo que no sea un objeto se quita. */
function filas(v: any): any[] | null {
  const esObjeto = (x: unknown) => Boolean(x) && typeof x === 'object';
  if (Array.isArray(v)) return v.filter(esObjeto);
  // {user_info: …} no es una lista: es que no ha aceptado el usuario.
  const claves = esObjeto(v) ? Object.keys(v) : [];
  if (!claves.length || !claves.every((k) => /^\d+$/.test(k))) return null;
  return claves.map((k) => v[k]).filter(esObjeto);
}

async function xtreamList(src: Source, get: GetText, catAction: string, listAction: string, required: boolean) {
  try {
    const [cats, list] = await Promise.all([
      get(xtreamApi(src, catAction)).then(parseJson).then(filas),
      get(xtreamApi(src, listAction)).then(parseJson).then(filas),
    ]);
    if (!list) {
      throw new Error('El proveedor no ha aceptado el usuario o la contraseña. Revísalos.');
    }
    const catName = new Map<string, string>(
      (cats ?? []).map((c: any) => [String(c.category_id), String(c.category_name)]),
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
 * De la misma respuesta sale la zona horaria del servidor (desfase, en ms), para lo ya emitido.
 */
async function xtreamCuenta(src: Source, get: GetText): Promise<{ ext: 'ts' | 'm3u8'; desfase: number }> {
  const info = await get(xtreamApi(src, '')).then(parseJson).catch(() => null);
  const formats = info?.user_info?.allowed_output_formats;
  // Qué hora es para el servidor («2026-12-22 18:05:00») y qué hora es de verdad: su zona horaria.
  const s = info?.server_info;
  const m = String(s?.time_now ?? '').match(/^(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d)/);
  const real = Number(s?.timestamp_now) * 1000;
  const cuarto = 15 * 60_000;
  const desfase = m && real > 0 ? Math.round((Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) - real) / cuarto) * cuarto : 0;
  return { ext: !Array.isArray(formats) || formats.map(String).includes('ts') ? 'ts' : 'm3u8', desfase };
}

/** Conexiones abiertas y permitidas según la respuesta de player_api.php sin acción. */
export function connectionsOf(info: any): { active: number; max: number } | null {
  const u = info?.user_info;
  const active = Number(u?.active_cons);
  const max = Number(u?.max_connections);
  if (!Number.isFinite(active) || !Number.isFinite(max) || max <= 0) return null;
  return { active, max };
}

/** Fecha de alta que da Xtream (segundos, en número o texto), o undefined si no la da. */
const fecha = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : undefined;
};

/** Valoración sobre 10 (un decimal), o undefined si no la da o no tiene sentido. */
const nota = (s: any) => {
  const n = Number(s.rating) > 0 ? Number(s.rating) : Number(s.rating_5based) * 2;
  return n > 0 && n <= 10 ? Math.round(n * 10) / 10 : undefined;
};

async function loadXtream(src: Source, get: GetText): Promise<Item[]> {
  const [live, movies, series, { ext, desfase }] = await Promise.all([
    xtreamList(src, get, 'get_live_categories', 'get_live_streams', true),
    xtreamList(src, get, 'get_vod_categories', 'get_vod_streams', false),
    xtreamList(src, get, 'get_series_categories', 'get_series', false),
    xtreamCuenta(src, get),
  ]);
  return [
    ...live.map(({ s, category }) => ({
      clave: `c${s.stream_id}`,
      name: String(s.name ?? 'Sin nombre'),
      logo: String(s.stream_icon ?? ''),
      category,
      section: 'live' as const,
      kind: ext === 'ts' ? ('mpegts' as const) : ('hls' as const),
      url: xtreamFile(src, 'live', s.stream_id, ext),
      epgId: String(s.epg_channel_id ?? ''),
      hlsUrl: xtreamFile(src, 'live', s.stream_id, 'm3u8'),
      ...(Number(s.tv_archive) === 1
        ? {
            archivo: diasArchivo(s.tv_archive_duration),
            plantilla: plantillaXtream(
              `${src.host}/timeshift/${encodeURIComponent(src.user)}/${encodeURIComponent(src.pass)}`,
              encodeURIComponent(String(s.stream_id)),
              desfase,
            ),
          }
        : {}),
    })),
    ...movies.map(({ s, category }) => {
      const url = xtreamFile(src, 'movie', s.stream_id, extOf(s.container_extension));
      return {
        clave: `p${s.stream_id}`,
        name: String(s.name ?? 'Sin nombre'),
        logo: String(s.stream_icon ?? ''),
        category,
        section: 'movie' as const,
        kind: kindOf(url),
        url,
        added: fecha(s.added),
        rating: nota(s),
        vodId: String(s.stream_id),
      };
    }),
    ...series.map(({ s, category }) => ({
      clave: `s${s.series_id}`,
      name: String(s.name ?? 'Sin nombre'),
      logo: String(s.cover ?? ''),
      category,
      section: 'series' as const,
      kind: 'file' as const,
      url: '',
      seriesId: String(s.series_id),
      added: fecha(s.last_modified),
      rating: nota(s),
    })),
  ];
}

/**
 * Muchos enlaces M3U son de un panel Xtream (…/get.php?username=U&password=P). Esa lista suele
 * traer solo los canales en directo; con los mismos datos, la API del panel da también las
 * películas y las series.
 */
export function xtreamDeM3u(url: string): Source | null {
  try {
    const u = new URL(url);
    if (!/\/get\.php$/i.test(u.pathname)) return null;
    const user = u.searchParams.get('username');
    const pass = u.searchParams.get('password');
    if (!user || !pass) return null;
    return { kind: 'xtream', host: u.origin + u.pathname.replace(/\/get\.php$/i, ''), user, pass, m3u: url };
  } catch {
    return null;
  }
}

/** Con qué datos se habla con el proveedor: un M3U de un panel Xtream, por su API. */
export const fuenteEfectiva = (s: Source): Source => (s.kind === 'm3u' && xtreamDeM3u(s.m3u)) || s;

/** Resumen corto de un texto (no sirve para volver atrás): para dar un id a lo que no lo trae. */
export function resumen(s: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

/**
 * Pone a cada cosa un id que no cambia aunque el proveedor añada, quite o reordene: el número que
 * le da Xtream o, en una lista M3U, su nombre y su categoría. De él dependen los favoritos y
 * «Seguir viendo». Con varias listas, lleva detrás la suya (~lista). Empieza siempre por letra: solo cifras son los ids antiguos (la posición).
 */
function ponerIds(items: Item[], lista: string): Channel[] {
  const usados = new Set<string>();
  // Por dónde va la cuenta de cada repetido: hay listas con miles de entradas que se llaman igual.
  const siguiente = new Map<string, number>();
  const marca = lista ? `~${lista}` : '';
  return items.map(({ clave, ...c }) => {
    const base = clave && /^[a-z][A-Za-z0-9_-]+$/.test(clave) ? clave : `m${resumen(`${c.section}\n${c.category}\n${c.name}`)}`;
    let id = base;
    // El mismo canal repetido en otra categoría: se distingue por el nombre y la categoría.
    if (usados.has(id)) id = `${base}_${resumen(`${c.category}\n${c.name}`)}`;
    if (usados.has(id)) {
      let n = siguiente.get(base) ?? 2;
      while (usados.has(`${base}_${n}`)) n++;
      id = `${base}_${n}`;
      siguiente.set(base, n + 1);
    }
    usados.add(id);
    return { ...c, id: id + marca };
  });
}

function buscador(channels: Channel[]): Buscador {
  const porId = new Map(channels.map((c) => [c.id, c]));
  return { get: (id) => porId.get(id) ?? (/^\d+$/.test(id) ? channels[Number(id) - 1] : undefined) };
}

/** Qué es ahora cada id antiguo: para pasar lo que ya estaba guardado en un aparato. */
export function idsNuevos(c: Catalog, viejos: string): Record<string, { id: string; name: string }> {
  const out: Record<string, { id: string; name: string }> = {};
  for (const v of viejos.split(',').slice(0, 1000)) {
    const ch = /^\d+$/.test(v) ? c.byId.get(v) : undefined;
    if (ch) out[v] = { id: ch.id, name: ch.name };
  }
  return out;
}

/** Hasta cuántos días atrás se ofrece lo ya emitido, aunque el proveedor guarde más. */
export const MAX_ARCHIVO = 7;

const diasArchivo = (v: unknown) => {
  const n = Number(v);
  return n > 0 ? Math.min(MAX_ARCHIVO, Math.max(1, Math.floor(n))) : 1;
};

/** Dirección de lo ya emitido en un panel Xtream. El servidor quiere la hora en su zona ({xc:…}). */
const plantillaXtream = (base: string, id: string, desfase: number) =>
  `${base}/{minutos}/{xc:${desfase}}/${id}.ts`;

/**
 * Lo ya emitido en una lista M3U: catchup="default|append|shift|flussonic|xc" con catchup-source y
 * catchup-days en cada canal (o en la cabecera, para todos). undefined si no lo hay o no se entiende.
 */
export function archivoM3u(url: string, attr: (k: string) => string): { archivo: number; plantilla: string } | undefined {
  const modo = (attr('catchup') || attr('catchup-type')).toLowerCase();
  const fuente = attr('catchup-source');
  const dias = attr('catchup-days') || attr('tvg-rec') || attr('timeshift');
  if (dias === '0' || (!modo && !fuente && !attr('tvg-rec'))) return undefined;
  const archivo = diasArchivo(dias);
  const con = (extra: string) => `${url}${url.indexOf('?') >= 0 ? '&' : '?'}${extra}`;
  if (modo === 'append' && fuente) return { archivo, plantilla: /^[?&]/.test(fuente) && url.indexOf('?') >= 0 ? con(fuente.slice(1)) : url + fuente };
  if (fuente) return { archivo, plantilla: /^https?:/i.test(fuente) ? fuente : url + fuente };
  if (/^(flussonic|fs)/.test(modo)) {
    // …/canal/index.m3u8 → …/canal/index-HORA-DURACIÓN.m3u8 · …/canal/mpegts → …/canal/timeshift_abs-HORA.ts
    const hls = url.match(/^(.*)\.m3u8(\?.*)?$/i);
    const ts = url.match(/^(.*\/)mpegts(\?.*)?$/i);
    if (hls) return { archivo, plantilla: `${hls[1]}-{utc}-{duration}.m3u8${hls[2] || ''}` };
    if (ts) return { archivo, plantilla: `${ts[1]}timeshift_abs-{utc}.ts${ts[2] || ''}` };
    return undefined;
  }
  if (/^(xc|xtream|xstream)/.test(modo)) {
    const m = url.match(/^(https?:\/\/[^/]+)\/(?:live\/)?([^/]+)\/([^/]+)\/(\d+)(?:\.\w+)?$/i);
    return m ? { archivo, plantilla: plantillaXtream(`${m[1]}/timeshift/${m[2]}/${m[3]}`, m[4], 0) } : undefined;
  }
  return { archivo, plantilla: con('utc={utc}&lutc={lutc}') };
}

/**
 * Dirección de lo que un canal emitió entre dos horas (ms), o '' si el canal no lo guarda. hls: la
 * misma en HLS, para los navegadores que no pueden con MPEG-TS (solo en paneles Xtream).
 */
export function urlArchivo(ch: Channel, desde: number, hasta: number, hls = false): string {
  if (!ch.plantilla) return '';
  const dos = (n: number) => (n < 10 ? `0${n}` : String(n));
  const s = (ms: number) => String(Math.floor(ms / 1000));
  const dura = Math.max(60, Math.ceil((hasta - desde) / 1000));
  const d = new Date(desde);
  const valores: Record<string, string> = {
    utc: s(desde),
    start: s(desde),
    timestamp: s(desde),
    utcend: s(hasta),
    end: s(hasta),
    lutc: s(Date.now()),
    now: s(Date.now()),
    offset: s(Date.now() - desde),
    duration: String(dura),
    minutos: String(Math.ceil(dura / 60)),
    Y: String(d.getUTCFullYear()),
    m: dos(d.getUTCMonth() + 1),
    d: dos(d.getUTCDate()),
    H: dos(d.getUTCHours()),
    M: dos(d.getUTCMinutes()),
    S: dos(d.getUTCSeconds()),
  };
  const url = ch.plantilla.replace(/\$?\{(\w+)(?::([^}]*))?\}/g, (todo, k: string, extra?: string) => {
    if (k === 'xc') {
      const z = new Date(desde + Number(extra));
      return `${z.getUTCFullYear()}-${dos(z.getUTCMonth() + 1)}-${dos(z.getUTCDate())}:${dos(z.getUTCHours())}-${dos(z.getUTCMinutes())}`;
    }
    // {duration:60}: en minutos.
    if (k === 'duration' && Number(extra) > 0) return String(Math.ceil(dura / Number(extra)));
    return k in valores ? valores[k] : todo;
  });
  return hls && ch.plantilla.indexOf('{xc:') >= 0 ? url.replace(/\.ts$/, '.m3u8') : url;
}

/** Comprueba las horas pedidas: algo ya emitido (o a medias) de los días que guarda el canal. */
export function horasArchivo(ch: Channel | undefined, q: { desde?: string; hasta?: string; t?: string }): { desde: number; hasta: number } | null {
  if (!ch || !ch.archivo) return null;
  const desde = Number(q.desde) + (Number(q.t) || 0) * 1000;
  const hasta = Number(q.hasta);
  const ahora = Date.now();
  if (!(desde < hasta) || desde >= ahora || desde < ahora - (ch.archivo + 1) * 86_400_000 || hasta - desde > 86_400_000) return null;
  return { desde, hasta };
}

/** Canales con archivo: de ellos la guía guarda también lo ya emitido (xmltv.ts). */
export function guardaPasado(c: Catalog, maxDias = MAX_ARCHIVO): { dias: number; canales: { epgId?: string; name: string }[] } {
  const canales = c.channels.filter((ch) => ch.archivo);
  return { dias: Math.min(maxDias, canales.reduce((n, ch) => Math.max(n, ch.archivo!), 0)), canales };
}

/** Canales en directo: los únicos de los que interesa la guía (xmltv.ts). */
export const conGuia = (c: Catalog) => c.channels.filter((ch) => ch.section === 'live');

/** Descarga y ordena la lista completa del proveedor. */
export async function loadCatalog(source: Source, get: GetText, lista = ''): Promise<Catalog> {
  if (!isConfigured(source)) throw new Error(NO_SOURCE);
  const panel = source.kind === 'm3u' ? xtreamDeM3u(source.m3u) : null;
  if (panel) {
    try {
      return await loadCatalog(panel, get, lista);
    } catch {
      // Si el panel no deja usar su API, se lee la lista M3U tal cual.
    }
  }
  let items: Item[];
  let epgUrl = '';
  if (source.kind === 'xtream') {
    items = await loadXtream(source, get);
    const { host, user, pass } = source;
    epgUrl = `${host}/xmltv.php?username=${encodeURIComponent(user)}&password=${encodeURIComponent(pass)}`;
  } else {
    const text = await get(source.m3u);
    items = parseM3u(text);
    epgUrl = m3uGuideUrl(text);
    if (items.length === 0) throw new Error('La dirección no contiene una lista de canales válida. Revísala.');
  }

  const channels = ponerIds(items, lista);
  const categories = { live: [], movie: [], series: [] } as Catalog['categories'];
  const totals = { live: 0, movie: 0, series: 0 };
  const counts = new Map<string, Categoria>();
  for (const c of channels) {
    totals[c.section]++;
    const key = `${c.section}\n${c.category}`;
    let cat = counts.get(key);
    if (!cat) {
      cat = c.section === 'live' ? { name: c.category, count: 0 } : { name: c.category, count: 0, logos: [] };
      counts.set(key, cat);
      categories[c.section].push(cat);
    }
    cat.count++;
    if (cat.logos && c.logo && cat.logos.length < LOGOS_POR_CATEGORIA) cat.logos.push(c.logo);
  }
  return {
    channels,
    byId: buscador(channels),
    categories,
    totals,
    epgUrl,
    loadedAt: Date.now(),
  };
}

/** Ficha de una película o serie: lo que cuente el proveedor (vacío lo que no diga). */
export interface Ficha {
  /** Carátula (vertical) y fondo (horizontal): direcciones de imagen. */
  cover: string;
  backdrop: string;
  plot: string;
  year: string;
  /** Duración en minutos (en series, la de cada capítulo), o 0. */
  minutes: number;
  /** Valoración sobre 10, o 0. */
  rating: number;
  genre: string;
  director: string;
  cast: string;
}

export const FICHA_VACIA: Ficha = { cover: '', backdrop: '', plot: '', year: '', minutes: 0, rating: 0, genre: '', director: '', cast: '' };

const texto = (v: unknown, max = 1200) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim().slice(0, max) : '');

/**
 * Dirección de una imagen de la ficha. Las que llevan el usuario o la contraseña de la cuenta
 * no se usan: el navegador no debe verlas (regla 1).
 */
function imagen(v: unknown, src: Source): string {
  const url = Array.isArray(v) ? texto(v[0], 2000) : texto(v, 2000);
  if (!/^https?:\/\/[^\s"'<>]+$/i.test(url)) return '';
  const secretos = [src.user, src.pass].filter((x) => x && x.length > 2);
  return secretos.some((x) => url.indexOf(x) >= 0 || url.indexOf(encodeURIComponent(x)) >= 0) ? '' : url;
}

/** Lee el bloque "info" de get_vod_info o get_series_info, que cada proveedor rellena a su manera. */
export function fichaDe(info: any, src: Source): Ficha {
  if (!info || typeof info !== 'object') return { ...FICHA_VACIA };
  const fechaTxt = texto(info.releasedate || info.release_date || info.releaseDate || info.year || '');
  const year = (fechaTxt.match(/\b(19|20)\d{2}\b/) || [''])[0];
  let minutes = 0;
  const secs = Number(info.duration_secs);
  if (secs > 0) minutes = Math.round(secs / 60);
  else if (typeof info.duration === 'string' && /^\d{1,2}:\d{2}(:\d{2})?$/.test(info.duration)) {
    const [h, m] = info.duration.split(':').map(Number);
    minutes = h * 60 + m;
  } else if (Number(info.episode_run_time) > 0) minutes = Math.round(Number(info.episode_run_time));
  let rating = Number(info.rating);
  if (!(rating > 0) && Number(info.rating_5based) > 0) rating = Number(info.rating_5based) * 2;
  rating = rating > 0 && rating <= 10 ? Math.round(rating * 10) / 10 : 0;
  return {
    cover: imagen(info.cover_big || info.movie_image || info.cover, src),
    backdrop: imagen(info.backdrop_path, src),
    plot: texto(info.plot || info.description),
    year,
    minutes: minutes > 0 && minutes < 1000 ? minutes : 0,
    rating,
    genre: texto(info.genre, 200),
    director: texto(info.director, 200),
    cast: texto(info.cast || info.actors, 400),
  };
}

/** Ficha de una película de Xtream. */
export async function xtreamVodInfo(src: Source, vodId: string, get: GetText): Promise<Ficha> {
  const r = parseJson(await get(`${xtreamApi(src, 'get_vod_info')}&vod_id=${encodeURIComponent(vodId)}`));
  return fichaDe(r && r.info, src);
}

/** Capítulos de una serie de Xtream, ordenados por temporada y número. */
export async function xtreamEpisodes(src: Source, seriesId: string, get: GetText): Promise<Episode[]> {
  return (await xtreamSeries(src, seriesId, get)).episodes;
}

/** Capítulos y ficha de una serie de Xtream (vienen en la misma respuesta). */
export async function xtreamSeries(src: Source, seriesId: string, get: GetText): Promise<{ episodes: Episode[]; ficha: Ficha }> {
  const info = parseJson(await get(`${xtreamApi(src, 'get_series_info')}&series_id=${encodeURIComponent(seriesId)}`));
  // Según el proveedor, "episodes" es un objeto por temporada o una lista.
  const groups: any[] = info && info.episodes ? Object.keys(info.episodes).map((k) => info.episodes[k]) : [];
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
  return { episodes, ficha: fichaDe(info && info.info, src) };
}

export interface ChannelQuery {
  section?: string;
  category?: string;
  q?: string;
  ids?: string;
  offset?: string;
  limit?: string;
  /**
   * «nuevos»: solo lo que tiene fecha de alta, lo último que añadió el proveedor primero.
   * «fecha», «nombre» y «nota»: todo, ordenado (lo que no tiene fecha o nota, al final).
   */
  orden?: string;
  /** Control parental: categorías que no deben salir (lista JSON de nombres). */
  sin?: string;
}

export const sectionOf = (v?: string): Section => (SECTIONS.includes(v as Section) ? (v as Section) : 'live');

/** Busca en la lista como lo pide la pantalla principal (sección, categoría, texto, por números). */
/** Texto para buscar: sin mayúsculas ni tildes ("Película" encuentra "pelicula"). */
export const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

// El nombre preparado para buscar se calcula una sola vez por canal.
const folded = new WeakMap<object, string>();
const foldedName = (ch: { name: string }) => {
  let f = folded.get(ch);
  if (f === undefined) folded.set(ch, (f = fold(ch.name)));
  return f;
};

export function findChannels(c: Catalog, query: ChannelQuery): { total: number; items: PublicChannel[] } {
  const { category, ids } = query;
  const section = sectionOf(query.section);
  // Cada palabra tiene que aparecer en el nombre, en cualquier orden.
  const words = fold((query.q ?? '').trim()).split(/\s+/).filter(Boolean);
  const offset = Math.max(0, Number(query.offset) || 0);
  const limit = Math.min(500, Math.max(1, Number(query.limit) || 100));

  let list = c.channels.filter((ch) => ch.section === section);
  if (ids !== undefined) {
    const wanted = new Set(ids.split(',').map((id) => c.byId.get(id)?.id));
    list = list.filter((ch) => wanted.has(ch.id));
  }
  if (query.sin) {
    const nombres = parseJson(query.sin);
    if (Array.isArray(nombres)) {
      const fuera = new Set(nombres);
      list = list.filter((ch) => !fuera.has(ch.category));
    }
  }
  if (category) list = list.filter((ch) => ch.category === category);
  if (words.length) {
    list = list.filter((ch) => {
      const name = foldedName(ch);
      return words.every((w) => name.includes(w));
    });
  }
  if (query.orden === 'nuevos') list = list.filter((ch) => ch.added).sort((a, b) => b.added! - a.added!);
  else if (query.orden === 'fecha') list = list.slice().sort((a, b) => (b.added ?? 0) - (a.added ?? 0));
  else if (query.orden === 'nota') list = list.slice().sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0));
  else if (query.orden === 'nombre') {
    list = list.slice().sort((a, b) => (foldedName(a) < foldedName(b) ? -1 : foldedName(a) > foldedName(b) ? 1 : 0));
  }

  return {
    total: list.length,
    // La URL real no se enseña.
    items: list
      .slice(offset, offset + limit)
      .map(({ id, name, logo, category: cat, section: sec, kind, added, rating, archivo }) => ({
        id, name, logo, category: cat, section: sec, kind, ...(added ? { added } : {}), ...(rating ? { rating } : {}), ...(archivo ? { archivo } : {}),
      })),
  };
}
