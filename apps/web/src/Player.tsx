import { useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import mpegts from 'mpegts.js';
import type { Media } from './api';
import { t, trackMatches } from './i18n';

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

export function Player({ media, tv }: { media: Media | null; tv: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState('');
  // El navegador puede negarse a reproducir con sonido hasta que se pulse algo.
  const [blocked, setBlocked] = useState(false);
  // Se ha cortado el directo y se está volviendo a conectar.
  const [reconnecting, setReconnecting] = useState(false);

  useEffect(() => {
    const video = ref.current;
    if (!video || !media) return;
    setError('');
    setBlocked(false);
    setReconnecting(false);
    const { live } = media;
    // Los directos de Xtream llegan en MPEG-TS; donde no se puede (iPhone), se piden en HLS.
    const useHls = media.kind === 'mpegts' && live && !mpegts.isSupported();
    const src = useHls ? `${media.src}?f=hls` : media.src;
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
    const fail = (reason: string) => {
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
        const onMeta = () => preferNativeAudio(video);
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
  }, [media]);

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
      <video ref={ref} controls={!tv} playsInline tabIndex={-1} />
      {!media && <p className="player-msg">{t('Elige un canal para empezar')}</p>}
      {media && blocked && !error && (
        <p className="player-msg">{tv ? t('Pulsa OK para reproducir') : t('Pulsa para reproducir')}</p>
      )}
      {media && reconnecting && !error && <p className="player-msg">{t('Se ha cortado la señal. Volviendo a conectar…')}</p>}
      {error && <p className="player-msg error">{error}</p>}
    </div>
  );
}
