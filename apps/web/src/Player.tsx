import { useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import mpegts from 'mpegts.js';
import type { Media } from './api';

export function Player({ media, tv }: { media: Media | null; tv: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState('');
  // El navegador puede negarse a reproducir con sonido hasta que se pulse algo.
  const [blocked, setBlocked] = useState(false);

  useEffect(() => {
    const video = ref.current;
    if (!video || !media) return;
    setError('');
    setBlocked(false);
    const { src, live } = media;
    const fail = () =>
      setError(live ? 'No se puede reproducir este canal ahora mismo.' : 'No se puede reproducir este vídeo ahora mismo.');
    const play = () => {
      const p = video.play() as Promise<void> | undefined;
      if (p && p.catch) p.catch((e: Error) => e.name === 'NotAllowedError' && setBlocked(true));
    };
    let cleanup = () => {};

    if (media.kind === 'file') {
      // mp4, mkv…: el navegador lo reproduce solo y pide trozos (rangos) al adelantar.
      video.src = src;
      video.addEventListener('error', fail);
      play();
      cleanup = () => video.removeEventListener('error', fail);
    } else if (media.kind === 'hls' && Hls.isSupported()) {
      const hls = new Hls(live ? { liveSyncDurationCount: 3 } : {});
      hls.on(Hls.Events.ERROR, (_e, data) => {
        if (!data.fatal) return;
        if (data.type === Hls.ErrorTypes.MEDIA_ERROR) hls.recoverMediaError();
        else fail();
      });
      hls.loadSource(src);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, play);
      cleanup = () => hls.destroy();
    } else if (media.kind === 'hls') {
      // Safari reproduce HLS de forma nativa.
      video.src = src;
      video.addEventListener('error', fail);
      play();
      cleanup = () => video.removeEventListener('error', fail);
    } else if (mpegts.isSupported()) {
      const p = mpegts.createPlayer({ type: 'mpegts', isLive: live, url: src });
      p.on(mpegts.Events.ERROR, fail);
      p.attachMediaElement(video);
      p.load();
      play();
      cleanup = () => p.destroy();
    } else {
      setError('Este navegador no admite el formato de este canal.');
    }

    return () => {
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
      {!media && <p className="player-msg">Elige un canal para empezar</p>}
      {media && blocked && !error && (
        <p className="player-msg">{tv ? 'Pulsa OK para reproducir' : 'Pulsa para reproducir'}</p>
      )}
      {error && <p className="player-msg error">{error}</p>}
    </div>
  );
}
