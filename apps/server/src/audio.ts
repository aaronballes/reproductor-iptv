// Voces (pistas de audio) de películas y capítulos.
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

export interface AudioInfo {
  available: boolean;
  tracks: AudioTrack[];
  duration: number;
}

/** Lee lo que ffmpeg cuenta del archivo: duración y pistas de audio con su idioma y nombre. */
export function parseProbe(text: string): { tracks: AudioTrack[]; duration: number } {
  const tracks: AudioTrack[] = [];
  let duration = 0;
  const d = /Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/.exec(text);
  if (d) duration = Number(d[1]) * 3600 + Number(d[2]) * 60 + Number(d[3]);
  let current: AudioTrack | null = null;
  for (const line of text.split(/\r?\n/)) {
    const s = /^\s*Stream #\d+:\d+(?:\[[^\]]*\])?(?:\(([^)]*)\))?(?:\[[^\]]*\])?: (\w+): (\w+)/.exec(line);
    if (s) {
      current = null;
      if (s[2] === 'Audio') {
        current = { index: tracks.length, lang: s[1] && s[1] !== 'und' ? s[1] : '', title: '', codec: s[3] };
        tracks.push(current);
      }
      continue;
    }
    const t = /^\s+title\s*:\s*(.*)$/.exec(line);
    if (current && t && !current.title) current.title = t[1].trim();
  }
  return { tracks, duration };
}

let missing = false;
const cache = new Map<string, { at: number; info: AudioInfo }>();

/** Pistas de audio del vídeo. Se recuerdan una hora para no volver a preguntar al proveedor. */
export function probeAudio(url: string): Promise<AudioInfo> {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < 3600_000) return Promise.resolve(hit.info);
  if (missing || !isHttp(url)) return Promise.resolve({ available: false, tracks: [], duration: 0 });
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
      resolve({ available: false, tracks: [], duration: 0 });
    });
    ff.on('close', () => {
      clearTimeout(timer);
      const info = { available: true, ...parseProbe(out) };
      if (info.tracks.length) cache.set(url, { at: Date.now(), info });
      resolve(info);
    });
  });
}

/**
 * Manda el vídeo con la voz elegida, desde el segundo indicado. La imagen se copia tal cual;
 * el audio se pasa a AAC, que entienden todos los navegadores (muchas películas traen AC3).
 * Va en MP4 por trozos, que el navegador reproduce según llega.
 */
export function sendWithAudio(url: string, track: number, from: number, req: FastifyRequest, reply: FastifyReply) {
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
  const ff = spawn(FFMPEG, args, { stdio: ['ignore', 'pipe', 'ignore'] });
  // Al cerrar el navegador o adelantar se corta, para no tener abierta la conexión con el proveedor.
  req.raw.on('close', () => ff.kill('SIGKILL'));
  ff.on('error', () => !reply.sent && reply.code(502).send({ error: 'No se ha podido cambiar la voz de este vídeo' }));
  reply.header('cache-control', 'no-store');
  reply.type('video/mp4');
  return reply.send(ff.stdout);
}
