/**
 * Lectura de guías XMLTV sin nada propio de Node: la usan el servidor y la app de Fire TV.
 */

/** Un programa de la guía, tal y como se envía al navegador (horas en milisegundos). */
export interface Programme {
  start: number;
  stop: number;
  title: string;
  desc: string;
}

export interface Guide {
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

/**
 * Copia suelta de un texto. Un trozo de otro texto lo mantiene entero en memoria: sin esto, guardar
 * los títulos sería guardar la guía completa.
 */
const suelto = (s: string): string => (s.length > 12 ? JSON.parse(JSON.stringify(s)) : s);

/**
 * Lee un XMLTV por trozos para no cargar en memoria guías de cientos de megas. De los canales que
 * guardan lo ya emitido (pasado) se conservan también los programas de esos días. Con «mios», solo se
 * guarda lo de esos canales: muchas guías traen miles que no están en la lista.
 */
export async function parseXmltv(
  chunks: AsyncIterable<string>,
  pasado: { dias: number; canales: { epgId?: string; name: string }[] } = { dias: 0, canales: [] },
  now = Date.now(),
  mios?: { epgId?: string; name: string }[],
) {
  const byId = new Map<string, Programme[]>();
  const byName = new Map<string, string>();
  const from = now - KEEP_BEFORE;
  const fromPasado = Math.min(from, now - pasado.dias * 24 * 3_600_000);
  const conPasado = new Set<string>();
  const nombres = new Set<string>();
  for (const ch of pasado.canales) {
    if (ch.epgId) conPasado.add(ch.epgId.toLowerCase());
    nombres.add(normalizeName(ch.name));
  }
  const misIds = new Set<string>();
  const misNombres = new Set<string>();
  for (const ch of mios ?? []) {
    if (ch.epgId) misIds.add(ch.epgId.toLowerCase());
    misNombres.add(normalizeName(ch.name));
  }
  /** Canales de la guía ya vistos que no son de la lista. De los que aún no han salido no se sabe. */
  const ajenos = new Set<string>();
  const to = now + KEEP_AFTER;
  let buf = '';

  const consume = (part: string) => {
    for (const m of part.matchAll(/<channel\b([^>]*)>([\s\S]*?)<\/channel>/g)) {
      const id = suelto(attr(m[1], 'id').toLowerCase());
      if (!id) continue;
      let mio = misIds.has(id);
      for (const d of m[2].matchAll(/<display-name\b[^>]*>([\s\S]*?)<\/display-name>/g)) {
        const key = normalizeName(text(d[1]));
        if (key && !byName.has(key)) byName.set(key, id);
        if (key && nombres.has(key)) conPasado.add(id);
        if (key && misNombres.has(key)) mio = true;
      }
      if (mio) misIds.add(id);
      else if (mios) ajenos.add(id);
    }
    for (const m of part.matchAll(/<programme\b([^>]*)>([\s\S]*?)<\/programme>/g)) {
      const id = attr(m[1], 'channel').toLowerCase();
      if (ajenos.has(id) && !misIds.has(id)) continue;
      const start = parseXmltvTime(attr(m[1], 'start'));
      const stop = parseXmltvTime(attr(m[1], 'stop'));
      if (!id || !(stop > (conPasado.has(id) ? fromPasado : from)) || !(start < to) || !(stop > start)) continue;
      const list = byId.get(id) ?? [];
      list.push({ start, stop, title: suelto(child(m[2], 'title')) || 'Sin título', desc: suelto(child(m[2], 'desc')) });
      if (list.length === 1) byId.set(suelto(id), list);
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

  // Los que venían antes que su canal (o sin él) y han resultado no ser de la lista.
  if (mios) byId.forEach((_l, id) => misIds.has(id) || byId.delete(id));
  for (const list of byId.values()) list.sort((a, b) => a.start - b.start);
  return { byId, byName };
}

/**
 * Programas de un canal que no habían terminado a la hora dada: con la de ahora, el que se emite y
 * los siguientes; con una anterior, también los ya emitidos.
 */
export function upcoming(g: Guide, ch: { epgId?: string; name: string }, limit: number, now = Date.now()): Programme[] {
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
