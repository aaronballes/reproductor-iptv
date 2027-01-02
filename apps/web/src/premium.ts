// Premium: solo existe en las versiones de tienda (Google Play y Amazon). En la web y en el APK de Downloader está todo
// desbloqueado y nada de esto se ve. El cobro y los días de prueba los lleva Android (Premium.java).

import { useEffect, useState } from 'react';
import { parseJson } from '../../server/src/catalogo';

export interface EstadoPremium {
  /** Quién cobra, para nombrarlo bien. */
  tienda: 'google' | 'amazon';
  comprado: boolean;
  /** Fin de los días de prueba (ms). */
  hasta: number;
  /** Precio con su moneda, tal como lo da la tienda. Vacío si aún no se sabe. */
  precio: string;
  /** Pago empezado que la tienda aún no ha confirmado. */
  pendiente: boolean;
  /** Lo que la tienda está haciendo ahora, a petición de quien usa la app. */
  ocupado: '' | 'comprar' | 'restaurar';
  /** Lo que se ha encontrado al restaurar la compra, si no es un error. */
  aviso: string;
  error: string;
}

/** Lo que se ha tocado sin tener Premium, para explicarlo ('' si solo se quiere ver qué es). */
export type Motivo = '' | 'perfiles' | 'tele' | 'guia' | 'mini' | 'despues' | 'copia' | 'listas' | 'parental' | 'avisos' | 'emitidos';

declare global {
  interface Window {
    /** La app avisa de cambios en Premium (JSON de EstadoPremium). */
    iptvPremium?: (json: string) => void;
  }
}

function leerEstado(json: string | undefined): EstadoPremium | null {
  const e = json ? parseJson(json) : null;
  if (!e || typeof e.hasta !== 'number') return null;
  return {
    tienda: e.tienda === 'amazon' ? 'amazon' : 'google',
    comprado: Boolean(e.comprado),
    hasta: e.hasta,
    precio: typeof e.precio === 'string' ? e.precio : '',
    pendiente: Boolean(e.pendiente),
    ocupado: e.ocupado === 'comprar' || e.ocupado === 'restaurar' ? e.ocupado : '',
    aviso: typeof e.aviso === 'string' ? e.aviso : '',
    error: typeof e.error === 'string' ? e.error : '',
  };
}

/** Cómo está Premium ahora, o null si esta versión lo lleva todo desbloqueado. */
export function estadoPremium(): EstadoPremium | null {
  const p = window.IPTVNativo;
  return p && typeof p.premium === 'function' ? leerEstado(p.premium()) : null;
}

export const activoPremium = (e: EstadoPremium | null) => !e || e.comprado || Date.now() < e.hasta;

/** Días de prueba que quedan (el último cuenta como 1). Nunca más de 7, aunque el reloj vaya mal. */
export const diasPrueba = (e: EstadoPremium) => Math.min(7, Math.max(0, Math.ceil((e.hasta - Date.now()) / 86_400_000)));

const oyentes: ((e: EstadoPremium | null) => void)[] = [];

/** Estado de Premium, al día: cambia al comprar y al acabarse la prueba. */
export function usePremium(): EstadoPremium | null {
  const [estado, setEstado] = useState(estadoPremium);
  useEffect(() => {
    if (!estadoPremium()) return;
    oyentes.push(setEstado);
    window.iptvPremium = (json) => {
      const e = leerEstado(json);
      if (e) oyentes.slice().forEach((fn) => fn(e));
    };
    const timer = window.setInterval(() => setEstado(estadoPremium()), 60_000);
    return () => {
      oyentes.splice(oyentes.indexOf(setEstado), 1);
      window.clearInterval(timer);
    };
  }, []);
  return estado;
}

let abrir: (motivo: Motivo) => void = () => {};

/** La ventana de Premium (Premium.tsx) dice cómo abrirla. */
export function alPedirPremium(fn: (motivo: Motivo) => void) {
  abrir = fn;
}

/** Enseña qué es Premium y cuánto cuesta. */
export const verPremium = (motivo: Motivo = '') => abrir(motivo);

/** true si se puede usar; si no, explica que es de Premium y devuelve false. */
export function conPremium(motivo: Motivo): boolean {
  if (activoPremium(estadoPremium())) return true;
  verPremium(motivo);
  return false;
}

export function comprarPremium() {
  window.IPTVNativo?.comprarPremium?.();
}

const conRestaurar = () => window.IPTVNativo as { restaurarPremium?(): void } | undefined;

/** ¿Puede esta versión de la app preguntar a la tienda por una compra ya hecha? */
export const puedeRestaurar = () => typeof conRestaurar()?.restaurarPremium === 'function';

/** «Ya lo he comprado»: pregunta a la tienda. La respuesta llega en el estado (comprado, aviso o error). */
export function restaurarPremium() {
  conRestaurar()?.restaurarPremium?.();
}
