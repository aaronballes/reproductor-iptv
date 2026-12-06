// Piezas que usan varias pantallas: logotipos e iniciales, y el manejo con flechas.

import { useEffect } from 'react';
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
