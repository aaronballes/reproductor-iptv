import { forwardRef, type ReactNode, useEffect, useImperativeHandle, useRef, useState } from 'react';
import Hls from 'hls.js';
import mpegts from 'mpegts.js';
import { api, type AudioTrack, type Media } from './api';
import { setVoice, t, trackMatches, voiceLabel, voiceOf } from './i18n';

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
  if (!list || list.length < 2) return;
  let want = -1;
  for (let i = 0; i < list.length && want < 0; i++) if (trackMatches(list[i].language, list[i].label)) want = i;
  if (want < 0) return;
  for (let i = 0; i < list.length; i++) list[i].enabled = i === want;
}

/** Lo que la pantalla principal puede pedirle al reproductor (el mando en la tele). */
export interface PlayerHandle {
  /** Segundo de la película que se está viendo. */
  time(): number;
  duration(): number;
  seek(to: number): void;
  voices(): { tracks: AudioTrack[]; track: number };
  setVoice(track: number): void;
}

/**
 * Película o capítulo con sus voces. Con la voz 0 el navegador lee el archivo tal cual;
 * con otra, el servidor lo manda con esa voz desde el segundo "from" y el vídeo empieza en 0,
 * así que el tiempo real es from + currentTime.
 */
interface Vod {
  media: Media;
  tracks: AudioTrack[];
  track: number;
  from: number;
  duration: number;
}

const pickTrack = (tracks: AudioTrack[]) => {
  const i = tracks.findIndex((tr) => trackMatches(tr.lang, tr.title));
  return i < 0 ? 0 : i;
};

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
  /** Avisos que van encima del vídeo. */
  children?: ReactNode;
}

