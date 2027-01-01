import { Readable } from 'node:stream';
import { createGunzip } from 'node:zlib';
import { conGuia, guardaPasado, type Catalog } from './catalogo.js';
import { config } from './config.js';
import { sinDirecciones, UA } from './proxy.js';
import { getCatalog } from './source.js';
import { parseXmltv, type Guide } from './xmltv.js';

export { upcoming, type Programme } from './xmltv.js';

const RETRY_MS = 10 * 60_000;

let guide: Guide | null = null;
/** Lista para la que se leyó: solo se guardan sus canales. */
let guideFor: Catalog | null = null;
let loading: Promise<Guide | null> | null = null;
let failed: { url: string; at: number } | null = null;

async function* download(url: string): AsyncIterable<string> {
  const res = await fetch(url, {
    headers: UA,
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

async function load(url: string, c: Catalog): Promise<Guide> {
  const { byId, byName } = await parseXmltv(download(url), guardaPasado(c), Date.now(), conGuia(c));
  return { url, byId, byName, loadedAt: Date.now() };
}

/** Guía cacheada. Devuelve null si no hay guía configurada o no se ha podido descargar. */
export async function getGuide(force = false): Promise<Guide | null> {
  const c = await getCatalog();
  const url = c.epgUrl;
  if (!url) return null;
  const now = Date.now();
  const misma = guide && guide.url === url ? guide : null;
  const stale = !misma || guideFor !== c || now - misma.loadedAt > config.refreshHours * 3_600_000;
  if (!force && !stale) return guide;
  if (!force && failed && failed.url === url && now - failed.at < RETRY_MS) return misma;
  loading ??= load(url, c)
    .then((g) => {
      failed = null;
      guideFor = c;
      return (guide = g);
    })
    .catch((err) => {
      failed = { url, at: Date.now() };
      console.error(`No se pudo descargar la guía de programación: ${sinDirecciones(String(err?.cause ?? err))}`);
      // Si falla una recarga, se sigue con la guía anterior.
      return guide && guide.url === url ? guide : null;
    })
    .finally(() => (loading = null));
  // La caducada se sigue enseñando mientras llega la nueva, que puede tardar minutos.
  return misma && !force ? misma : loading;
}

