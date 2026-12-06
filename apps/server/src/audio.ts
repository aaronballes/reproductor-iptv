// Voces (pistas de audio) y subtítulos de películas y capítulos.
// Los navegadores de Chrome, Edge y la Fire TV no dejan elegir la pista de audio de un mp4 o mkv,
// así que el servidor, con ffmpeg, mira qué voces trae y manda el vídeo con la elegida.
// Si ffmpeg no está instalado, todo sigue funcionando como antes, con la voz por defecto.
import { spawn } from 'node:child_process';
import type { FastifyReply, FastifyRequest } from 'fastify';

const FFMPEG = (process.env.FFMPEG_PATH ?? '').trim() || 'ffmpeg';
const UA = 'VLC/3.0.20 LibVLC/3.0.20';
// ffmpeg sabe abrir archivos locales y otros protocolos: solo se le deja ir a internet,
// por si una lista M3U trajera una dirección rara.
const SAFE = ['-protocol_whitelist', 'http,https,tcp,tls,crypto'];
const isHttp = (url: string) => /^https?:\/\//i.test(url);

export interface AudioTrack {
  /** Posición entre las pistas de audio (0 es la que el navegador pone solo). */
  index: number;
  lang: string;
  title: string;
  codec: string;
}

/** Subtítulos de texto que trae el archivo (los de imagen, como los de los Blu-ray, no se pueden convertir). */
export interface SubTrack {
  /** Posición entre las pistas de subtítulos del archivo. */
  index: number;
  lang: string;
  title: string;
}

export interface AudioInfo {
  available: boolean;
  tracks: AudioTrack[];
  subs: SubTrack[];
  duration: number;
}

// Formatos de subtítulos de texto, que ffmpeg sabe pasar a WebVTT.
const TEXT_SUBS = /^(subrip|srt|ass|ssa|webvtt|mov_text|text|subviewer|subviewer1|microdvd|sami|realtext|jacosub|mpl2|vplayer|stl|pjs)$/;

/** Lee lo que ffmpeg cuenta del archivo: duración y pistas de audio con su idioma y nombre. */
export function parseProbe(text: string): { tracks: AudioTrack[]; subs: SubTrack[]; duration: number } {
  const tracks: AudioTrack[] = [];
  const subs: SubTrack[] = [];
  let subCount = 0;
  let duration = 0;
  const d = /Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/.exec(text);
  if (d) duration = Number(d[1]) * 3600 + Number(d[2]) * 60 + Number(d[3]);
  let current: { title: string } | null = null;
  for (const line of text.split(/\r?\n/)) {
    const s = /^\s*Stream #\d+:\d+(?:\[[^\]]*\])?(?:\(([^)]*)\))?(?:\[[^\]]*\])?: (\w+): (\w+)/.exec(line);
    if (s) {
      current = null;
      if (s[2] === 'Audio') {
        const a: AudioTrack = { index: tracks.length, lang: s[1] && s[1] !== 'und' ? s[1] : '', title: '', codec: s[3] };
        current = a;
        tracks.push(a);
      } else if (s[2] === 'Subtitle') {
        // Se cuentan todas para que el número coincida con el de ffmpeg, pero solo se ofrecen las de texto.
        const sub = { index: subCount++, lang: s[1] && s[1] !== 'und' ? s[1] : '', title: '' };
        if (TEXT_SUBS.test(s[3])) {
          current = sub;
          subs.push(sub);
        }
      }
      continue;
    }
    const t = /^\s+title\s*:\s*(.*)$/.exec(line);
    if (current && t && !current.title) current.title = t[1].trim();
  }
  return { tracks, subs, duration };
}

let missing = false;
const cache = new Map<string, { at: number; info: AudioInfo }>();

/** Pistas de audio del vídeo. Se recuerdan una hora para no volver a preguntar al proveedor. */
export function probeAudio(url: string): Promise<AudioInfo> {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < 3600_000) return Promise.resolve(hit.info);
  if (missing || !isHttp(url)) return Promise.resolve({ available: false, tracks: [], subs: [], duration: 0 });
  return new Promise((resolve) => {
    let out = '';
    // Sin archivo de salida ffmpeg solo lee la cabecera y termina.
    const ff = spawn(FFMPEG, ['-hide_banner', ...SAFE, '-user_agent', UA, '-i', url], { stdio: ['ignore', 'ignore', 'pipe'] });
    const timer = setTimeout(() => ff.kill('SIGKILL'), 20_000);
    ff.stderr.on('data', (b: Buffer) => (out += b.toString('utf8')));
    ff.on('error', () => {
      // ffmpeg no está instalado: se sigue sin elegir voz.
      clearTimeout(timer);
      missing = true;
      resolve({ available: false, tracks: [], subs: [], duration: 0 });
    });
    ff.on('close', () => {
      clearTimeout(timer);
      const info = { available: true, ...parseProbe(out) };
      if (info.tracks.length || info.subs.length) cache.set(url, { at: Date.now(), info });
      resolve(info);
    });
  });
}

// ---- Subtítulos ----
// Salen del mismo ffmpeg que manda el vídeo (así no se abre otra conexión con el proveedor,
// que suele tener límite) y se guardan aquí hasta que el navegador los recoge.

