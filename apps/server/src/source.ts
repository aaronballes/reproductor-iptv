import { config, usesXtream } from './config.js';

export interface Channel {
  id: string;
  name: string;
  logo: string;
  category: string;
  kind: 'hls' | 'mpegts';
  /** Identificador del canal en la guía de programación (tvg-id o epg_channel_id). */
  epgId: string;
  /** URL real del proveedor. Contiene credenciales: nunca se envía al navegador. */
  url: string;
}

interface Catalog {
  channels: Channel[];
  byId: Map<string, Channel>;
  categories: { name: string; count: number }[];
  /** Dirección de la guía XMLTV. Puede llevar credenciales: nunca se envía al navegador. */
  epgUrl: string;
  loadedAt: number;
}

let catalog: Catalog | null = null;
let loading: Promise<Catalog> | null = null;

const kindOf = (url: string): Channel['kind'] =>
  /\.m3u8?($|\?)/i.test(url) ? 'hls' : 'mpegts';

export function parseM3u(text: string): Omit<Channel, 'id'>[] {
  const out: Omit<Channel, 'id'>[] = [];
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
      out.push({ ...pending, url: line, kind: kindOf(line) });
      pending = null;
    }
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
  const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`El proveedor respondió ${res.status}`);
  return res.text();
}

async function loadXtream(): Promise<Omit<Channel, 'id'>[]> {
  const { host, user, pass } = config.xtream;
  const api = (action: string) =>
    `${host}/player_api.php?username=${encodeURIComponent(user)}&password=${encodeURIComponent(pass)}&action=${action}`;
  const [cats, streams] = await Promise.all([
    getText(api('get_live_categories')).then((t) => JSON.parse(t)),
    getText(api('get_live_streams')).then((t) => JSON.parse(t)),
  ]);
  if (!Array.isArray(cats) || !Array.isArray(streams)) {
    throw new Error('Respuesta inesperada del proveedor (¿credenciales incorrectas?)');
  }
  const catName = new Map<string, string>(
    cats.map((c: any) => [String(c.category_id), String(c.category_name)]),
  );
  return streams.map((s: any) => ({
    name: String(s.name ?? 'Sin nombre'),
    logo: String(s.stream_icon ?? ''),
    category: catName.get(String(s.category_id)) ?? 'Sin categoría',
    kind: 'hls' as const,
    epgId: String(s.epg_channel_id ?? ''),
    url: `${host}/live/${encodeURIComponent(user)}/${encodeURIComponent(pass)}/${s.stream_id}.m3u8`,
  }));
}

async function load(): Promise<Catalog> {
  let items: Omit<Channel, 'id'>[];
  let epgUrl = '';
  if (usesXtream()) {
    items = await loadXtream();
    const { host, user, pass } = config.xtream;
    epgUrl = `${host}/xmltv.php?username=${encodeURIComponent(user)}&password=${encodeURIComponent(pass)}`;
  } else if (config.m3uUrl) {
    const text = await getText(config.m3uUrl);
    items = parseM3u(text);
    epgUrl = m3uGuideUrl(text);
  } else throw new Error('No hay fuente configurada: rellena IPTV_M3U_URL o IPTV_XTREAM_* en .env');

  const channels = items.map((c, i) => ({ ...c, id: String(i + 1) }));
  const counts = new Map<string, number>();
  for (const c of channels) counts.set(c.category, (counts.get(c.category) ?? 0) + 1);
  return {
    channels,
    byId: new Map(channels.map((c) => [c.id, c])),
    categories: [...counts].map(([name, count]) => ({ name, count })),
    epgUrl: config.epgUrl || epgUrl,
    loadedAt: Date.now(),
  };
}

export async function getCatalog(force = false): Promise<Catalog> {
  const stale = !catalog || Date.now() - catalog.loadedAt > config.refreshHours * 3_600_000;
  if (!force && !stale) return catalog!;
  loading ??= load()
    .then((c) => (catalog = c))
    .finally(() => (loading = null));
  try {
    return await loading;
  } catch (err) {
    // Si falla una recarga, se sigue sirviendo la lista anterior.
    if (catalog && !force) return catalog;
    throw err;
  }
}
