import { useEffect, useRef, useState } from 'react';
import { Clock, useFlechas } from './comun';
import { t } from './i18n';
import { activoPremium, conPremium, usePremium } from './premium';
import { detectTv } from './tv';
import {
  borrarPerfil,
  COLORES,
  crearPerfil,
  MAX_PERFILES,
  perfiles,
  renombrarPerfil,
  type Perfil,
} from './perfil';

/** Círculo con la inicial y el color del perfil. */
export function Avatar({ perfil }: { perfil: Perfil }) {
  return (
    <span className="avatar" style={{ background: COLORES[perfil.color % COLORES.length] }} aria-hidden="true">
      {(perfil.nombre.trim()[0] || '?').toUpperCase()}
    </span>
  );
}

/**
 * ¿Quién va a ver? Cada perfil tiene sus favoritos, su «Seguir viendo» y por dónde va cada
 * película. Desde aquí también se añaden, se cambian de nombre y se borran.
 */
export function Perfiles({ actual, onElegir }: { actual: string | null; onElegir: (id: string) => void }) {
  const [lista, setLista] = useState(perfiles);
  const [editando, setEditando] = useState(false);
  // Formulario abierto: para uno nuevo (id vacío) o para cambiar uno.
  const [form, setForm] = useState<{ id: string; nombre: string } | null>(null);
  const [borrar, setBorrar] = useState(false);
  const [error, setError] = useState('');
  const primero = useRef<HTMLButtonElement>(null);
  const campo = useRef<HTMLInputElement>(null);

  // Sin Premium (versión de Google Play) se usa solo el primero; los demás se guardan por si vuelve.
  const libre = activoPremium(usePremium());

  const cerrarForm = () => {
    setForm(null);
    setBorrar(false);
    setError('');
  };
  useFlechas(form ? cerrarForm : undefined);

  useEffect(() => {
    document.documentElement.classList.toggle('tv', detectTv());
  }, []);

  useEffect(() => {
    if (form) campo.current?.focus();
    else primero.current?.focus();
  }, [form, editando]);

  const guardar = () => {
    if (!form) return;
    const nombre = form.nombre.trim().slice(0, 20);
    if (!nombre) {
      setError(t('Escribe un nombre para el perfil.'));
      return;
    }
    if (lista.some((p) => p.id !== form.id && p.nombre.toLowerCase() === nombre.toLowerCase())) {
      setError(t('Ya hay un perfil con ese nombre. Elige otro.'));
      return;
    }
    setLista(form.id ? renombrarPerfil(form.id, nombre) : crearPerfil(nombre));
    cerrarForm();
  };

  return (
    // data-salir: en la app de Fire TV, «atrás» aquí sale de la app (salvo con el formulario abierto).
    <div className="home perfiles" data-salir={form ? undefined : ''}>
      <header>
        <span className="brand">
          <span className="brand-logo" aria-hidden="true">
            ▶
          </span>
          <strong>{t('Reproductor IPTV')}</strong>
        </span>
        <span className="now" />
        <Clock />
      </header>
      <h1>{editando ? t('Elige el perfil que quieres cambiar') : t('¿Quién va a ver?')}</h1>
      {form ? (
        <form
          className="perfil-form"
          onSubmit={(e) => {
            e.preventDefault();
            guardar();
          }}
        >
          <label htmlFor="perfil-nombre">{form.id ? t('Nombre del perfil') : t('Nombre del perfil nuevo')}</label>
          <input
            id="perfil-nombre"
            ref={campo}
            name="perfil"
            maxLength={20}
            autoComplete="off"
            placeholder={t('Por ejemplo: Ana')}
            value={form.nombre}
            onChange={(e) => setForm({ ...form, nombre: e.target.value })}
          />
          {error && <p className="error">{error}</p>}
          <div className="perfil-acciones">
            <button type="submit">{t('Guardar')}</button>
            {form.id && lista.length > 1 && (
              <button
                type="button"
                className={borrar ? 'peligro' : 'ghost danger'}
                onClick={() => {
                  if (!borrar) {
                    setBorrar(true);
                    return;
                  }
                  setLista(borrarPerfil(form.id));
                  cerrarForm();
                }}
              >
                {borrar ? t('Sí, borrar con sus favoritos e historial') : t('Borrar perfil')}
              </button>
            )}
            <button type="button" className="ghost" onClick={cerrarForm}>
              {t('Cancelar')}
            </button>
          </div>
        </form>
      ) : (
        <>
          <div className="perfiles-lista">
            {lista.map((p, i) => (
              <button
                key={p.id}
                ref={i === 0 ? primero : undefined}
                className={`perfil-card${p.id === actual && !editando ? ' actual' : ''}`}
                onClick={() => {
                  if (editando) setForm({ id: p.id, nombre: p.nombre });
                  else if (i === 0 || conPremium('perfiles')) onElegir(p.id);
                }}
              >
                <Avatar perfil={p} />
                <span className="perfil-nombre">{p.nombre}</span>
                {editando ? <span className="perfil-sub">{t('Cambiar')}</span> : !libre && i > 0 && <span className="perfil-sub">{t('Premium')}</span>}
              </button>
            ))}
            {!editando && lista.length < MAX_PERFILES && (
              <button className="perfil-card nuevo" onClick={() => conPremium('perfiles') && setForm({ id: '', nombre: '' })}>
                <span className="avatar">+</span>
                <span className="perfil-nombre">{t('Añadir perfil')}</span>
              </button>
            )}
          </div>
          <div className="perfiles-pie">
            <button className="ghost" onClick={() => setEditando(!editando)}>
              {editando ? t('Listo') : t('Cambiar o borrar perfiles')}
            </button>
          </div>
          <p className="hint">
            {t('Cada perfil tiene sus favoritos, lo que ha visto y por dónde va cada película. Se guardan en este aparato.')}
          </p>
        </>
      )}
    </div>
  );
}
