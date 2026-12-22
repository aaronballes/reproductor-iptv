import { useEffect, useRef, useState } from 'react';
import { partirEnlace } from '../../server/src/catalogo';
import { api, Unauthorized, type Fuentes, type Lista, type SourceInfo } from './api';
import { t } from './i18n';
import { tienda } from './nativo';
import { conPremium } from './premium';

const NUEVA = 'nueva';
const SIN_DATOS: SourceInfo = { kind: '', host: '', user: '', hasPass: false, m3uSite: '', hasM3u: false };

/** Ajustes del proveedor IPTV y las listas guardadas (solo administrador). La contraseña nunca llega al navegador. */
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
  const [verPass, setVerPass] = useState(false);
  const [listas, setListas] = useState<Lista[]>([]);
  // La lista del formulario: la que se usa, otra guardada o una nueva.
  const [cual, setCual] = useState<string | undefined>(undefined);
  const [nombre, setNombre] = useState('');
  // Quitar una lista pide confirmarlo: se pierden sus datos.
  const [quitar, setQuitar] = useState<string | null>(null);
  const hostRef = useRef<HTMLInputElement>(null);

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

  /** Pone al día las listas y el formulario con la que se usa. */
  const mostrar = (r: Fuentes) => {
    setListas(r.listas);
    setQuitar(null);
    const activa = r.listas.filter((l) => l.activa)[0];
    setCual(activa ? activa.id : undefined);
    setNombre(activa ? activa.nombre : '');
    show(r.source);
  };
  const editar = (l: Lista | null) => {
    if (!l && !conPremium('listas')) return;
    setCual(l ? l.id : NUEVA);
    setNombre(l ? l.nombre : '');
    setError('');
    setNotice('');
    show(l || SIN_DATOS);
    window.setTimeout(() => hostRef.current?.focus(), 0);
  };
  const usar = (l: Lista) => {
    if (!conPremium('listas')) return;
    setBusy(true);
    setError('');
    setNotice(t('Cargando «{nombre}»…', { nombre: l.nombre }));
    api
      .usarLista(l.id)
      .then((r) => {
        mostrar(r);
        setNotice(t('Ahora estás viendo «{nombre}» ({n} canales, películas y series).', { nombre: l.nombre, n: r.total }));
        onSaved();
      }, fail)
      .finally(() => setBusy(false));
  };

  useEffect(() => {
    dialog.current?.showModal();
    api.source().then(mostrar, fail);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Si ya hay un dato secreto guardado, el campo puede quedarse vacío para conservarlo.
  const conDatos = listas.length > 0;
  const keepPass = info?.kind === 'xtream' && info.hasPass;
  const keepM3u = info?.kind === 'm3u' && info.hasM3u;

  return (
    <dialog ref={dialog} className="users source" onClose={onClose}>
      <h2>{t('Proveedor IPTV')}</h2>
      <p className="hint-text">
        {t('Los datos que te dio tu proveedor. Al guardar se comprueba que funcionan y se carga la lista nueva.')}
      </p>

      {tienda && (
        <p className="hint-text sin-contenido">
          {t('Esta app es solo un reproductor: no incluye canales, películas ni listas. Usa únicamente listas que tengas derecho a ver.')}
        </p>
      )}

      {listas.length > 1 && (
        <ul className="listas">
          {listas.map((l) => (
            <li key={l.id} className={l.activa ? 'activa' : ''}>
              <span className="name">
                {l.nombre}
                <small>{l.activa ? t('En uso') : l.host || l.m3uSite}</small>
              </span>
              {!l.activa && (
                <button type="button" className="lista-usar" disabled={busy} onClick={() => usar(l)}>
                  {t('Usar')}
                </button>
              )}
              <button type="button" className="ghost lista-editar" disabled={busy} onClick={() => editar(l)}>
                {t('Cambiar')}
              </button>
              {!l.activa && (
                <button
                  type="button"
                  className="ghost danger lista-quitar"
                  disabled={busy}
                  onClick={() => (quitar === l.id ? api.quitarLista(l.id).then(mostrar, fail) : setQuitar(l.id))}
                >
                  {quitar === l.id ? t('¿Seguro? Quitar') : t('Quitar')}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {cual === NUEVA && <h3>{t('Lista nueva')}</h3>}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          setBusy(true);
          setError('');
          setNotice(t('Comprobando los datos con el proveedor…'));
          api
            .setSource({ kind, host, user, pass, m3u, lista: cual, nombre })
            .then((r) => {
              mostrar(r);
              setNotice(t('Guardado. La lista tiene {n} canales.', { n: r.total }));
              onSaved();
            }, fail)
            .finally(() => setBusy(false));
        }}
      >
        {(listas.length > 1 || cual === NUEVA) && (
          <label>
            {t('Nombre de la lista')}
            <input
              name="nombre"
              maxLength={40}
              autoComplete="off"
              placeholder={t('Por ejemplo: Casa')}
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
            />
          </label>
        )}
        <label>
          {t('Tipo')}
          <select value={kind} onChange={(e) => setKind(e.target.value as 'xtream' | 'm3u')}>
            <option value="xtream">{t('Servidor, usuario y contraseña (Xtream Codes)')}</option>
            <option value="m3u">{t('Dirección de una lista M3U')}</option>
          </select>
        </label>
        {kind === 'xtream' ? (
          <>
            <label>
              {t('Servidor (o pega aquí el enlace completo)')}
              <input
                ref={hostRef}
                name="host"
                placeholder="http://ejemplo.com:8080"
                autoCapitalize="none"
                autoComplete="off"
                value={host}
                onChange={(e) => {
                  // Un enlace con el usuario y la contraseña dentro rellena los tres campos.
                  const p = partirEnlace(e.target.value);
                  setHost(p ? p.host : e.target.value);
                  if (!p) return;
                  setUser(p.user);
                  setPass(p.pass);
                }}
              />
            </label>
            <label>
              {t('Usuario')}
              <input
                name="user"
                autoCapitalize="none"
                autoComplete="off"
                value={user}
                onChange={(e) => setUser(e.target.value)}
              />
            </label>
            <label>
              {t('Contraseña')}
              <input
                name="pass"
                type={verPass ? 'text' : 'password'}
                autoComplete="new-password"
                placeholder={keepPass ? t('Déjala vacía para no cambiarla') : ''}
                value={pass}
                onChange={(e) => setPass(e.target.value)}
              />
            </label>
            {pass && (
              <button type="button" className="ghost ver-pass" onClick={() => setVerPass(!verPass)}>
                {verPass ? t('Ocultar la contraseña') : t('Ver la contraseña')}
              </button>
            )}
          </>
        ) : (
          <label>
            {t('Dirección de la lista')}
            <input
              name="m3u"
              autoCapitalize="none"
              autoComplete="off"
              placeholder={keepM3u ? t('Guardada ({site}…). Déjala vacía para no cambiarla', { site: info?.m3uSite ?? '' }) : 'http://…'}
              value={m3u}
              onChange={(e) => setM3u(e.target.value)}
            />
          </label>
        )}
        <button type="submit" disabled={busy}>
          {busy ? t('Comprobando…') : t('Guardar')}
        </button>
      </form>

      {error && <p className="error">{error}</p>}
      {notice && <p className="notice">{notice}</p>}
      {conDatos && cual !== NUEVA && (
        <button className="ghost lista-nueva" disabled={busy} onClick={() => editar(null)}>
          {t('+ Añadir otra lista')}
        </button>
      )}
      <button className="ghost close" onClick={() => dialog.current?.close()}>
        {t('Cerrar')}
      </button>
    </dialog>
  );
}
