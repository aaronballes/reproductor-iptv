// Piezas que usan varias pantallas: logotipos e iniciales, y el manejo con flechas.

import { useEffect, useState } from 'react';
import { isBack, isTextInput, keyDir, moveFocus } from './tv';

/** Iniciales para los canales sin logotipo: "Canal Dos" → "CD". */
export const initials = (name: string) =>
  name
    .replace(/[^0-9A-Za-zÀ-ÿ\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('');

/** Logotipo del canal o, si no tiene, sus iniciales. */
// Logo de la app (el mismo dibujo que el icono): cabecera, inicio y acceso.
export function Marca({ className = 'brand-logo' }: { className?: string }) {
  return <img className={className} src="/iconos/logo.svg" alt="" aria-hidden="true" />;
}

/** El nombre de la app, dibujado con su letra (solo para fondos oscuros). */
export function Nombre() {
  return <img className="brand-nombre" src="/iconos/nombre.svg" alt="Teleteca IPTV" />;
}

export function Logo({ name, logo }: { name: string; logo?: string }) {
  return logo ? (
    <img src={logo} alt="" loading="lazy" referrerPolicy="no-referrer" />
  ) : (
    <span className="nologo" data-i={initials(name)} />
  );
}

/**
 * Pantallas sueltas (inicio, buscador, perfiles): las flechas mueven el foco por posición y
 * «atrás» llama a onBack, si se da.
 */
export function useFlechas(onBack?: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const dialog = document.querySelector('dialog[open]');
      if (onBack && !dialog && isBack(e)) {
        e.preventDefault();
        onBack();
        return;
      }
      const dir = keyDir(e);
      if (!dir) return;
      if (isTextInput(e.target) && (dir === 'left' || dir === 'right')) return;
      e.preventDefault();
      moveFocus(dir, dialog ?? document);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onBack]);
}

/** Lee algo guardado en este aparato (o lo de por defecto si no hay o no se puede). */
export function leer<T>(key: string, initial: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : initial;
  } catch {
    return initial;
  }
}

/** Por dónde va cada película o capítulo: segundo, duración y si se terminó. */
export interface Progress {
  t: number;
  d: number;
  done?: boolean;
}

export const watchedPct = (p?: Progress) =>
  !p ? 0 : p.done ? 100 : p.d > 0 ? Math.min(100, (p.t / p.d) * 100) : 0;

/** Barra de lo visto de una película o capítulo. */
export function Watched({ p }: { p?: Progress }) {
  const pct = watchedPct(p);
  if (pct < 1) return null;
  return (
    <span className="watched" title={p && p.done ? 'Visto' : undefined}>
      <span style={{ width: `${pct}%` }} />
    </span>
  );
}

/** Hora en la cabecera, como en la tele. */
export function Clock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(timer);
  }, []);
  const m = now.getMinutes();
  return <span className="clock">{`${now.getHours()}:${m < 10 ? '0' : ''}${m}`}</span>;
}

