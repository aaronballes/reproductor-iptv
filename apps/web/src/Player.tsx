import { useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import mpegts from 'mpegts.js';
import type { Channel } from './api';

export function Player({ channel, tv }: { channel: Channel | null; tv: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState('');
  // El navegador puede negarse a reproducir con sonido hasta que se pulse algo.
  const [blocked, setBlocked] = useState(false);

  useEffect(() => {
    const video = ref.current;
    if (!video || !channel) return;
    setError('');
    setBlocked(false);
    const src = `/api/stream/${channel.id}`;
    const play = () => {
      const p = video.play() as Promise<void> | undefined;
      if (p && p.catch) p.catch((e: Error) => e.name === 'NotAllowedError' && setBlocked(true));
    };
    let cleanup = () => {};
    // En directo el proveedor a veces corta la conexión o deja de mandar vídeo un momento.
    // Si el canal ya se estaba viendo, se vuelve a conectar solo en vez de quedarse parado.
    let started = false;
    let retries = 0;
    let lastTime = -1;
    let stuckSince = Date.now();
    let goodSince = 0;
    let timer = 0;
    const MAX_RETRIES = 5;
    const fail = () => {
      if (!started || retries >= MAX_RETRIES) {
        setError('No se puede reproducir este canal ahora mismo.');
        return;
      }
      if (timer) return;
      retries++;
      timer = window.setTimeout(() => {
        timer = 0;
        goodSince = Date.now();
        cleanup();
        stuckSince = Date.now();
        start();
      }, 1000);
    };
    // Vigila que la imagen avance: si lleva un rato parada sin que nadie la haya pausado, reconecta.
    const watchdog = window.setInterval(() => {
      if (video.paused && started) return;
      const now = Date.now();
      if (video.currentTime !== lastTime) {
        lastTime = video.currentTime;
        stuckSince = now;
        if (video.currentTime > 0) {
          if (!started) goodSince = now;
          started = true;
        }
        // Tras un rato viéndose bien se olvidan los cortes anteriores.
        if (retries && now - goodSince > 15000) retries = 0;
      } else if (started && now - stuckSince > 12000) {
        fail();
      }
    }, 1000);

    const start = () => {
      if (channel.kind === 'hls' && Hls.isSupported()) {
        const hls = new Hls({ liveSyncDurationCount: 3, backBufferLength: 60 });
        hls.on(Hls.Events.ERROR, (_e, data) => {
          if (!data.fatal) return;
          if (data.type === Hls.ErrorTypes.MEDIA_ERROR) hls.recoverMediaError();
          else fail();
        });
        hls.loadSource(src);
        hls.attachMedia(video);
        hls.on(Hls.Events.MANIFEST_PARSED, play);
        cleanup = () => hls.destroy();
      } else if (channel.kind === 'hls') {
        // Safari reproduce HLS de forma nativa.
        video.src = src;
        video.addEventListener('error', fail);
        play();
        cleanup = () => video.removeEventListener('error', fail);
      } else if (mpegts.isSupported()) {
        const p = mpegts.createPlayer(
          { type: 'mpegts', isLive: true, url: src },
          { autoCleanupSourceBuffer: true, autoCleanupMaxBackwardDuration: 60, autoCleanupMinBackwardDuration: 30 },
        );
        p.on(mpegts.Events.ERROR, fail);
        // En directo la conexión no debería terminar nunca: si termina, el proveedor la ha cortado.
        p.on(mpegts.Events.LOADING_COMPLETE, fail);
        p.attachMediaElement(video);
        p.load();
        play();
        cleanup = () => p.destroy();
      } else {
        setError('Este navegador no admite el formato de este canal.');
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
  }, [channel]);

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
      {!channel && <p className="player-msg">Elige un canal para empezar</p>}
      {channel && blocked && !error && (
        <p className="player-msg">{tv ? 'Pulsa OK para reproducir' : 'Pulsa para reproducir'}</p>
      )}
      {error && <p className="player-msg error">{error}</p>}
    </div>
  );
}
