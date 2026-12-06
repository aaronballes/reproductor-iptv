import { useEffect, useRef, useState } from 'react';
import { api, type Section } from './api';
import { SourceSettings } from './Source';
import { detectTv, isTextInput, keyDir, moveFocus, saveTv } from './tv';
import { install, onInstallChange } from './instalar';
import { t } from './i18n';
import { nativo } from './nativo';

/** Lo que se elige en el inicio: una de las tres secciones o el enlace con el proveedor. */
const HOME_ITEMS: { id: Section | 'enlace'; label: string; text: string }[] = [
  { id: 'live', label: 'TV en directo', text: 'Los canales, con lo que echan ahora' },
  { id: 'series', label: 'Series', text: 'Por temporadas y capítulos' },
  { id: 'movie', label: 'Películas', text: 'Por categorías' },
  { id: 'enlace', label: 'Enlace', text: 'Los datos de tu proveedor IPTV' },
];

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
        <strong>{t('Reproductor IPTV')}</strong>
        <span className="now" />
        {canInstall && (
          <button className="ghost" title={t('Instalar en este aparato como una aplicación más')} onClick={install}>
            {t('Instalar app')}
          </button>
        )}
        <button
          className="ghost"
          onClick={() => {
            saveTv(!tv);
            setTv(!tv);
          }}
        >
          {tv ? t('Salir del modo tele') : t('Modo tele')}
        </button>
        {admin && (
          <button className="ghost" title={nativo ? t('Salir: la próxima vez pedirá usuario y contraseña') : t('Cerrar la sesión de administrador')} onClick={onLogout}>
            {t('Salir')}
          </button>
        )}
      </header>
      <h1>{t('¿Qué quieres ver?')}</h1>
      <div className="home-tiles">
        {HOME_ITEMS.map((item, i) => (
          <button
            key={item.id}
            ref={i === 0 ? first : undefined}
            className="home-tile"
            onClick={() => (item.id === 'enlace' ? onEnlace() : onPick(item.id))}
          >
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
