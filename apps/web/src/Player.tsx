import { forwardRef, type ReactNode, useEffect, useImperativeHandle, useRef, useState } from 'react';
import Hls from 'hls.js';
import mpegts from 'mpegts.js';
import { api, type AudioTrack, type Media, type SubTrack } from './api';
import { conVoz, vocesDelArchivo, type VozArchivo } from './pistas';
import { getSubLang, getVoice, mejorPista, setSubLang, setVoice, t, voiceLabel, voiceOf } from './i18n';

interface NativeAudioTracks {
  length: number;
  [i: number]: { language: string; label: string; enabled: boolean };
}

/**
 * Si el vídeo trae varias pistas de audio, activa la del idioma de la app.
 * Solo en los navegadores que dejan elegirla sin librerías (Safari y algunas teles).
 */
function preferNativeAudio(video: HTMLVideoElement) {
  const list = (video as HTMLVideoElement & { audioTracks?: NativeAudioTracks }).audioTracks;
  if (!list || list.length < 2) return null;
  const todas: { lang: string; title: string }[] = [];
  for (let i = 0; i < list.length; i++) todas.push({ lang: list[i].language || '', title: list[i].label || '' });
  const want = mejorPista(todas, getVoice());
  const set = (n: number) => {
    for (let i = 0; i < list.length; i++) list[i].enabled = i === n;
  };
  if (want >= 0) set(want);
  let now = 0;
  for (let i = 0; i < list.length; i++) if (list[i].enabled) now = i;
  const tracks: AudioTrack[] = [];
  for (let i = 0; i < list.length; i++) tracks.push({ index: i, lang: list[i].language || '', title: list[i].label || '', codec: '' });
  // Para cambiarla luego con el mando o la lista de voces.
  return { tracks, track: now, set };
}

/** Lo que la pantalla principal puede pedirle al reproductor (el mando en la tele). */
export interface PlayerHandle {
  /** Segundo de la película que se está viendo. */
  time(): number;
  duration(): number;
  seek(to: number): void;
  voices(): { tracks: AudioTrack[]; track: number };
  setVoice(track: number): void;
  /** Subtítulos de la película (sub -1: sin subtítulos). */
  subtitles(): { subs: SubTrack[]; sub: number };
  setSubtitles(sub: number): void;
  /**
   * Cuando no hay voces para elegir: las que trae el archivo según su cabecera (vacío si no se
   * sabe) y si el servidor podía cambiarlas (si no, falta ffmpeg o es «Compartir en la wifi»).
   */
  sinVoces(): { enArchivo: AudioTrack[]; servidor: boolean };
}

/**
 * Película o capítulo con sus voces y subtítulos. Con la voz 0 y sin subtítulos el navegador lee
 * el archivo tal cual; si no, el servidor lo manda con esa voz (y los subtítulos aparte) desde
 * el segundo "from" y el vídeo empieza en 0, así que el tiempo real es from + currentTime.
 */
interface Vod {
  media: Media;
  tracks: AudioTrack[];
  track: number;
  subs: SubTrack[];
  /** Subtítulos elegidos, o -1 sin subtítulos. */
  sub: number;
  from: number;
  duration: number;
  /** El servidor sabe leer y cambiar las voces (tiene ffmpeg). */
  servidor: boolean;
  /** Sin ffmpeg: voces que dice la cabecera del archivo (aunque aquí no se puedan cambiar). */
  enArchivo: VozArchivo[];
  /** Sin ffmpeg, pero quien manda el vídeo sabe tapar las otras voces («Compartir en la wifi»). */
  tapando?: boolean;
  /**
   * Programa ya emitido de un canal: también se pide desde un segundo, pero el proveedor solo
   * entiende de minutos, así que «from» va siempre en minutos justos.
   */
  emitido?: boolean;
}

/** Un programa ya emitido (/api/archivo/ID?desde=…&hasta=…): cuánto dura, o 0 si no lo es. */
const duraEmitido = (m: Media | null) => {
  const h = m && m.src.match(/^\/api\/archivo\/[^?]+\?desde=(\d+)&hasta=(\d+)$/);
  return h ? (Number(h[2]) - Number(h[1])) / 1000 : 0;
};
const minuto = (s: number) => Math.floor(s / 60) * 60;

/** ¿Lo manda el servidor (voz cambiada o con subtítulos) en vez de leerse el archivo tal cual? */
const remuxed = (v: Vod | null) => Boolean(v && (v.emitido || (v.track > 0 && !v.tapando) || v.sub >= 0));

const pickTrack = (tracks: AudioTrack[]) => Math.max(0, mejorPista(tracks, getVoice()));

/** Subtítulos en el idioma que se eligió la última vez (si se eligieron). */
const pickSub = (subs: SubTrack[]) => {
  const want = getSubLang();
  if (!want) return -1;
  if (want === 'sí') return subs.length ? subs[0].index : -1;
  const i = mejorPista(subs, want);
  return i < 0 ? -1 : subs[i].index;
};

