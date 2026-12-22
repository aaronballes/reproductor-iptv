import { useEffect, useRef, useState } from 'react';
import { detectTv, isTextInput, keyDir, moveFocus } from './tv';
import { t } from './i18n';
import { Marca, Nombre } from './comun';

// Entrada a la app de Fire TV: usuario y contraseña al abrirla por primera vez en cada aparato.
// En el código solo está la huella (PBKDF2) del usuario y la contraseña, no la contraseña.
const ACCESO = {
  salt: '1279aa4a20ce9b10ba80b3e12d872bcb',
  hash: '40a3531b77a197090cde65726e8a2cbca4190c29541b7d1d4832ff71dd865f9f',
  vueltas: 150000,
};
const GUARDADO = 'iptv.acceso';

declare global {
  interface Window {
    /** Solo para las pruebas: otra huella con la que entrar. */
    __IPTV_ACCESO__?: { salt: string; hash: string; vueltas: number };
  }
}

const huella = () => window.__IPTV_ACCESO__ ?? ACCESO;

/** ¿Ya se entró en este aparato? */
export function accesoGuardado(): boolean {
  try {
    return localStorage.getItem(GUARDADO) === huella().hash;
  } catch {
    return false;
  }
}

export function olvidarAcceso() {
  try {
    localStorage.removeItem(GUARDADO);
  } catch {
    // Nada que borrar.
  }
}

async function comprobar(usuario: string, clave: string): Promise<boolean> {
  const h = huella();
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(`${usuario.trim().toLowerCase()}\n${clave}`),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(h.salt), iterations: h.vueltas },
    key,
    256,
  );
  const bytes = new Uint8Array(bits);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) hex += (bytes[i] < 16 ? '0' : '') + bytes[i].toString(16);
  return hex === h.hash;
}

/** Pantalla de entrada. Una vez dentro, el aparato lo recuerda hasta que se pulsa «Salir». */
export function Acceso({ onDentro }: { onDentro: () => void }) {
  const [usuario, setUsuario] = useState('');
  const [clave, setClave] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const primero = useRef<HTMLInputElement>(null);

  useEffect(() => {
    // En el Fire TV, modo tele; en un móvil o una tableta, la vista normal.
    document.documentElement.classList.toggle('tv', detectTv());
    primero.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      const dir = keyDir(e);
      if (!dir || (isTextInput(e.target) && (dir === 'left' || dir === 'right'))) return;
      e.preventDefault();
      moveFocus(dir, document.querySelector('.acceso') ?? document);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="acceso">
      <form
        className="acceso-caja"
        onSubmit={(e) => {
          e.preventDefault();
          if (busy) return;
          setBusy(true);
          setError('');
          comprobar(usuario, clave)
            .catch(() => false)
            .then((ok) => {
              if (ok) {
                try {
                  localStorage.setItem(GUARDADO, huella().hash);
                } catch {
                  // Sin almacenamiento se pedirá cada vez.
                }
                onDentro();
                return;
              }
              // Una pequeña espera entre intentos.
              window.setTimeout(() => {
                setError(t('Usuario o contraseña incorrectos. Revísalos e inténtalo de nuevo.'));
                setBusy(false);
              }, 1000);
            });
        }}
      >
        <Marca className="acceso-logo" />
        <h1>
          <Nombre />
        </h1>
        <p className="acceso-texto">{t('Entra con tu usuario y contraseña')}</p>
        <label>
          {t('Usuario')}
          <input
            ref={primero}
            name="usuario"
            autoCapitalize="none"
            autoComplete="username"
            value={usuario}
            onChange={(e) => setUsuario(e.target.value)}
          />
        </label>
        <label>
          {t('Contraseña')}
          <input
            name="clave"
            type="password"
            autoComplete="current-password"
            value={clave}
            onChange={(e) => setClave(e.target.value)}
          />
        </label>
        <button type="submit" disabled={busy}>
          {busy ? t('Comprobando…') : t('Entrar')}
        </button>
        {error && <p className="error">{error}</p>}
      </form>
    </div>
  );
}
