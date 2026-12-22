// Enviar a la tele con Chromecast o Google TV desde Chrome (ordenador o móvil Android).
// Se usa el reproductor de Google que ya trae la tele: la tele pide el vídeo a este servidor,
// con la misma dirección que usa la página (nunca la del proveedor). El vídeo de la página se
// para mientras tanto, porque el proveedor suele permitir una sola conexión.

import { useEffect, useState } from 'react';
import type { Media } from './api';
import { t } from './i18n';
import { nativo } from './nativo';

const SDK = 'https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1';

export interface EstadoCast {
  /** Hay alguna tele a la que enviar en la red. */
  disponible: boolean;
  /** Nombre de la tele a la que se está enviando, o ''. */
  tele: string;
  /** La tele tiene el vídeo en pausa. */
  pausa: boolean;
}

declare global {
  interface Window {
    __onGCastApiAvailable?: (ok: boolean) => void;
    cast?: any;
    chrome?: any;
  }
}

let estado: EstadoCast = { disponible: false, tele: '', pausa: false };
const oyentes = new Set<(e: EstadoCast) => void>();
let iniciado = false;
let remoto: any = null;
let mando: any = null;

const cambiar = (parte: Partial<EstadoCast>) => {
  estado = { ...estado, ...parte };
  oyentes.forEach((fn) => fn(estado));
};

const contexto = () => window.cast.framework.CastContext.getInstance();

function nombreTele(): string {
  try {
    const s = contexto().getCurrentSession();
    const d = s && s.getCastDevice();
    return (d && d.friendlyName) || (s ? 'la tele' : '');
  } catch {
    return '';
  }
}

function alListo(ok: boolean) {
  if (!ok || !window.cast || !window.chrome || !window.chrome.cast) return;
  const fw = window.cast.framework;
  const ctx = contexto();
  ctx.setOptions({
    receiverApplicationId: window.chrome.cast.media.DEFAULT_MEDIA_RECEIVER_APP_ID,
    autoJoinPolicy: window.chrome.cast.AutoJoinPolicy.ORIGIN_SCOPED,
  });
  const leer = () => {
    const s = ctx.getCastState();
    cambiar({ disponible: s !== fw.CastState.NO_DEVICES_AVAILABLE, tele: s === fw.CastState.CONNECTED ? nombreTele() : '' });
  };
  ctx.addEventListener(fw.CastContextEventType.CAST_STATE_CHANGED, leer);
  ctx.addEventListener(fw.CastContextEventType.SESSION_STATE_CHANGED, leer);
  remoto = new fw.RemotePlayer();
  mando = new fw.RemotePlayerController(remoto);
  mando.addEventListener(fw.RemotePlayerEventType.IS_PAUSED_CHANGED, () => cambiar({ pausa: Boolean(remoto.isPaused) }));
  leer();
}

/**
 * Carga el SDK de Google Cast una vez. Solo en Chrome y fuera de la app de Android
 * (allí lo hace el reproductor de Android) y del modo tele (la tele no envía a otra tele).
 */
export function iniciarCast() {
  if (iniciado || nativo || typeof document === 'undefined') return;
  if (!/Chrome\//.test(navigator.userAgent) || /Edg\/|OPR\//.test(navigator.userAgent)) return;
  iniciado = true;
  window.__onGCastApiAvailable = alListo;
  const s = document.createElement('script');
  s.src = SDK;
  s.async = true;
  // Sin internet o bloqueado: simplemente no se ofrece.
  s.onerror = () => undefined;
  document.head.appendChild(s);
}

export function useCast(activo: boolean): EstadoCast {
  const [e, setE] = useState(estado);
  useEffect(() => {
    if (!activo) return;
    iniciarCast();
    oyentes.add(setE);
    setE(estado);
    return () => {
      oyentes.delete(setE);
    };
  }, [activo]);
  return activo ? e : { disponible: false, tele: '', pausa: false };
}

/** La tele no puede abrir «localhost»: necesita la dirección de la red o el enlace público. */
export const direccionLocal = () => /^(localhost|127\.|\[?::1\]?$)/.test(location.hostname);

/** Dirección completa que pedirá la tele y de qué tipo es. */
export function paraLaTele(m: Media): { url: string; tipo: string } {
  const base = location.origin;
  if (m.kind === 'hls') return { url: base + m.src, tipo: 'application/x-mpegurl' };
  // Los directos en MPEG-TS se piden en HLS, que es lo que entiende Chromecast.
  if (m.live) return { url: `${base}${m.src}?f=hls`, tipo: 'application/x-mpegurl' };
  return { url: base + m.src, tipo: 'video/mp4' };
}

/**
 * Pone el vídeo en la tele: si no hay ninguna conectada, Chrome deja elegir a cuál.
 * Lanza un error con un mensaje para el usuario si no se puede.
 */
export async function enviarALaTele(m: Media, desde = 0): Promise<void> {
  if (!window.cast || !window.chrome || !window.chrome.cast) throw new Error(t('Este navegador no puede enviar a la tele. Usa Google Chrome.'));
  const ctx = contexto();
  if (!ctx.getCurrentSession()) {
    try {
      await ctx.requestSession();
    } catch {
      // Se ha cerrado la ventana sin elegir tele: no es un error.
      return;
    }
  }
  const s = ctx.getCurrentSession();
  if (!s) return;
  const media = window.chrome.cast.media;
  const { url, tipo } = paraLaTele(m);
  const info = new media.MediaInfo(url, tipo);
  info.streamType = m.live ? media.StreamType.LIVE : media.StreamType.BUFFERED;
  const datos = new media.GenericMediaMetadata();
  datos.title = m.name;
  info.metadata = datos;
  const pedido = new media.LoadRequest(info);
  pedido.autoplay = true;
  if (!m.live && desde > 0) pedido.currentTime = desde;
  try {
    await s.loadMedia(pedido);
  } catch {
    throw new Error(t('La tele no ha podido abrir este vídeo. Prueba con otro o vuelve a verlo aquí.'));
  }
  cambiar({ tele: nombreTele(), pausa: false });
}

/** Segundo por el que va la tele (para seguir aquí al dejar de enviar). */
export const segundoEnLaTele = () => (remoto && remoto.currentTime > 0 ? Number(remoto.currentTime) : 0);

export function pausaEnLaTele() {
  if (mando) mando.playOrPause();
}

export function dejarDeEnviar() {
  try {
    contexto().endCurrentSession(true);
  } catch {
    // Ya no había nada en la tele.
  }
  cambiar({ tele: '', pausa: false });
}