export interface Cue {
  start: number;
  end: number;
  text: string;
}

interface SubStore {
  cues: Cue[];
  /** WebVTT que aún no forma un subtítulo completo. */
  rest: string;
  done: boolean;
  at: number;
}

const subStores = new Map<string, SubStore>();
const MAX_STORES = 50;
/** La clave la inventa el navegador para cada reproducción: solo letras y números. */
export const validSubKey = (k: unknown): k is string => typeof k === 'string' && /^[a-z0-9]{12,40}$/i.test(k);

const vttTime = (s: string) => {
  const p = s.split(':').map(Number);
  return p.reduce((acc, n) => acc * 60 + n, 0);
};

/** Saca los subtítulos completos de un trozo de WebVTT; lo que queda a medias se guarda para el siguiente. */
export function parseVttChunk(store: { cues: Cue[]; rest: string }, chunk: string, final = false) {
  const text = (store.rest + chunk).replace(/\r/g, '');
  const blocks = text.split(/\n\n+/);
  store.rest = final ? '' : blocks.pop() ?? '';
  for (const b of blocks) {
    const lines = b.split('\n').filter((l) => l !== '');
    const at = lines.findIndex((l) => l.includes('-->'));
    if (at < 0) continue;
    const m = /([\d:.]+)\s*-->\s*([\d:.]+)/.exec(lines[at]);
    const body = lines.slice(at + 1).join('\n').trim();
    if (m && body) store.cues.push({ start: vttTime(m[1]), end: vttTime(m[2]), text: body });
  }
}

/** Subtítulos recogidos de una reproducción, a partir del número "from". */
export function readSubs(key: string, from: number): { cues: Cue[]; done: boolean } | null {
  const st = subStores.get(key);
  if (!st) return null;
  st.at = Date.now();
  return { cues: st.cues.slice(Math.max(0, from)), done: st.done };
}

function newSubStore(key: string): SubStore {
  // Se olvidan los de hace más de 3 horas y, si hay demasiados, los más viejos.
  const now = Date.now();
  for (const [k, v] of subStores) if (now - v.at > 3 * 3600_000) subStores.delete(k);
  while (subStores.size >= MAX_STORES) subStores.delete(subStores.keys().next().value as string);
  const st: SubStore = { cues: [], rest: '', done: false, at: now };
  subStores.set(key, st);
  return st;
}

export interface RemuxOptions {
  /** Voz (pista de audio). */
  track: number;
  /** Segundo desde el que empezar. */
  from: number;
  /** Subtítulos que sacar a la vez (o -1 para ninguno) y la clave con la que se recogen. */
  sub: number;
  subKey?: string;
}

/**
 * Manda el vídeo con la voz elegida, desde el segundo indicado. La imagen se copia tal cual;
 * el audio se pasa a AAC, que entienden todos los navegadores (muchas películas traen AC3).
 * Va en MP4 por trozos, que el navegador reproduce según llega. Si se piden subtítulos,
 * salen a la vez en WebVTT por otra salida del mismo ffmpeg.
 */
export function sendWithAudio(url: string, opts: RemuxOptions, req: FastifyRequest, reply: FastifyReply) {
  const { track, from, sub, subKey } = opts;
  if (!isHttp(url)) return reply.code(400).send({ error: 'No se ha podido cambiar la voz de este vídeo' });
  const args = ['-hide_banner', '-loglevel', 'error', ...SAFE, '-user_agent', UA];
  if (from > 0) args.push('-ss', String(from));
  args.push(
    '-i', url,
    '-map', '0:v:0', '-map', `0:a:${track}`,
    '-c:v', 'copy', '-c:a', 'aac', '-ac', '2', '-b:a', '192k',
    '-f', 'mp4', '-movflags', 'frag_keyframe+empty_moov+default_base_moof',
    'pipe:1',
  );
  const withSubs = sub >= 0 && validSubKey(subKey);
  if (withSubs) args.push('-map', `0:s:${sub}`, '-c:s', 'webvtt', '-flush_packets', '1', '-f', 'webvtt', 'pipe:3');
  const ff = spawn(FFMPEG, args, { stdio: ['ignore', 'pipe', 'ignore', withSubs ? 'pipe' : 'ignore'] });
  if (withSubs) {
    const st = newSubStore(subKey);
    const out = ff.stdio[3] as NodeJS.ReadableStream;
    out.setEncoding('utf8');
    out.on('data', (chunk: string) => parseVttChunk(st, chunk));
    out.on('end', () => {
      parseVttChunk(st, '', true);
      st.done = true;
    });
    out.on('error', () => (st.done = true));
  }
  // Al cerrar el navegador o adelantar se corta, para no tener abierta la conexión con el proveedor.
  req.raw.on('close', () => ff.kill('SIGKILL'));
  ff.on('error', () => !reply.sent && reply.code(502).send({ error: 'No se ha podido cambiar la voz de este vídeo' }));
  reply.header('cache-control', 'no-store');
  reply.type('video/mp4');
  return reply.send(ff.stdout);
}
