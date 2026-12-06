import { type ReactElement, useEffect, useRef, useState } from 'react';
import { api, type Section } from './api';
import { SourceSettings } from './Source';
import { detectTv, isTextInput, keyDir, moveFocus, saveTv } from './tv';
import { install, onInstallChange } from './instalar';
import { t } from './i18n';
import { actualizar, alActualizacion, nativo, type Actualizacion } from './nativo';

/** Lo que se elige en el inicio: una de las tres secciones o el enlace con el proveedor. */
const HOME_ITEMS: { id: Section | 'enlace'; label: string; text: string }[] = [
  { id: 'live', label: 'TV en directo', text: 'Los canales, con lo que echan ahora' },
  { id: 'series', label: 'Series', text: 'Por temporadas y capítulos' },
  { id: 'movie', label: 'Películas', text: 'Por categorías' },
  { id: 'enlace', label: 'Enlace', text: 'Los datos de tu proveedor IPTV' },
];

/** Dibujos de los recuadros del inicio (sin archivos aparte). */
const ICONS: Record<Section | 'enlace', ReactElement> = {
  live: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="2.5" y="5" width="19" height="12.5" rx="2" />
      <path d="M8 21h8M9 2.5l3 2.5 3-2.5" />
    </svg>
  ),
  series: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="2.5" y="7" width="15" height="13" rx="2" />
      <path d="M6 4h13.5a2 2 0 0 1 2 2v10M8.5 11l5 2.5-5 2.5z" />
    </svg>
  ),
  movie: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="2.5" y="4" width="19" height="16" rx="2" />
      <path d="M7.5 4v16M16.5 4v16M2.5 9h5M2.5 15h5M16.5 9h5M16.5 15h5" />
    </svg>
  ),
  enlace: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1" />
      <path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1" />
    </svg>
  ),
};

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

/** Pantalla de inicio: lo primero que se ve al abrir la app, sin tener que entrar con usuario. */
export function Home({
  onPick,
  onEnlace,
  admin,
  onLogout,
}: {
  onPick: (section: Section) => void;
  onEnlace: () => void;
  admin: boolean;
  onLogout: () => void;
}) {
  const [tv, setTv] = useState(detectTv);
  const [canInstall, setCanInstall] = useState(false);
  useEffect(() => onInstallChange(setCanInstall), []);
  const first = useRef<HTMLButtonElement>(null);
  // App de Fire TV: aviso de versión nueva.
  const [nueva, setNueva] = useState<Actualizacion | null>(null);
  useEffect(() => alActualizacion(setNueva), []);

  useEffect(() => {
    document.documentElement.classList.toggle('tv', tv);
  }, [tv]);

  useEffect(() => {
    first.current?.focus();
  }, []);

  // Con el mando (o las flechas del teclado) se pasa de un recuadro a otro.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const dir = keyDir(e);
      if (!dir) return;
      const dialog = document.querySelector('dialog[open]');
      if (isTextInput(e.target) && (dir === 'left' || dir === 'right')) return;
      e.preventDefault();
      moveFocus(dir, dialog ?? document);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="home">
      <header>
        <span className="brand">
          <span className="brand-logo" aria-hidden="true">
            ▶
          </span>
          <strong>{t('Reproductor IPTV')}</strong>
        </span>
        <span className="now" />
        <Clock />
        {canInstall && (
          <button className="ghost" title={t('Instalar en este aparato como una aplicación más')} onClick={install}>
            {t('Instalar app')}
          </button>
        )}
        {/* La app de Fire TV siempre va con mando. */}
        {!nativo && (
          <button
            className="ghost"
            onClick={() => {
              saveTv(!tv);
              setTv(!tv);
            }}
          >
            {tv ? t('Salir del modo tele') : t('Modo tele')}
          </button>
        )}
        {admin && (
          <button className="ghost" title={nativo ? t('Salir: la próxima vez pedirá usuario y contraseña') : t('Cerrar la sesión de administrador')} onClick={onLogout}>
            {t('Salir')}
          </button>
        )}
      </header>
      {nueva && (
        <div className={`update-note ${nueva.estado}`} role="status">
          <span>
            {nueva.estado === 'disponible'
              ? t('Hay una versión nueva de la app ({v}).', { v: nueva.version })
              : nueva.estado === 'descargando'
                ? t('Descargando la versión nueva… Cuando termine, el Fire TV te pedirá confirmar la instalación.')
                : nueva.mensaje}
          </span>
          {nueva.estado !== 'descargando' && (
            <button onClick={actualizar}>{nueva.estado === 'error' ? t('Reintentar') : t('Actualizar ahora')}</button>
          )}
        </div>
      )}
      <h1>{t('¿Qué quieres ver?')}</h1>
      <div className="home-tiles">
        {HOME_ITEMS.map((item, i) => (
          <button
            key={item.id}
            ref={i === 0 ? first : undefined}
            className={`home-tile home-tile-${item.id}`}
            onClick={() => (item.id === 'enlace' ? onEnlace() : onPick(item.id))}
          >
            <span className="home-icon">{ICONS[item.id]}</span>
            <span className="home-label">{t(item.label)}</span>
            <span className="home-text">{t(item.text)}</span>
          </button>
        ))}
      </div>
      {tv && <p className="hint">{t('◀▶▲▼ moverse · OK entrar')}</p>}
    </div>
  );
}

/**
 * Enlace con el proveedor IPTV. Es lo único que pide contraseña: la del administrador.
 * Una vez dentro se muestran los datos del proveedor para cambiarlos.
 */
export function Enlace({
  admin,
  authRequired,
  onAdmin,
  onClose,
  onSaved,
}: {
  admin: boolean;
  authRequired: boolean;
  onAdmin: (admin: boolean) => void;
  onClose: () => void;
  onSaved: () => void;
}) {
  if (admin) {
    return (
      <SourceSettings
        onClose={onClose}
        onSaved={onSaved}
        onExpired={() => {
          onAdmin(false);
          onClose();
        }}
      />
    );
  }
  return <AdminLogin authRequired={authRequired} onDone={() => onAdmin(true)} onClose={onClose} />;
}

function AdminLogin({
  authRequired,
  onDone,
  onClose,
}: {
  authRequired: boolean;
  onDone: () => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  return (
    <dialog ref={dialog} className="users enlace-login" onClose={onClose}>
      <h2>{t('Enlace con el proveedor')}</h2>
      {authRequired ? (
        <>
          <p className="hint-text">
            {t('Aquí se cambian los datos de tu proveedor IPTV. Para entrar, escribe la contraseña de administrador.')}
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setBusy(true);
              setError('');
              api
                .login(password)
                .then(onDone, (err: Error) => setError(err.message))
                .finally(() => setBusy(false));
            }}
          >
            <input
              type="password"
              placeholder={t('Contraseña de administrador')}
              autoComplete="current-password"
              autoFocus
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <button type="submit" disabled={busy}>
              {t('Entrar')}
            </button>
          </form>
          {error && <p className="error">{error}</p>}
        </>
      ) : (
        <p className="hint-text">
          {t(
            'Para cambiar el enlace desde aquí, la app necesita una contraseña de administrador. Quien la instaló puede ponerla en el archivo .env (ADMIN_PASSWORD) y volver a abrirla.',
          )}
        </p>
      )}
      <button className="ghost close" onClick={() => dialog.current?.close()}>
        {t('Cerrar')}
      </button>
    </dialog>
  );
}
