import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { Readable } from 'node:stream';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { config } from './config.js';

const key = createHash('sha256').update(config.secret).digest();

/**
 * Las URLs del proveedor llevan usuario y contraseña, así que al navegador solo se le da
 * una versión cifrada. Al estar autenticada, tampoco sirve de proxy abierto.
 */
function seal(url: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([c.update(url, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64url');
}

export function unseal(token: string): string | null {
  try {
    const buf = Buffer.from(token, 'base64url');
    const d = createDecipheriv('aes-256-gcm', key, buf.subarray(0, 12));
    d.setAuthTag(buf.subarray(12, 28));
    return Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString('utf8');
  } catch {
    return null;
  }
}

/** Para el registro: las direcciones del proveedor llevan usuario y contraseña. */
export const sinDirecciones = (s: string) => s.replace(/[a-z][a-z0-9+.-]*:\/\/[^\n]*/gi, '(dirección)');

/** Llama a fn cuando el cliente se va o la respuesta termina; también si se ha ido ya, mientras se preparaba. */
export function alIrse(reply: FastifyReply, fn: () => void) {
  if (reply.raw.destroyed || reply.raw.closed || reply.raw.socket?.destroyed) fn();
  else reply.raw.on('close', fn);
}

const proxied = (url: string) => `/api/proxy?t=${seal(url)}`;

/** Reescribe un manifiesto HLS para que todo (variantes, segmentos, claves) pase por el proxy. */
export function rewriteManifest(text: string, baseUrl: string): string {
  const abs = (u: string) => {
    try {
      return proxied(new URL(u, baseUrl).toString());
    } catch {
      // Una dirección mal escrita: solo falla ese trozo.
      return proxied('');
    }
  };
  return text
    .split(/\r?\n/)
    .map((line) => {
      const t = line.trim();
      if (!t) return line;
      if (t.startsWith('#')) return line.replace(/URI="([^"]+)"/g, (_m, u) => `URI="${abs(u)}"`);
      return abs(t);
    })
    .join('\n');
}

/**
 * Sesiones HLS abiertas con el proveedor: dirección pedida → dirección a la que redirigió.
 * Al volver a pedir el canal (al reconectar, o desde otro dispositivo) se reutiliza la
 * sesión en vez de abrir otra, que un proveedor con límite de una conexión rechazaría.
 */
const sessions = new Map<string, string>();

export const UA = { 'user-agent': 'VLC/3.0.20 LibVLC/3.0.20' };

/** ¿Sigue viva la sesión? Se pide su lista y se descarta la respuesta. */
async function sessionAlive(url: string, signal: AbortSignal): Promise<boolean> {
  try {
    const res = await fetch(url, { headers: UA, signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]) });
    await res.body?.cancel();
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Último momento en que el proveedor rechazó un vídeo con un código de "demasiadas conexiones"
 * (429, 458 o 509 son los que usan los paneles IPTV). Sirve para avisar con listas M3U,
 * que no dicen cuántas conexiones tiene la cuenta.
 */
let lastBusy = 0;
export const recentlyBusy = () => Date.now() - lastBusy < 60_000;
const BUSY_CODES = new Set([429, 458, 509]);

/** Las listas HLS ocupan unos pocos KB: lo que pase de aquí es un vídeo que se anuncia como lista. */
const MAX_LISTA = 8_000_000;

/** La lista HLS entera, o null si es demasiado grande. */
async function leerLista(body: NonNullable<Response['body']>): Promise<string | null> {
  const trozos: Uint8Array[] = [];
  let total = 0;
  for await (const t of body as unknown as AsyncIterable<Uint8Array>) {
    if ((total += t.length) > MAX_LISTA) return null;
    trozos.push(t);
  }
  return Buffer.concat(trozos).toString('utf8');
}

export async function pipeUpstream(url: string, req: FastifyRequest, reply: FastifyReply) {
  const abort = new AbortController();
  // Al cerrar el navegador se corta la conexión con el proveedor (suele haber límite de conexiones).
  alIrse(reply, () => abort.abort());

  const remembered = sessions.get(url);
  if (remembered) {
    const alive = await sessionAlive(remembered, abort.signal);
    if (abort.signal.aborted) return reply.hijack();
    if (alive) {
      reply.header('cache-control', 'no-store');
      return reply.redirect(proxied(remembered));
    }
    sessions.delete(url);
  }

  const headers: Record<string, string> = { ...UA };
  if (req.headers.range) headers.range = req.headers.range;

  let res: Response;
  try {
    res = await fetch(url, { headers, signal: abort.signal, redirect: 'follow' });
  } catch (err) {
    if (abort.signal.aborted) return reply.hijack();
    // En el registro nunca va la dirección del proveedor: lleva usuario y contraseña.
    req.log.warn({ causa: (err as Error)?.cause ? String((err as Error).cause) : sinDirecciones(String(err)) }, 'No se pudo conectar con el proveedor');
    return reply.code(502).send({ error: 'No se pudo conectar con el proveedor' });
  }
  if (!res.ok || !res.body) {
    req.log.warn({ proveedor: res.status }, 'El proveedor ha respondido con error');
    if (BUSY_CODES.has(res.status)) lastBusy = Date.now();
    return reply.code(502).send({ error: `El proveedor respondió ${res.status}` });
  }

  // Si una lista trajera una página web en vez de un vídeo, que no pueda usar la app desde dentro.
  reply.header('content-security-policy', 'sandbox');
  const type = res.headers.get('content-type') ?? '';
  const finalUrl = res.url || url;
  const isManifest = /mpegurl/i.test(type) || /\.m3u8($|\?)/i.test(finalUrl);

  reply.header('cache-control', 'no-store');
  if (isManifest && finalUrl !== url) {
    // El proveedor ha redirigido a la lista de una sesión concreta (Xtream lo hace así).
    // Se manda al reproductor allí, para que al refrescar el directo siga en la misma sesión
    // y no abra una conexión nueva cada pocos segundos (suele haber límite de conexiones).
    abort.abort();
    sessions.set(url, finalUrl);
    return reply.redirect(proxied(finalUrl));
  }
  if (isManifest) {
    const text = await leerLista(res.body).catch(() => null);
    if (text === null) {
      abort.abort();
      return reply.code(502).send({ error: 'El proveedor no ha mandado bien este canal. Prueba otra vez.' });
    }
    return reply
      .type('application/vnd.apple.mpegurl')
      .send(rewriteManifest(text, finalUrl));
  }

  reply.code(res.status);
  for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
    const v = res.headers.get(h);
    if (v) reply.header(h, v);
  }
  const body = Readable.fromWeb(res.body as any);
  const since = Date.now();
  const secs = () => Math.round((Date.now() - since) / 1000);
  // Si una emisión larga termina sin que el navegador la haya cerrado, la ha cortado el proveedor.
  // (Los trozos de HLS terminan enseguida; solo interesa lo que dura más de unos segundos.)
  body.on('end', () => secs() > 5 && req.log.info({ segundos: secs() }, 'El proveedor ha terminado de enviar el vídeo'));
  body.on('error', () => !abort.signal.aborted && req.log.warn({ segundos: secs() }, 'El proveedor ha cortado el vídeo'));
  return reply.send(body);
}
