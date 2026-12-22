// Piezas que usan varias pantallas: logotipos e iniciales, y el manejo con flechas.

import { useEffect, useState } from 'react';
import { decimal, t } from './i18n';
import { dialogoAbierto, isBack, isTextInput, keyDir, moveFocus } from './tv';

/** Iniciales para los canales sin logotipo: "Canal Dos" → "CD". */
export const initials = (name: string) =>
  name
    .replace(/[^0-9A-Za-zÀ-ÿ\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('');

// Logo de la app (el mismo dibujo que el icono): cabecera, inicio y acceso.
export function Marca({ className = 'brand-logo' }: { className?: string }) {
  return <img className={className} src="/iconos/logo.svg" alt="" aria-hidden="true" />;
}

/** El nombre de la app, dibujado con su letra (solo para fondos oscuros). */
export function Nombre() {
  return <img className="brand-nombre" src="/iconos/nombre.svg" alt="Teleteca IPTV" />;
}

/**
 * Película o serie como un cartel: carátula, título, nota y lo que se lleva visto. Va dentro de una
 * lista «channels carteles» (o de una fila del inicio), en un botón.
 */
export function Cartel({ name, logo, rating, sub, p }: { name: string; logo?: string; rating?: number; sub?: string; p?: Progress }) {
  return (
    <>
      <span className="cartel-img">
        <Logo name={name} logo={logo} />
        {rating ? <span className="cartel-nota">★ {decimal(rating)}</span> : null}
        <Watched p={p} />
      </span>
      <span className="name">{name}</span>
      {sub && <span className="cartel-sub">{sub}</span>}
    </>
  );
}

/**
 * Dibujo de una categoría de películas o series: tres de sus carátulas o, si no hay ninguna, un
 * símbolo o sus iniciales (se pintan desde CSS para que no se mezclen con el nombre).
 */
export function CartelCategoria({ name, logos = [], simbolo }: { name: string; logos?: string[]; simbolo?: string }) {
  const [rotas, setRotas] = useState<string[]>([]);
  const buenas = logos.filter((l) => rotas.indexOf(l) < 0).slice(0, 3);
  return (
    <span className="cat-img" data-i={buenas.length ? undefined : simbolo || initials(name)} aria-hidden="true">
      {buenas.map((l) => (
        <img key={l} src={l} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setRotas((r) => r.concat([l]))} />
      ))}
    </span>
  );
}

/** Logotipo del canal o, si no tiene, sus iniciales. */
export function Logo({ name, logo }: { name: string; logo?: string }) {
  // Muchos proveedores dan direcciones de imagen que ya no existen: entonces, las iniciales.
  const [rota, setRota] = useState('');
  return logo && rota !== logo ? (
    <img src={logo} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setRota(logo)} />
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
      const dialog = dialogoAbierto();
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

let listaActiva: string | undefined;

/** Con qué lista del proveedor se está viendo (lo dice la sesión). */
export function ponerListaActiva(id: string | undefined) {
  listaActiva = id;
}

/** ¿Es de la lista que se usa? Lo visto con otra lista no se puede abrir hasta volver a ella. */
export const deEstaLista = (id: string) => listaActiva === undefined || (id.split('/')[0].split('~')[1] || '') === listaActiva;

/** Por dónde va cada película o capítulo: segundo, duración y si se terminó. */
export interface Progress {
  t: number;
  d: number;
  done?: boolean;
  /** Cuándo se apuntó (ms), para saber si se ha visto más en este aparato o en la tele. */
  at?: number;
}

export const watchedPct = (p?: Progress) =>
  !p ? 0 : p.done ? 100 : p.d > 0 ? Math.min(100, (p.t / p.d) * 100) : 0;

/** Barra de lo visto de una película o capítulo. */
export function Watched({ p }: { p?: Progress }) {
  const pct = watchedPct(p);
  if (pct < 1) return null;
  return (
    <span className="watched" title={p && p.done ? t('Visto') : undefined}>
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