const newKey = () => Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2) + Date.now().toString(36);

/** Mensaje cuando la cuenta del proveedor ya está en uso en otro aparato. */
export const busyMessage = (max: number | null) =>
  max && max > 0
    ? t('Tu cuenta del proveedor ya se está usando en otro aparato y solo permite {n} a la vez. Cierra la app en el otro aparato o espera a que terminen y vuelve a intentarlo.', { n: max })
    : t('Tu cuenta del proveedor ya se está usando en otro aparato. Cierra la app en el otro aparato o espera a que terminen y vuelve a intentarlo.');

/** Nombre de unos subtítulos: su idioma o el nombre que les puso el proveedor. */
export const subLabel = (s: SubTrack) => voiceLabel({ ...s }, 'Subtítulos {n}');

const clock = (t: number) => {
  if (!isFinite(t)) return '';
  const s = Math.floor(t % 60);
  const m = Math.floor(t / 60) % 60;
  const h = Math.floor(t / 3600);
  return `${h ? `${h}:${m < 10 ? '0' : ''}` : ''}${m}:${s < 10 ? '0' : ''}${s}`;
};

interface PlayerProps {
  media: Media | null;
  tv: boolean;
  /** Segundo por el que empezar una película o capítulo (seguir donde se dejó). */
  startAt?: number;
  /** Al terminar una película o capítulo. */
  onEnded?: () => void;
  /**
   * Un directo no ha llegado a arrancar ni probando otra forma de conectar (y no es porque la
   * cuenta esté en uso): la pantalla principal puede buscar el mismo canal en otra calidad.
   */
  onFallo?: () => void;
  /** Tele: se ha hecho clic en el vídeo pequeño (los mandos que mueven una flecha). */
  onTocar?: () => void;
  /** Avisos que van encima del vídeo. */
  children?: ReactNode;
}

