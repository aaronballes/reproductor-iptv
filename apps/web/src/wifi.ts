// «Compartir en la wifi» (app de Android): la app abre un servidor web en la red de casa para verla
// desde el navegador de otros aparatos (una tele sin la app, un móvil, un ordenador).
// - En la app: encenderlo, apagarlo y enseñar la dirección, el PIN y un código QR.
// - En el aparato que comparte, una página de la app sin pantalla resuelve las rutas de la API con
//   el mismo código de siempre (llamadaLocal) y dice al servidor dónde está cada vídeo. Las
//   direcciones del proveedor se quedan en ese aparato: el navegador del otro nunca las ve.

import { direccion, llamadaLocal } from './nativo';
import { parseJson } from '../../server/src/catalogo';

/** Lo que pone la app de Android en la página sin pantalla. */
interface Servidor {
  listo(): void;
  responder(id: string, estado: number, cuerpo: string): void;
}

export interface EstadoCompartir {
  /** Quien usa el aparato lo ha encendido (puede estar arrancando todavía). */
  pedido: boolean;
  /** Funcionando: se puede abrir desde otros aparatos. */
  activo: boolean;
  /** http://IP:PUERTO, o vacío si el aparato no está conectado a ninguna red. */
  direccion: string;
  pin: string;
  error: string;
}

declare global {
  interface Window {
    IPTVServidor?: Servidor;
    iptvServir?: (id: string, metodo: string, ruta: string, cuerpo: string | null) => void;
  }
}

/** ¿Es la página sin pantalla que atiende a los otros aparatos? */
export const esServidor = typeof window !== 'undefined' && Boolean(window.IPTVServidor);

/** Página sin pantalla: atiende las rutas que le pasa el servidor de la app. */
export function servir() {
  const s = window.IPTVServidor!;
  window.iptvServir = (id, metodo, ruta, cuerpo) => {
    // /direccion?src=/api/stream/… → «dirección\ndirección HLS» del vídeo (solo para el servidor de la app).
    if (ruta.indexOf('/direccion?') === 0) {
      const src = new URLSearchParams(ruta.slice('/direccion?'.length)).get('src') || '';
      direccion(src).then(
        (d) => s.responder(id, 200, d ? `${d.url}\n${d.alt || ''}` : ''),
        () => s.responder(id, 200, ''),
      );
      return;
    }
    llamadaLocal<unknown>(ruta, { method: metodo, body: cuerpo || undefined }).then(
      (r) => s.responder(id, 200, JSON.stringify(r === undefined ? null : r)),
      (err) => s.responder(id, 502, JSON.stringify({ error: (err && err.message) || 'No se ha podido hacer. Inténtalo otra vez.' })),
    );
  };
  s.listo();
}

function puente() {
  const p = window.IPTVNativo;
  return p && typeof p.compartir === 'function' && typeof p.estadoCompartir === 'function' && typeof p.nuevoPin === 'function'
    ? {
        estadoCompartir: () => p.estadoCompartir!(),
        compartir: (activar: boolean) => p.compartir!(activar),
        nuevoPin: () => p.nuevoPin!(),
      }
    : null;
}

/** ¿Esta versión de la app puede compartir en la wifi? */
export const puedeCompartir = () => Boolean(puente());

const leerEstado = (json: string): EstadoCompartir => {
  const e = parseJson(json) || {};
  return {
    pedido: Boolean(e.pedido),
    activo: Boolean(e.activo),
    direccion: typeof e.direccion === 'string' ? e.direccion : '',
    pin: typeof e.pin === 'string' ? e.pin : '',
    error: typeof e.error === 'string' ? e.error : '',
  };
};

export const estadoCompartir = () => leerEstado(puente()!.estadoCompartir());
export const compartir = (activar: boolean) => leerEstado(puente()!.compartir(activar));
export const nuevoPin = () => leerEstado(puente()!.nuevoPin());
