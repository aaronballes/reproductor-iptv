import { useEffect, useRef, useState } from 'react';
import { api, Unauthorized, type SourceInfo } from './api';

/** Ajustes del proveedor IPTV (solo administrador). La contraseña nunca llega al navegador. */
export function SourceSettings({
  onClose,
  onSaved,
  onExpired,
}: {
  onClose: () => void;
  onSaved: () => void;
  onExpired: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [info, setInfo] = useState<SourceInfo | null>(null);
  const [kind, setKind] = useState<'xtream' | 'm3u'>('xtream');
  const [host, setHost] = useState('');
  const [user, setUser] = useState('');
  const [pass, setPass] = useState('');
  const [m3u, setM3u] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const fail = (err: unknown) => {
    if (err instanceof Unauthorized) onExpired();
    else setError((err as Error).message);
    setNotice('');
  };

  const show = (s: SourceInfo) => {
    setInfo(s);
    if (s.kind) setKind(s.kind);
    setHost(s.host);
    setUser(s.user);
    setPass('');
    setM3u('');
  };

  useEffect(() => {
    dialog.current?.showModal();
    api.source().then((r) => show(r.source), fail);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Si ya hay un dato secreto guardado, el campo puede quedarse vacío para conservarlo.
  const keepPass = info?.kind === 'xtream' && info.hasPass;
  const keepM3u = info?.kind === 'm3u' && info.hasM3u;

  return (
    <dialog ref={dialog} className="users source" onClose={onClose}>
      <h2>Proveedor IPTV</h2>
      <p className="hint-text">
        Los datos que te dio tu proveedor. Al guardar se comprueba que funcionan y se carga la lista nueva.
      </p>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          setBusy(true);
          setError('');
          setNotice('Comprobando los datos con el proveedor…');
          api
            .setSource({ kind, host, user, pass, m3u })
            .then((r) => {
              show(r.source);
              setNotice(`Guardado. La lista tiene ${r.total} canales.`);
              onSaved();
            }, fail)
            .finally(() => setBusy(false));
        }}
      >
        <label>
          Tipo
          <select value={kind} onChange={(e) => setKind(e.target.value as 'xtream' | 'm3u')}>
            <option value="xtream">Servidor, usuario y contraseña (Xtream Codes)</option>
            <option value="m3u">Dirección de una lista M3U</option>
          </select>
        </label>
        {kind === 'xtream' ? (
          <>
            <label>
              Servidor
              <input
                name="host"
                placeholder="http://ejemplo.com:8080"
                autoCapitalize="none"
                autoComplete="off"
                value={host}
                onChange={(e) => setHost(e.target.value)}
              />
            </label>
            <label>
              Usuario
              <input
                name="user"
                autoCapitalize="none"
                autoComplete="off"
                value={user}
                onChange={(e) => setUser(e.target.value)}
              />
            </label>
            <label>
              Contraseña
              <input
                name="pass"
                type="password"
                autoComplete="new-password"
                placeholder={keepPass ? 'Déjala vacía para no cambiarla' : ''}
                value={pass}
                onChange={(e) => setPass(e.target.value)}
              />
            </label>
          </>
        ) : (
          <label>
            Dirección de la lista
            <input
              name="m3u"
              autoCapitalize="none"
              autoComplete="off"
              placeholder={keepM3u ? `Guardada (${info?.m3uSite}…). Déjala vacía para no cambiarla` : 'http://…'}
              value={m3u}
              onChange={(e) => setM3u(e.target.value)}
            />
          </label>
        )}
        <button type="submit" disabled={busy}>
          {busy ? 'Comprobando…' : 'Guardar'}
        </button>
      </form>

      {error && <p className="error">{error}</p>}
      {notice && <p className="notice">{notice}</p>}
      <button className="ghost close" onClick={() => dialog.current?.close()}>
        Cerrar
      </button>
    </dialog>
  );
}
