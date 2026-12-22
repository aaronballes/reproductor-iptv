// Voces que trae una película, leídas del principio del archivo (MKV o MP4) en el propio
// navegador. Sirve cuando el servidor no puede decirlo (sin ffmpeg, o con «Compartir en la
// wifi»): así se sabe si de verdad trae varios idiomas aunque esta tele no deje elegirlos.

import type { AudioTrack } from './api';

const CABECERA = 512 * 1024;

/** Byte de la cabecera que hay que cambiar: posición en el archivo y valor nuevo. */
type Cambio = [number, number];

export interface VozArchivo extends AudioTrack {
  /** Cambios para que el navegador no vea esta voz, y para que la vea si venía apagada. */
  quitar: Cambio[];
  poner: Cambio[];
}

/**
 * El navegador pone siempre la primera voz del archivo y no deja elegir otra. «Compartir en la
 * wifi» sabe mandar el vídeo con unos bytes de la cabecera cambiados: tapando las demás voces,
 * la elegida es la única que ve. El archivo mide lo mismo, así que se puede adelantar igual.
 */
export const conVoz = (voces: VozArchivo[], n: number): string =>
  voces
    .reduce<Cambio[]>((l, v, i) => l.concat(i === n ? v.poner : v.quitar), [])
    .map(([en, valor]) => `${en}.${valor}`)
    .join('-');

/** Lee como mucho los primeros bytes del vídeo (sin bajar la película entera si no deja rangos). */
async function principio(src: string): Promise<{ bytes: Uint8Array; cambia: boolean } | null> {
  const r = await fetch(src, { headers: { Range: `bytes=0-${CABECERA - 1}` }, credentials: 'same-origin' });
  if (!r.ok) return null;
  const cambia = r.headers.get('x-cambia-voz') === '1';
  const body = r.body;
  if (!body || typeof body.getReader !== 'function') {
    // Sin lectura por partes solo se acepta si ha respetado el rango.
    return r.status === 206 ? { bytes: new Uint8Array(await r.arrayBuffer()), cambia } : null;
  }
  const lector = body.getReader();
  const trozos: Uint8Array[] = [];
  let total = 0;
  while (total < CABECERA) {
    const { done, value } = await lector.read();
    if (done || !value) break;
    trozos.push(value);
    total += value.length;
  }
  lector.cancel().catch(() => {});
  const todo = new Uint8Array(Math.min(total, CABECERA));
  let at = 0;
  for (const t of trozos) {
    const parte = t.subarray(0, Math.min(t.length, todo.length - at));
    todo.set(parte, at);
    at += parte.length;
    if (at >= todo.length) break;
  }
  return { bytes: todo, cambia };
}

const texto = (b: Uint8Array, ini: number, fin: number) => {
  let s = '';
  for (let i = ini; i < fin && b[i]; i++) s += String.fromCharCode(b[i]);
  try {
    return decodeURIComponent(escape(s));
  } catch {
    return s;
  }
};

// ---------- Matroska (MKV, WebM) ----------

/** Número de tamaño variable de Matroska. Con id, se deja la marca (así se escriben los ids). */
function vint(b: Uint8Array, at: number, id: boolean): { v: number; n: number; desconocido: boolean } | null {
  const primero = b[at];
  if (primero === undefined || primero === 0) return null;
  let n = 1;
  while (n <= 8 && !(primero & (0x80 >> (n - 1)))) n++;
  if (n > 8 || at + n > b.length) return null;
  let v = id ? primero : primero & (0xff >> n);
  let todoUnos = v === 0xff >> n;
  for (let i = 1; i < n; i++) {
    v = v * 256 + b[at + i];
    if (b[at + i] !== 0xff) todoUnos = false;
  }
  return { v, n, desconocido: !id && todoUnos };
}

function* hijos(b: Uint8Array, ini: number, fin: number) {
  let at = ini;
  while (at < fin) {
    const id = vint(b, at, true);
    if (!id) return;
    const tam = vint(b, at + id.n, false);
    if (!tam) return;
    const datos = at + id.n + tam.n;
    const final = tam.desconocido ? fin : Math.min(fin, datos + tam.v);
    yield { id: id.v, datos, fin: final, completo: tam.desconocido || datos + tam.v <= b.length };
    if (tam.desconocido) return;
    at = datos + tam.v;
  }
}