export const Player = forwardRef<PlayerHandle, PlayerProps>(function Player({ media, tv, startAt, onEnded, children }, handle) {
  const ref = useRef<HTMLVideoElement>(null);
  // Solo cuentan al cambiar de vídeo: se leen en ese momento.
  const startRef = useRef(0);
  startRef.current = startAt || 0;
  const endedRef = useRef(onEnded);
  endedRef.current = onEnded;
  const [vod, setVod] = useState<Vod | null>(null);
  const vodRef = useRef<Vod | null>(null);
  vodRef.current = vod;
  // Al adelantar varias veces seguidas con el mando solo se pide al servidor el último salto.
  const pending = useRef<{ to: number; timer: number } | null>(null);
  const [, setTick] = useState(0);
  // Películas y capítulos: antes de empezar se pregunta qué voces traen.
  const isVod = (m: Media | null) => Boolean(m && m.kind === 'file' && !m.live);
  const remux = Boolean(vod && vod.media === media && vod.track > 0);
  // Solo las películas y capítulos dependen de la voz: un directo no se reinicia al cambiarla.
  const vodDep = isVod(media) && vod && vod.media === media ? vod : null;

  useEffect(() => {
    setVod(null);
    if (pending.current) window.clearTimeout(pending.current.timer);
    pending.current = null;
    if (!media || !isVod(media)) return;
    let stale = false;
    const none = { media, tracks: [], track: 0, from: startRef.current, duration: 0 };
    api
      .audio(media.src)
      .then((r) => !stale && setVod(r.tracks.length > 1 ? { ...none, tracks: r.tracks, track: pickTrack(r.tracks), duration: r.duration } : none))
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
    return v && v.track > 0 ? v.from + video.currentTime : video.currentTime;
  };
  const total = () => {
    const v = vodRef.current;
    const video = ref.current;
    if (v && v.track > 0) return v.duration;
    return video && isFinite(video.duration) ? video.duration : (v?.duration ?? NaN);
  };
  const seek = (to: number) => {
    const v = vodRef.current;
    const video = ref.current;
    if (!video) return;
    const end = total();
    to = Math.max(0, isFinite(end) && end > 0 ? Math.min(to, end - 1) : to);
    if (!v || v.track === 0) {
      video.currentTime = to;
      return;
    }
    if (pending.current) window.clearTimeout(pending.current.timer);
    pending.current = {
      to,
      timer: window.setTimeout(() => {
        pending.current = null;
        if (vodRef.current && vodRef.current.media === v.media) setVod({ ...vodRef.current, from: to });
      }, 600),
    };
    setTick((n) => n + 1);
  };
  const changeVoice = (track: number) => {
    const v = vodRef.current;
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

  useImperativeHandle(handle, () => ({
    time: now,
    duration: total,
    seek,
    voices: () => ({ tracks: vodRef.current?.tracks ?? [], track: vodRef.current?.track ?? 0 }),
    setVoice: changeVoice,
  }));
  const [error, setError] = useState('');
  // El navegador puede negarse a reproducir con sonido hasta que se pulse algo.
  const [blocked, setBlocked] = useState(false);
  // Se ha cortado el directo y se está volviendo a conectar.
  const [reconnecting, setReconnecting] = useState(false);

  useEffect(() => {
    const video = ref.current;
    if (!video || !media) return;
    // Película o capítulo: se espera a saber qué voz poner.
    if (isVod(media) && !vodDep) return;
    setError('');
    setBlocked(false);
    setReconnecting(false);
    const { live } = media;
    // Los directos de Xtream llegan en MPEG-TS; donde no se puede (iPhone), se piden en HLS.
    const useHls = media.kind === 'mpegts' && live && !mpegts.isSupported();
    const voice = vodDep;
    const src = useHls
      ? `${media.src}?f=hls`
      : voice && voice.track > 0
        ? `${media.src}?audio=${voice.track}&t=${Math.floor(voice.from)}`
        : media.src;
    const play = () => {
      const p = video.play() as Promise<void> | undefined;
      if (p && p.catch) p.catch((e: Error) => e.name === 'NotAllowedError' && setBlocked(true));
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
    // (muchos solo permiten una): antes de dar el canal por perdido se prueba otras dos veces.
    let startTries = 0;
    const fail = (reason: string) => {
      if (live && !started && startTries < 2) {
        if (timer) return;
        startTries++;
        timer = window.setTimeout(() => {
          timer = 0;
          cleanup();
          stuckSince = Date.now();
          start();
        }, 1500);
        return;
      }
      if (!live || !started) {
        setError(live ? t('No se puede reproducir este canal ahora mismo.') : t('No se puede reproducir este vídeo ahora mismo.'));
        return;
      }
      if (timer) return;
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
      if (!live || (video.paused && started)) return;
      const now = Date.now();
      if (video.currentTime !== lastTime) {
        lastTime = video.currentTime;
        stuckSince = now;
        if (video.currentTime > 0) {
          if (!started) goodSince = now;
          started = true;
          setReconnecting(false);
        }
        // Tras un rato viéndose bien se olvidan los cortes anteriores.
        if (retries && now - goodSince > 15000) retries = 0;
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

    const start = () => {
      if (media.kind === 'file') {
        // mp4, mkv…: el navegador lo reproduce solo y pide trozos (rangos) al adelantar.
        video.src = src;
        const onError = () => fail('error del vídeo');
        const onMeta = () => {
          preferNativeAudio(video);
          // Se vuelve a la voz original en el punto en que se estaba.
          if (voice && voice.track === 0 && voice.from > 0) video.currentTime = voice.from;
        };
        video.addEventListener('error', onError);
        video.addEventListener('loadedmetadata', onMeta);
        play();
        cleanup = () => {
          video.removeEventListener('error', onError);
          video.removeEventListener('loadedmetadata', onMeta);
        };
      } else if ((media.kind === 'hls' || useHls) && Hls.isSupported()) {
        const hls = new Hls(live ? { liveSyncDurationCount: 3, backBufferLength: 60 } : {});
        hls.on(Hls.Events.ERROR, (_e, data) => {
          if (!data.fatal) return;
          if (data.type === Hls.ErrorTypes.MEDIA_ERROR) hls.recoverMediaError();
          else fail(`HLS: ${data.details}`);
        });
        // Si el canal trae el audio en varios idiomas, se escoge el de la app.
        hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, (_e, data) => {
          const i = data.audioTracks.findIndex((a) => trackMatches(a.lang, a.name));
          if (i >= 0 && i !== hls.audioTrack) hls.audioTrack = i;
        });
        hls.loadSource(src);
        hls.attachMedia(video);
        hls.on(Hls.Events.MANIFEST_PARSED, play);
        cleanup = () => hls.destroy();
      } else if (media.kind === 'hls' || useHls) {
        // Safari reproduce HLS de forma nativa.
        video.src = src;
        const onError = () => fail('error del vídeo');
        const onMeta = () => preferNativeAudio(video);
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
        p.on(mpegts.Events.ERROR, (type: string, detail: string) => fail(`MPEG-TS: ${type} ${detail}`));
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
      window.clearInterval(watchdog);
      window.clearTimeout(timer);
      cleanup();
      video.removeAttribute('src');
      video.load();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [media, vodDep]);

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

  return (
    <div className="player">
      {/* En la tele no hay controles del navegador: el mando lo gestiona la app. */}
      <video ref={ref} controls={!tv && !remux} playsInline tabIndex={-1} />
      {!tv && vodDep && vodDep.tracks.length > 1 && (
        <select
          className="voice"
          aria-label={t('Voz')}
          title={t('Voz')}
          value={vodDep.track}
          onChange={(e) => changeVoice(Number(e.target.value))}
        >
          {vodDep.tracks.map((tr) => (
            <option key={tr.index} value={tr.index}>
              {t('Voz: {name}', { name: voiceLabel(tr) })}
            </option>
          ))}
        </select>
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
      {media && reconnecting && !error && <p className="player-msg">{t('Se ha cortado la señal. Volviendo a conectar…')}</p>}
      {error && <p className="player-msg error">{error}</p>}
      {children}
    </div>
  );
});
