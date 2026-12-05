import { Readable } from 'node:stream';
import { createGunzip } from 'node:zlib';
import { config } from './config.js';
import { getCatalog, type Channel } from './source.js';

/** Un programa de la guía, tal y como se envía al navegador (horas en milisegundos). */
export interface Programme {
  start: number;
  stop: number;
  title: string;
  desc: string;
}

interface Guide {
  url: string;
  /** Programas por identificador de canal de la guía (en minúsculas), ordenados por hora. */
  byId: Map<string, Programme[]>;
  /** Nombre normalizado del canal → identificador, para listas que no traen tvg-id. */
  byName: Map<string, string>;
  loadedAt: number;
}

// Solo se guarda lo que interesa ver: desde un poco antes de ahora hasta dos días después.
const KEEP_BEFORE = 2 * 3_600_000;
const KEEP_AFTER = 48 * 3_600_000;
const RETRY_MS = 10 * 60_000;

let guide: Guide | null = null;
let loading: Promise<Guide> | null = null;
let failed: { url: string; at: number } | null = null;

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function text(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) => {
      if (e[0] !== '#') return ENTITIES[e.toLowerCase()] ?? m;
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
    })
    .trim();
}

const attr = (tag: string, name: string) =>
  text(tag.match(new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`))?.[1] ?? tag.match(new RegExp(`\\b${name}\\s*=\\s*'([^']*)'`))?.[1] ?? '');

const child = (body: string, name: string) =>
  text(body.match(new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`))?.[1] ?? '');

/** Hora XMLTV ("20261205190000 +0100") a milisegundos. Sin zona se entiende UTC. */
export function parseXmltvTime(s: string): number {
  const m = s.trim().match(/^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)?\s*(?:([+-])(\d\d):?(\d\d))?/);
  if (!m) return NaN;
  const utc = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] ?? 0));
  const offset = m[7] ? (m[7] === '-' ? -1 : 1) * (+m[8] * 60 + +m[9]) * 60_000 : 0;
  return utc - offset;
}

/** Nombre de canal comparable: sin tildes, mayúsculas, signos ni coletillas de calidad. */
export function normalizeName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\b(fhd|uhd|hd|sd|4k|1080p?|720p?)\b/g, '')
    .replace(/[^a-z0-9]/g, '');
}

/** Lee un XMLTV por trozos para no cargar en memoria guías de cientos de megas. */
export async function parseXmltv(chunks: AsyncIterable<string>, now = Date.now()) {
  const byId = new Map<string, Programme[]>();
  const byName = new Map<string, string>();
  const from = now - KEEP_BEFORE;
  const to = now + KEEP_AFTER;
  let buf = '';

  const consume = (part: string) => {
    for (const m of part.matchAll(/<channel\b([^>]*)>([\s\S]*?)<\/channel>/g)) {
      const id = attr(m[1], 'id').toLowerCase();
      if (!id) continue;
      for (const d of m[2].matchAll(/<display-name\b[^>]*>([\s\S]*?)<\/display-name>/g)) {
        const key = normalizeName(text(d[1]));
        if (key && !byName.has(key)) byName.set(key, id);
      }
    }
    for (const m of part.matchAll(/<programme\b([^>]*)>([\s\S]*?)<\/programme>/g)) {
      const start = parseXmltvTime(attr(m[1], 'start'));
      const stop = parseXmltvTime(attr(m[1], 'stop'));
      const id = attr(m[1], 'channel').toLowerCase();
      if (!id || !(stop > from) || !(start < to) || !(stop > start)) continue;
      const list = byId.get(id) ?? [];
      list.push({ start, stop, title: child(m[2], 'title') || 'Sin título', desc: child(m[2], 'desc') });
      byId.set(id, list);
    }
  };

  for await (const chunk of chunks) {
    buf += chunk;
    const cut = Math.max(buf.lastIndexOf('</programme>'), buf.lastIndexOf('</channel>'));
    if (cut < 0) {
      // Cabecera muy larga o archivo que no es XMLTV: no se acumula sin límite.
      if (buf.length > 4_000_000) buf = buf.slice(-100_000);
      continue;
    }
    const end = buf.indexOf('>', cut) + 1;
    consume(buf.slice(0, end));
    buf = buf.slice(end);
  }
  consume(buf);

  for (const list of byId.values()) list.sort((a, b) => a.start - b.start);
  return { byId, byName };
}

async function* download(url: string): AsyncIterable<string> {
  const res = await fetch(url, {
    headers: { 'user-agent': 'VLC/3.0.20 LibVLC/3.0.20' },
    signal: AbortSignal.timeout(5 * 60_000),
  });
  if (!res.ok || !res.body) throw new Error(`El proveedor respondió ${res.status} al pedir la guía`);
  const it = Readable.fromWeb(res.body as any)[Symbol.asyncIterator]();
  const first = await it.next();
  if (first.done) return;
  const rest = Readable.from(
    (async function* () {
      yield first.value as Buffer;
      for (let r = await it.next(); !r.done; r = await it.next()) yield r.value as Buffer;
    })(),
  );
  // Muchas guías vienen comprimidas (.xml.gz) aunque el servidor no lo diga.
  const head = first.value as Buffer;
  const gz = head[0] === 0x1f && head[1] === 0x8b;
  const stream = gz ? rest.pipe(createGunzip()) : rest;
  stream.setEncoding('utf8');
  yield* stream as AsyncIterable<string>;
}

async function load(url: string): Promise<Guide> {
  const { byId, byName } = await parseXmltv(download(url));
  return { url, byId, byName, loadedAt: Date.now() };
}

/** Guía cacheada. Devuelve null si no hay guía configurada o no se ha podido descargar. */
export async function getGuide(force = false): Promise<Guide | null> {
  const url = (await getCatalog()).epgUrl;
  if (!url) return null;
  const now = Date.now();
  const stale = !guide || guide.url !== url || now - guide.loadedAt > config.refreshHours * 3_600_000;
  if (!force && !stale) return guide;
  if (!force && failed && failed.url === url && now - failed.at < RETRY_MS) return guide;
  loading ??= load(url)
    .then((g) => {
      failed = null;
      return (guide = g);
    })
    .finally(() => (loading = null));
  try {
    return await loading;
  } catch (err) {
    failed = { url, at: Date.now() };
    console.error(`No se pudo descargar la guía de programación: ${(err as Error).message}`);
    // Si falla una recarga, se sigue con la guía anterior.
    return guide && guide.url === url ? guide : null;
  }
}

/** Programas que aún no han terminado de un canal, empezando por el que se emite ahora. */
export function upcoming(g: Guide, ch: Channel, limit: number, now = Date.now()): Programme[] {
  const id = (ch.epgId ?? '').toLowerCase();
  const list = (id && g.byId.get(id)) || g.byId.get(g.byName.get(normalizeName(ch.name)) ?? '') || [];
  const out: Programme[] = [];
  for (const p of list) {
    if (p.stop <= now) continue;
    out.push(p);
    if (out.length >= limit) break;
  }
  return out;
}