function mkv(b: Uint8Array): VozArchivo[] | null {
  for (const top of hijos(b, 0, b.length)) {
    if (top.id !== 0x18538067) continue; // Segment
    for (const el of hijos(b, top.datos, top.fin)) {
      if (el.id === 0x1f43b675) return null; // Cluster: ya es vídeo y no han salido las pistas.
      if (el.id !== 0x1654ae6b) continue; // Tracks
      if (!el.completo) return null;
      const voces: VozArchivo[] = [];
      for (const pista of hijos(b, el.datos, el.fin)) {
        if (pista.id !== 0xae) continue; // TrackEntry
        let tipo = 0;
        let enTipo = 0;
        const poner: Cambio[] = [];
        let lang = 'eng'; // Lo que dice Matroska cuando no lo pone.
        let bcp = '';
        let title = '';
        let codec = '';
        for (const c of hijos(b, pista.datos, pista.fin)) {
          if (c.id === 0x83 && c.fin > c.datos) {
            enTipo = c.fin - 1;
            tipo = b[enTipo];
          } else if (c.id === 0xb9 && c.fin > c.datos) poner.push([c.fin - 1, 1]); // FlagEnabled
          else if (c.id === 0x22b59c) lang = texto(b, c.datos, c.fin);
          else if (c.id === 0x22b59d) bcp = texto(b, c.datos, c.fin);
          else if (c.id === 0x536e) title = texto(b, c.datos, c.fin);
          else if (c.id === 0x86) codec = texto(b, c.datos, c.fin);
        }
        if (tipo === 2) voces.push({ index: voces.length, lang: bcp || lang, title, codec, quitar: [[enTipo, 0x21]], poner }); // 0x21: datos, no sonido
      }
      return voces;
    }
  }
  return null;
}

// ---------- MP4 ----------

const u32 = (b: Uint8Array, at: number) => ((b[at] << 24) >>> 0) + (b[at + 1] << 16) + (b[at + 2] << 8) + b[at + 3];
const tipo4 = (b: Uint8Array, at: number) => String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3]);

function* cajas(b: Uint8Array, ini: number, fin: number) {
  let at = ini;
  while (at + 8 <= fin) {
    let tam = u32(b, at);
    let cab = 8;
    if (tam === 1) {
      if (at + 16 > fin) return;
      tam = u32(b, at + 8) * 4294967296 + u32(b, at + 12);
      cab = 16;
    } else if (tam === 0) tam = fin - at;
    if (tam < cab) return;
    yield { tipo: tipo4(b, at + 4), nombre: at + 4, datos: at + cab, fin: Math.min(fin, at + tam), completo: at + tam <= b.length };
    at += tam;
  }
}

function mp4(b: Uint8Array): VozArchivo[] | null {
  for (const top of cajas(b, 0, b.length)) {
    if (top.tipo === 'mdat') return null; // Las pistas van al final del archivo.
    if (top.tipo !== 'moov') continue;
    if (!top.completo) return null;
    const voces: VozArchivo[] = [];
    for (const trak of cajas(b, top.datos, top.fin)) {
      if (trak.tipo !== 'trak') continue;
      // La caja «trak» pasa a llamarse «free» (hueco) y el navegador se la salta.
      const quitar = [0x66, 0x72, 0x65, 0x65].map((v, i): Cambio => [trak.nombre + i, v]);
      const poner: Cambio[] = [];
      for (const mdia of cajas(b, trak.datos, trak.fin)) {
        // La segunda voz suele venir apagada (último byte de las marcas de tkhd).
        if (mdia.tipo === 'tkhd') poner.push([mdia.datos + 3, b[mdia.datos + 3] | 1]);
        if (mdia.tipo !== 'mdia') continue;
        let sonido = false;
        let lang = '';
        for (const c of cajas(b, mdia.datos, mdia.fin)) {
          if (c.tipo === 'hdlr') sonido = tipo4(b, c.datos + 8) === 'soun';
          else if (c.tipo === 'mdhd' && !lang) {
            const at = c.datos + (b[c.datos] === 1 ? 32 : 20);
            const p = (b[at] << 8) | b[at + 1];
            lang = String.fromCharCode(((p >> 10) & 31) + 0x60, ((p >> 5) & 31) + 0x60, (p & 31) + 0x60);
          } else if (c.tipo === 'elng') lang = texto(b, c.datos + 4, c.fin);
        }
        if (sonido) voces.push({ index: voces.length, lang: lang === 'und' ? '' : lang, title: '', codec: '', quitar, poner });
      }
    }
    return voces;
  }
  return null;
}

/** Voces de la película según su archivo, o null si no se ha podido saber. */
export function leerVoces(b: Uint8Array): VozArchivo[] | null {
  if (b.length >= 4 && u32(b, 0) === 0x1a45dfa3) return mkv(b);
  if (b.length >= 8 && tipo4(b, 4) === 'ftyp') return mp4(b);
  return null;
}

/** Igual, pero pidiendo el principio del vídeo, y si quien lo manda sabe cambiar la voz. Nunca falla: si no se sabe, null. */
export async function vocesDelArchivo(src: string, espera = 5000): Promise<{ voces: VozArchivo[]; cambia: boolean } | null> {
  try {
    const tarde = new Promise<null>((res) => window.setTimeout(() => res(null), espera));
    const r = await Promise.race([principio(src), tarde]);
    const voces = r && leerVoces(r.bytes);
    return r && voces ? { voces, cambia: r.cambia } : null;
  } catch {
    return null;
  }
}