export const Player = forwardRef<PlayerHandle, PlayerProps>(function Player({ media, tv, startAt, onEnded, onFallo, onTocar, children }, handle) {
  const ref = useRef<HTMLVideoElement>(null);
  // Solo cuentan al cambiar de vídeo: se leen en ese momento.
  const startRef = useRef(0);
  startRef.current = startAt || 0;
  const endedRef = useRef(onEnded);
  endedRef.current = onEnded;
  const falloRef = useRef(onFallo);
  falloRef.current = onFallo;
  // «Reintentar ahora»: vuelve a abrir el vídeo desde cero.
  const [intento, setIntento] = useState(0);
  const [vod, setVod] = useState<Vod | null>(null);
  const vodRef = useRef<Vod | null>(null);
  vodRef.current = vod;
  // Al adelantar varias veces seguidas con el mando solo se pide al servidor el último salto.
  const pending = useRef<{ to: number; timer: number } | null>(null);
  const [, setTick] = useState(0);
  // Voces que trae el propio vídeo (canales HLS, o el navegador de algunas teles) cuando el
  // servidor no puede dar a elegir: así también se cambian en directo y sin ffmpeg.
  const propias = useRef<{ tracks: AudioTrack[]; track: number; set: (i: number) => void } | null>(null);
  // Películas y capítulos: antes de empezar se pregunta qué voces traen.
  const isVod = (m: Media | null) => Boolean(m && !m.live && (m.kind === 'file' || duraEmitido(m)));
  const remux = Boolean(vod && vod.media === media && remuxed(vod));
  // Solo las películas y capítulos dependen de la voz: un directo no se reinicia al cambiarla.
  const vodDep = isVod(media) && vod && vod.media === media ? vod : null;

  useEffect(() => {
    setVod(null);
    if (pending.current) window.clearTimeout(pending.current.timer);
    pending.current = null;
    if (!media || !isVod(media)) return;
    let stale = false;
    const none: Vod = { media, tracks: [], track: 0, subs: [], sub: -1, from: startRef.current, duration: 0, servidor: false, enArchivo: [] };
    if (duraEmitido(media)) {
      setVod({ ...none, from: minuto(startRef.current), duration: duraEmitido(media), servidor: true, emitido: true });
      return;
    }
    api
      .audio(media.src)
      .then(async (r) => {
        if (stale) return;
        const subs = r.subs ?? [];
        const v: Vod = { ...none, duration: r.duration, subs, sub: pickSub(subs), servidor: r.available };
        if (r.tracks.length > 1) {
          v.tracks = r.tracks;
          v.track = pickTrack(r.tracks);
        }
        // Sin ffmpeg se mira la cabecera del archivo antes de empezar (no a la vez que el vídeo,
        // que muchos proveedores solo dejan una conexión).
        if (!r.available) {
          const a = await vocesDelArchivo(media.src);
          if (a) v.enArchivo = a.voces;
          if (a && a.cambia && a.voces.length > 1) {
            v.tapando = true;
            v.tracks = a.voces;
            v.track = pickTrack(a.voces);
          }
        }
        if (!stale) setVod(v);
      })
      .catch(() => !stale && setVod(none));
    return () => {
      stale = true;
    };
  }, [media]);

  const now = () => {
    const v = vodRef.current;
    if (pending.current) return pending.current.to;
    const video = ref.current;
    if (!video) return 0;
    return remuxed(v) ? v!.from + video.currentTime : video.currentTime;
  };
  const total = () => {
    const v = vodRef.current;
    const video = ref.current;
    if (remuxed(v)) return v!.duration;
    return video && isFinite(video.duration) ? video.duration : (v?.duration ?? NaN);
  };
  const seek = (to: number) => {
    const v = vodRef.current;
    const video = ref.current;
    if (!video) return;
    const end = total();
    to = Math.max(0, isFinite(end) && end > 0 ? Math.min(to, end - 1) : to);
    if (!remuxed(v)) {
      // Si ya había terminado, al ir hacia atrás o adelante se sigue viendo.
      const terminado = video.ended;
      video.currentTime = to;
      if (terminado) void video.play().catch(() => {});
      return;
    }
    if (v!.emitido) {
      // Si ya está cargado se salta ahí; si no, se pide desde el minuto más cercano en esa dirección.
      const en = to - v!.from;
      for (let i = 0; i < video.buffered.length; i++) {
        if (!pending.current && video.buffered.start(i) <= en && en < video.buffered.end(i) - 1) {
          video.currentTime = en;
          return;
        }
      }
      to = to > now() ? Math.min(minuto(to + 59), minuto(end - 1)) : minuto(to);
    }
    if (pending.current) window.clearTimeout(pending.current.timer);
    pending.current = {
      to,
      timer: window.setTimeout(() => {
        pending.current = null;
        if (vodRef.current && vodRef.current.media === v!.media) setVod({ ...vodRef.current, from: to });
      }, 600),
    };
    setTick((n) => n + 1);
  };
  const changeVoice = (track: number) => {
    const v = vodRef.current;
    const p = propias.current;
    if ((!v || v.tracks.length < 2) && p && p.tracks[track]) {
      if (track === p.track) return;
      const tr = p.tracks[track];
      setVoice(voiceOf(tr.lang, tr.title));
      p.set(track);
      p.track = track;
      setTick((n) => n + 1);
      return;
    }
    if (!v || track === v.track || !v.tracks[track]) return;
    const tr = v.tracks[track];
    // Se recuerda el idioma para las siguientes películas y capítulos.
    setVoice(voiceOf(tr.lang, tr.title));
    const at = Math.max(0, now() - 1);
    if (pending.current) window.clearTimeout(pending.current.timer);
    pending.current = null;
    // Se actualiza ya para que el rótulo de la tele enseñe la voz nueva al momento.
    vodRef.current = { ...v, track, from: at };
    setVod(vodRef.current);
  };
  const changeSubs = (sub: number) => {
    const v = vodRef.current;
    if (!v || sub === v.sub || (sub >= 0 && !v.subs.some((x) => x.index === sub))) return;
    const s = v.subs.find((x) => x.index === sub);
    // Se recuerda para las siguientes películas y capítulos (o que no se quieren).
    setSubLang(s ? voiceOf(s.lang, s.title) || s.lang || 'sí' : '');
    const at = Math.max(0, now() - 1);
    if (pending.current) window.clearTimeout(pending.current.timer);
    pending.current = null;
    vodRef.current = { ...v, sub, from: at };
    setVod(vodRef.current);
  };

  useImperativeHandle(handle, () => ({
    time: now,
    duration: total,
    seek,
    voices: () =>
      vodRef.current && vodRef.current.tracks.length > 1
        ? { tracks: vodRef.current.tracks, track: vodRef.current.track }
        : propias.current
          ? { tracks: propias.current.tracks, track: propias.current.track }
          : { tracks: [], track: 0 },
    setVoice: changeVoice,
    subtitles: () => ({ subs: vodRef.current?.subs ?? [], sub: vodRef.current?.sub ?? -1 }),
    setSubtitles: changeSubs,
    sinVoces: () => ({ enArchivo: vodRef.current?.enArchivo ?? [], servidor: Boolean(vodRef.current?.servidor) }),
  }));
  const [error, setError] = useState('');
  // El navegador puede negarse a reproducir con sonido hasta que se pulse algo.
  const [blocked, setBlocked] = useState(false);
  // Tele: el navegador no deja empezar con sonido si nadie ha tocado la página («Ver en la tele»).
  const [sinSonido, setSinSonido] = useState(false);
  // Se ha cortado el directo y se está volviendo a conectar.
  const [reconnecting, setReconnecting] = useState(false);
  // La cuenta del proveedor ya está en uso en otro aparato (texto del aviso, o vacío).
  const [busy, setBusy] = useState('');
  // No ha arrancado, pero se volverá a intentar solo dentro de un rato.
  const [auto, setAuto] = useState(false);
  // Se ve, pero el navegador no puede con el sonido del canal (Dolby): se dice unos segundos.
  const [mudo, setMudo] = useState(false);
  // Pista donde se ponen los subtítulos que manda el servidor (se crea una vez y se reutiliza).
  const subTrack = useRef<TextTrack | null>(null);

  useEffect(() => {
    const video = ref.current;
    if (!video || !media) return;
    // Película o capítulo: se espera a saber qué voz poner.
    if (isVod(media) && !vodDep) return;
    setError('');
    setBlocked(false);
    setReconnecting(false);
    setBusy('');
    setAuto(false);
    setMudo(false);
    const { live } = media;
    // Lo que conteste tarde un vídeo que ya se ha quitado no cuenta para el nuevo.
    let vivo = true;
    // Los directos de Xtream llegan en MPEG-TS; donde no se puede (iPhone), se piden en HLS.
    // Si en MPEG-TS no arranca, se prueba también en HLS (otra forma de pedir el mismo canal).
    let alt = false;
    const emitido = Boolean(vodDep && vodDep.emitido);
    const hlsNow = () => media.kind === 'mpegts' && (live || emitido) && (alt || !mpegts.isSupported());
    const voice = vodDep;
    const subKey = voice && voice.sub >= 0 ? newKey() : '';
    const srcNow = () =>
      voice && voice.emitido
        ? `${media.src}${voice.from ? `&t=${voice.from}` : ''}${hlsNow() || media.kind === 'hls' ? '&f=hls' : ''}`
        : hlsNow()
        ? `${media.src}?f=hls`
        : voice && remuxed(voice)
          ? `${media.src}?audio=${voice.track}&t=${Math.floor(voice.from)}${subKey ? `&sub=${voice.sub}&k=${subKey}` : ''}`
          : voice && voice.tapando && voice.track > 0
            ? `${media.src}?voz=${conVoz(voice.enArchivo, voice.track)}`
            : media.src;
    // Subtítulos: el servidor los va sacando a la vez que el vídeo y aquí se recogen cada poco.
    let subTimer = 0;
    if (!subTrack.current && voice && voice.subs.length) subTrack.current = video.addTextTrack('subtitles', t('Subtítulos'), 'es');
    const track = subTrack.current;
    if (track) {
      track.mode = 'hidden';
      while (track.cues && track.cues.length) track.removeCue(track.cues[0]);
    }
    if (track && subKey) {
      track.mode = 'showing';
      let got = 0;
      let misses = 0;
      const poll = () => {
        api
          .subs(subKey, got)
          .then((r) => {
            if (!vivo) return;
            for (const c of r.cues) track.addCue(new VTTCue(c.start, c.end, c.text));
            got += r.cues.length;
            if (!r.done) subTimer = window.setTimeout(poll, 1500);
          })
          .catch(() => {
            // Aún no ha empezado (el vídeo tarda en pedirse): se insiste un rato.
            if (vivo && ++misses < 40) subTimer = window.setTimeout(poll, 1500);
          });
      };
      subTimer = window.setTimeout(poll, 1000);
    }
    // ¿Falla porque la cuenta ya se está usando en otro aparato? Se pregunta como mucho cada 10 s.
    let askedAt = 0;
    const checkBusy = (then?: (full: boolean) => void) => {
      if (Date.now() - askedAt < 10000) return then?.(false);
      askedAt = Date.now();
      api
        .connections()
        .then((c) => {
          if (!vivo) return;
          setBusy(c.full ? busyMessage(c.max) : '');
          then?.(c.full);
        })
        .catch(() => vivo && then?.(false));
    };
    const play = () => {
      const p = video.play() as Promise<void> | undefined;
      if (!p || !p.catch) return;
      p.catch((e: Error) => {
        if (e.name !== 'NotAllowedError') return;
        if (!tv || video.muted) {
          setBlocked(true);
          return;
        }
        // En la tele se pone igualmente, sin sonido, hasta que se pulse algo del mando.
        video.muted = true;
        const q = video.play() as Promise<void> | undefined;
        if (!q || !q.then) return;
        q.then(
          () => setSinSonido(true),
          (e2: Error) => {
            video.muted = false;
            if (e2.name === 'NotAllowedError') setBlocked(true);
          },
        );
      });
    };
    let cleanup = () => {};
    // En directo el proveedor a veces corta la conexión o deja de mandar vídeo un momento.
    // Si el canal ya se estaba viendo, se vuelve a conectar solo, las veces que haga falta,
    // esperando un poco más cada vez (1, 2, 4, 8 y luego 10 s) para no saturar al proveedor.
    let started = false;
    let retries = 0;
    let lastTime = -1;
    let stuckSince = Date.now();
    let goodSince = 0;
    let timer = 0;
    // Al cambiar de canal, el proveedor puede tardar un momento en soltar la conexión anterior
    // (muchos solo permiten una): antes de dar el canal por perdido se prueba otras dos veces,
    // y la tercera pidiéndolo de otra forma (HLS en vez de MPEG-TS) por si el fallo es ese.
    let startTries = 0;
    // Película o capítulo: segundo por el que iba, para seguir ahí si se corta.
    let vodAt = 0;
    let resumeAt = 0;
    // Si no arranca, se vuelve a probar solo cada 20 s, unas cuantas veces.
    let slowTries = 0;
    const restart = () => {
      timer = 0;
      cleanup();
      stuckSince = Date.now();
      start();
    };
    // El navegador no sabe leer el formato (HEVC, sobre todo): volver a pedirlo no lo arregla y deja
    // al proveedor con conexiones sin parar. Se dice y, si el canal está en otra calidad, se pone esa.
    let sinFormato = false;
    const formatoNoVale = () => {
      if (sinFormato) return;
      sinFormato = true;
      window.clearTimeout(timer);
      timer = 0;
      cleanup();
      cleanup = () => {};
      setReconnecting(false);
      setAuto(false);
      setError(
        live
          ? t('Este navegador no puede con el formato de este canal. Prueba con otro navegador, con la app o con otro canal.')
          : t('Este navegador no puede con el formato de este vídeo. Prueba con otro navegador o con la app.'),
      );
      if (live) falloRef.current?.();
    };
    const fail = (reason: string) => {
      if (sinFormato) return;
      if (live && !started && startTries < 3) {
        if (timer) return;
        startTries++;
        if (startTries === 3 && media.kind === 'mpegts' && !alt && mpegts.isSupported() && Hls.isSupported()) alt = true;
        timer = window.setTimeout(restart, 1500);
        return;
      }
      if (emitido && !started && !alt && media.kind === 'mpegts' && Hls.isSupported()) {
        // Algunos proveedores solo dan lo ya emitido en HLS.
        if (timer) return;
        alt = true;
        timer = window.setTimeout(restart, 1000);
        return;
      }
      if (!live && started && retries < 4) {
        // Se ha cortado una película o un capítulo que ya se estaba viendo: se sigue donde iba.
        if (timer) return;
        console.warn(`Vídeo cortado (${reason}); reconectando, intento ${retries + 1}`);
        setReconnecting(true);
        retries++;
        timer = window.setTimeout(() => {
          timer = 0;
          goodSince = Date.now();
          if (voice && remuxed(voice)) {
            // Lo manda el servidor desde un segundo: se le pide desde donde se iba.
            const v = vodRef.current;
            if (v && v.media === voice.media) setVod({ ...v, from: v.emitido ? minuto(v.from + vodAt) : v.from + vodAt });
            return;
          }
          resumeAt = vodAt;
          restart();
        }, 1500 * retries);
        return;
      }
      if (!live || !started) {
        if (timer) return;
        setReconnecting(false);
        setError(live ? t('No se puede reproducir este canal ahora mismo.') : t('No se puede reproducir este vídeo ahora mismo.'));
        // Si es porque la cuenta está en uso en otro sitio, se dice eso en su lugar; si no, se
        // le deja a la pantalla principal buscar el mismo canal en otra calidad.
        const first = slowTries === 0;
        checkBusy((full) => {
          if (full) setError('');
          else if (live && first) falloRef.current?.();
        });
        if (slowTries < 6) {
          slowTries++;
          setAuto(true);
          timer = window.setTimeout(() => {
            startTries = 0;
            alt = false;
            askedAt = 0;
            restart();
          }, 20000);
        } else setAuto(false);
        return;
      }
      if (timer) return;
      checkBusy();
      // Queda en la consola del navegador para averiguar por qué se cortó.
      console.warn(`Directo cortado (${reason}); reconectando, intento ${retries + 1}`);
      setReconnecting(true);
      const wait = Math.min(1000 * 2 ** retries, 10000);
      retries++;
      timer = window.setTimeout(() => {
        timer = 0;
        goodSince = Date.now();
        cleanup();
        stuckSince = Date.now();
        start();
      }, wait);
    };
    const bufferedAhead = () => {
      const b = video.buffered;
      for (let i = 0; i < b.length; i++) {
        if (b.start(i) <= video.currentTime + 0.5 && b.end(i) > video.currentTime) return b.end(i) - video.currentTime;
      }
      return 0;
    };
    // Vigila que la imagen avance: si lleva un rato parada sin que nadie la haya pausado, reconecta.
    // Solo en directo: en películas y series el vídeo se para al cargar o al adelantar.
    const watchdog = window.setInterval(() => {
      if (sinFormato) return;
      if (!live) {
        if (video.currentTime > 0 && video.currentTime !== lastTime) {
          lastTime = video.currentTime;
          if (!video.seeking) vodAt = video.currentTime;
          if (!started) {
            goodSince = Date.now();
            setError('');
            setAuto(false);
          }
          started = true;
          setReconnecting(false);
          if (retries && Date.now() - goodSince > 15000) retries = 0;
        }
        return;
      }
      if (video.paused && started) return;
      const now = Date.now();
      if (video.currentTime !== lastTime) {
        lastTime = video.currentTime;
        stuckSince = now;
        if (video.currentTime > 0) {
          if (!started) goodSince = now;
          started = true;
          setReconnecting(false);
          setBusy('');
          setError('');
          setAuto(false);
        }
        // Tras un rato viéndose bien se olvidan los cortes anteriores.
        if (retries && now - goodSince > 15000) retries = 0;
      } else if (!started && now - stuckSince > 15000 && !timer && !video.buffered.length && video.readyState < 3) {
        // Conectado, pero no llega nada (ni vídeo ni error): se prueba de la otra forma y, si no, se dice.
        startTries = Math.max(startTries, 2);
        fail('no llega nada en 15 s');
      } else if (started && now - stuckSince > 4000 && !timer) {
        const b = video.buffered;
        const ahead = bufferedAhead();
        if (ahead > 1) {
          // Hay vídeo cargado pero no avanza (un salto en la señal): se empuja un poco.
          video.currentTime += 0.1;
          stuckSince = now;
        } else if (b.length && b.start(b.length - 1) > video.currentTime) {
          // Hay un hueco: se salta al siguiente trozo cargado.
          video.currentTime = b.start(b.length - 1) + 0.1;
          stuckSince = now;
        } else if (now - stuckSince > 8000) {
          fail('sin imagen nueva en 8 s');
        }
      }
    }, 1000);

    // Voces del propio vídeo (navegador): se leen al saberse y, si luego aparecen más, otra vez,
    // sin cambiar la que se haya elegido mientras tanto.
    const leerPropias = () => {
      const lista = (video as HTMLVideoElement & { audioTracks?: NativeAudioTracks }).audioTracks;
      const n = lista ? lista.length : 0;
      if (propias.current && propias.current.tracks.length === n) return;
      propias.current = preferNativeAudio(video);
      setTick((x) => x + 1);
    };
    // Sin subtítulos: algunos navegadores (Safari, los de las teles) ponen solos los que trae el
    // vídeo. Se apagan al aparecer; si luego se encienden a mano en el propio vídeo, se respetan.
    const listaTextos = getSubLang() ? undefined : video.textTracks;
    const apagarTextos = () => {
      if (!listaTextos) return;
      for (let i = 0; i < listaTextos.length; i++) {
        const tr = listaTextos[i];
        if (tr !== subTrack.current && tr.mode === 'showing') tr.mode = 'disabled';
      }
    };
    const apagarTexto = (e: Event) => {
      const tr = (e as TrackEvent).track as TextTrack | null;
      if (tr && tr !== subTrack.current && tr.mode === 'showing') tr.mode = 'disabled';
    };
    video.addEventListener('loadedmetadata', apagarTextos);
    video.addEventListener('playing', apagarTextos, { once: true });
    if (listaTextos && typeof listaTextos.addEventListener === 'function') listaTextos.addEventListener('addtrack', apagarTexto);
    const start = () => {
      const src = srcNow();
      const useHls = hlsNow();
      if (media.kind === 'file') {
        // mp4, mkv…: el navegador lo reproduce solo y pide trozos (rangos) al adelantar.
        video.src = src;
        const onError = () => fail('error del vídeo');
        const onMeta = () => {
          leerPropias();
          // Tras un corte se sigue donde se iba; al volver a la voz original (sin subtítulos),
          // en el punto en que se estaba.
          if (resumeAt > 0) video.currentTime = resumeAt;
          else if (voice && !remuxed(voice) && voice.from > 0) video.currentTime = voice.from;
        };
        // Algunas teles cuentan las voces más tarde (al empezar a verse o una a una).
        const pistas = (video as HTMLVideoElement & { audioTracks?: EventTarget }).audioTracks;
        video.addEventListener('error', onError);
        video.addEventListener('loadedmetadata', onMeta);
        video.addEventListener('playing', leerPropias);
        if (pistas && typeof pistas.addEventListener === 'function') pistas.addEventListener('addtrack', leerPropias);
        play();
        cleanup = () => {
          video.removeEventListener('error', onError);
          video.removeEventListener('loadedmetadata', onMeta);
          video.removeEventListener('playing', leerPropias);
          if (pistas && typeof pistas.removeEventListener === 'function') pistas.removeEventListener('addtrack', leerPropias);
        };
      } else if ((media.kind === 'hls' || useHls) && Hls.isSupported()) {
        // Un trozo estropeado se salta; si se repite sin parar, se vuelve a conectar o se dice.
        let arreglos = 0;
        let ultimoArreglo = 0;
        const hls = new Hls(live ? { liveSyncDurationCount: 3, backBufferLength: 60 } : {});
        hls.on(Hls.Events.ERROR, (_e, data) => {
          if (!data.fatal) return;
          if (/^(manifestIncompatibleCodecs|bufferIncompatibleCodecs|bufferAddCodec)Error$/.test(data.details)) {
            // No se puede destruir hls.js mientras está avisando.
            window.setTimeout(() => vivo && formatoNoVale(), 0);
            return;
          }
          if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
            if (Date.now() - ultimoArreglo > 30000) arreglos = 0;
            ultimoArreglo = Date.now();
            if (++arreglos <= 3) {
              hls.recoverMediaError();
              return;
            }
          }
          fail(`HLS: ${data.details}`);
        });
        // Si el canal trae el audio en varios idiomas, se escoge el de la app (y se puede cambiar).
        hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, (_e, data) => {
          const i = mejorPista(data.audioTracks.map((a) => ({ lang: a.lang, title: a.name })), getVoice());
          if (i >= 0 && i !== hls.audioTrack) hls.audioTrack = i;
          propias.current =
            data.audioTracks.length > 1
              ? {
                  tracks: data.audioTracks.map((a, n) => ({ index: n, lang: a.lang || '', title: a.name || '', codec: '' })),
                  track: Math.max(0, i >= 0 ? i : hls.audioTrack),
                  set: (n) => {
                    hls.audioTrack = n;
                  },
                }
              : null;
          setTick((n) => n + 1);
        });
        // Sin subtítulos: hls.js pondría los que el canal marca «por defecto».
        if (!getSubLang()) {
          hls.on(Hls.Events.MANIFEST_LOADED, () => {
            hls.subtitleTrack = -1;
          });
        }
        hls.loadSource(src);
        hls.attachMedia(video);
        hls.on(Hls.Events.MANIFEST_PARSED, play);
        cleanup = () => hls.destroy();
      } else if (media.kind === 'hls' || useHls) {
        // Safari reproduce HLS de forma nativa.
        video.src = src;
        const onError = () => fail('error del vídeo');
        const onMeta = () => {
          propias.current = preferNativeAudio(video);
          setTick((n) => n + 1);
        };
        video.addEventListener('error', onError);
        video.addEventListener('loadedmetadata', onMeta);
        play();
        cleanup = () => {
          video.removeEventListener('error', onError);
          video.removeEventListener('loadedmetadata', onMeta);
        };
      } else if (mpegts.isSupported()) {
        const p = mpegts.createPlayer(
          { type: 'mpegts', isLive: live, url: src },
          { autoCleanupSourceBuffer: true, autoCleanupMaxBackwardDuration: 60, autoCleanupMinBackwardDuration: 30 },
        );
        p.on(mpegts.Events.ERROR, (type: string, detail: string, info?: { code?: number; msg?: string }) => {
          // 9 (NotSupportedError): el navegador no admite ese formato de imagen o de sonido.
          if (detail === mpegts.ErrorDetails.MEDIA_MSE_ERROR && info && info.code === 9) {
            // Sin el sonido se sigue viendo la imagen.
            if (/audio\//.test(info.msg || '')) setMudo(true);
            else window.setTimeout(() => vivo && formatoNoVale(), 0);
            return;
          }
          fail(`MPEG-TS: ${type} ${detail}`);
        });
        // En directo la conexión no debería terminar nunca: si termina, el proveedor la ha cortado.
        if (live) p.on(mpegts.Events.LOADING_COMPLETE, () => fail('el proveedor cerró la conexión'));
        p.attachMediaElement(video);
        p.load();
        play();
        cleanup = () => p.destroy();
      } else {
        setError(t('Este navegador no admite el formato de este canal.'));
      }
    };
    start();

    return () => {
      vivo = false;
      propias.current = null;
      window.clearInterval(watchdog);
      window.clearTimeout(timer);
      window.clearTimeout(subTimer);
      video.removeEventListener('loadedmetadata', apagarTextos);
      video.removeEventListener('playing', apagarTextos);
      if (listaTextos && typeof listaTextos.removeEventListener === 'function') listaTextos.removeEventListener('addtrack', apagarTexto);
      cleanup();
      video.removeAttribute('src');
      video.load();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [media, vodDep, intento]);

  // Con la voz cambiada no sirven los controles del navegador (el archivo llega por partes):
  // se ponen unos propios.
  useEffect(() => {
    const video = ref.current;
    if (!video || !remux) return;
    const update = () => setTick((n) => n + 1);
    video.addEventListener('timeupdate', update);
    video.addEventListener('play', update);
    video.addEventListener('pause', update);
    return () => {
      video.removeEventListener('timeupdate', update);
      video.removeEventListener('play', update);
      video.removeEventListener('pause', update);
    };
  }, [remux]);

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    const ended = () => endedRef.current?.();
    video.addEventListener('ended', ended);
    return () => video.removeEventListener('ended', ended);
  }, []);

  useEffect(() => {
    if (!blocked) return;
    const resume = () => {
      setBlocked(false);
      const p = ref.current?.play() as Promise<void> | undefined;
      if (p && p.catch) p.catch(() => {});
    };
    document.addEventListener('keydown', resume, true);
    document.addEventListener('click', resume, true);
    return () => {
      document.removeEventListener('keydown', resume, true);
      document.removeEventListener('click', resume, true);
    };
  }, [blocked]);

  useEffect(() => {
    if (!mudo) return;
    const timer = window.setTimeout(() => setMudo(false), 10000);
    return () => window.clearTimeout(timer);
  }, [mudo]);

  useEffect(() => {
    if (!sinSonido) return;
    const oir = () => {
      const video = ref.current;
      setSinSonido(false);
      if (!video) return;
      video.muted = false;
      if (!video.paused) return;
      const p = video.play() as Promise<void> | undefined;
      if (p && p.catch) p.catch(() => {});
    };
    document.addEventListener('keydown', oir, true);
    document.addEventListener('click', oir, true);
    return () => {
      document.removeEventListener('keydown', oir, true);
      document.removeEventListener('click', oir, true);
    };
  }, [sinSonido]);

  // Voces para elegir: las que da el servidor (películas) o las del propio vídeo (directo).
  const voces = vodDep && vodDep.tracks.length > 1 ? vodDep : media && propias.current && propias.current.tracks.length > 1 ? propias.current : null;
  return (
    <div className="player" onClick={onTocar}>
      {/* En la tele no hay controles del navegador: el mando lo gestiona la app. */}
      <video ref={ref} controls={!tv && !remux} playsInline tabIndex={-1} />
      {!tv && (voces || (vodDep && vodDep.subs.length > 0)) && (
        <div className="vod-opts">
          {voces && (
            <select
              className="voice"
              aria-label={t('Voz')}
              title={t('Voz')}
              value={voces.track}
              onChange={(e) => changeVoice(Number(e.target.value))}
            >
              {voces.tracks.map((tr) => (
                <option key={tr.index} value={tr.index}>
                  {t('Voz: {name}', { name: voiceLabel(tr) })}
                </option>
              ))}
            </select>
          )}
          {vodDep && vodDep.subs.length > 0 && (
            <select
              className="subs"
              aria-label={t('Subtítulos')}
              title={t('Subtítulos')}
              value={vodDep.sub}
              onChange={(e) => changeSubs(Number(e.target.value))}
            >
              <option value={-1}>{t('Subtítulos: no')}</option>
              {vodDep.subs.map((s) => (
                <option key={s.index} value={s.index}>
                  {t('Subtítulos: {name}', { name: subLabel(s) })}
                </option>
              ))}
            </select>
          )}
        </div>
      )}
      {!tv && remux && (
        <div className="vod-bar">
          <button
            className="ghost"
            onClick={() => {
              const video = ref.current;
              if (!video) return;
              if (video.paused) void video.play();
              else video.pause();
            }}
          >
            {ref.current?.paused ? t('Seguir') : t('Pausa')}
          </button>
          <input
            type="range"
            aria-label={t('Posición')}
            min={0}
            max={Math.max(1, Math.floor(total() || 0))}
            value={Math.floor(now())}
            onChange={(e) => seek(Number(e.target.value))}
          />
          <span className="vod-time">
            {clock(now())}
            {isFinite(total()) && total() > 0 ? ` / ${clock(total())}` : ''}
          </span>
        </div>
      )}
      {!media && <p className="player-msg">{t('Elige un canal para empezar')}</p>}
      {media && blocked && !error && (
        <p className="player-msg">{tv ? t('Pulsa OK para reproducir') : t('Pulsa para reproducir')}</p>
      )}
      {media && sinSonido && !error && <p className="sin-sonido" role="status">{t('🔇 Sin sonido. Pulsa OK en el mando para oírlo.')}</p>}
      {media && mudo && !sinSonido && !error && (
        <p className="sin-sonido" role="status">{t('🔇 Este navegador no puede con el sonido de este canal (Dolby). Prueba con la app o con otro canal.')}</p>
      )}
      {media && busy && !error && (
        <p className="player-msg error busy">
          {busy}
          {reconnecting || auto ? ` ${t('Se volverá a intentar sola.')}` : ''}
        </p>
      )}
      {media && reconnecting && !busy && !error && <p className="player-msg">{t('Se ha cortado la señal. Volviendo a conectar…')}</p>}
      {error && (
        <div className="player-msg error">
          <p>
            {error}
            {auto ? ` ${t('Se volverá a intentar sola dentro de un momento.')}` : ''}
          </p>
          {!tv && (
            <button className="ghost retry" onClick={() => setIntento((n) => n + 1)}>
              {t('Reintentar ahora')}
            </button>
          )}
        </div>
      )}
      {children}
    </div>
  );
});
