import { useEffect, useRef, useState } from 'react';
import { api, type Section } from './api';
import { t } from './i18n';
import {
  activarParental,
  alPedirPin,
  bloquearYa,
  cambiarCategorias,
  categoriasBloqueadas,
  claveCat,
  pareceAdulta,
  parentalActivo,
  pedirPin,
  PIN_VALIDO,
  probarPin,
  quitarParental,
} from './parental';
import { conPremium } from './premium';

const SECCIONES: { id: Section; label: string }[] = [
  { id: 'live', label: 'TV en directo' },
  { id: 'movie', label: 'Películas' },
  { id: 'series', label: 'Series' },
];

function CampoPin({ name, label, value, onChange, foco }: { name: string; label: string; value: string; onChange: (v: string) => void; foco?: boolean }) {
  return (
    <label>
      {label}
      <input
        name={name}
        type="password"
        inputMode="numeric"
        autoComplete="off"
        maxLength={4}
        autoFocus={foco}
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, ''))}
      />
    </label>
  );
}

/** Ventana que pide el PIN para ver algo bloqueado. Va una sola vez, en main.tsx. */
export function PinDialogo() {
  const [fin, setFin] = useState<{ fn: (ok: boolean) => void } | null>(null);
  useEffect(() => alPedirPin((fn) => setFin({ fn })), []);
  if (!fin) return null;
  return (
    <Pedir
      onFin={(ok) => {
        setFin(null);
        fin.fn(ok);
      }}
    />
  );
}

function Pedir({ onFin }: { onFin: (ok: boolean) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const bien = useRef(false);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog ref={dialog} className="users pin" onClose={() => onFin(bien.current)}>
      <h2>{t('Contenido bloqueado')}</h2>
      <p className="hint-text">{t('Escribe el PIN del control parental para verlo.')}</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const fallo = probarPin(pin);
          setError(fallo);
          setPin('');
          if (fallo) return;
          bien.current = true;
          dialog.current?.close();
        }}
      >
        <CampoPin name="pin" label={t('PIN')} value={pin} onChange={setPin} foco />
        <button type="submit">{t('Desbloquear')}</button>
      </form>
      {error && (
        <p className="error" role="alert">
          {t(error)}
        </p>
      )}
      <button className="ghost close" onClick={() => dialog.current?.close()}>
        {t('Cancelar')}
      </button>
    </dialog>
  );
}

/** Apartado de Ajustes. */
export function AjustesParental() {
  const [activo, setActivo] = useState(parentalActivo);
  const [abierto, setAbierto] = useState(false);
  const entrar = () => {
    if (!activo) {
      if (conPremium('parental')) setAbierto(true);
      return;
    }
    // Para cambiarlo siempre se pide el PIN, aunque ahora esté desbloqueado.
    void pedirPin().then((ok) => ok && setAbierto(true));
  };
  return (
    <section className="parental">
      <h3>{t('Control parental')}</h3>
      <p className="hint-text">
        {activo
          ? t('Activado: las categorías bloqueadas piden el PIN en este aparato.')
          : t('Bloquea con un PIN las categorías que elijas. No saldrán en el inicio, el buscador ni la guía de este aparato.')}
      </p>
      <button className="parental-abrir" onClick={entrar}>
        {activo ? t('Cambiar lo bloqueado') : t('Poner un PIN')}
      </button>
      {abierto && (
        <Configurar
          onClose={() => {
            setAbierto(false);
            setActivo(parentalActivo());
          }}
        />
      )}
    </section>
  );
}

function Configurar({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [activo] = useState(parentalActivo);
  const [pin, setPin] = useState('');
  const [otra, setOtra] = useState('');
  const [error, setError] = useState('');
  const [sel, setSel] = useState<string[]>(categoriasBloqueadas);
  const [cats, setCats] = useState<Record<Section, string[]> | null>(null);
  const [ver, setVer] = useState<Section>('live');

  useEffect(() => {
    dialog.current?.showModal();
    Promise.all(SECCIONES.map((s) => api.categories(s.id).then((r) => r.categories.map((c) => c.name))))
      .then(([live, movie, series]) => {
        const todas = { live, movie, series };
        setCats(todas);
        if (activo) return;
        const propuestas: string[] = [];
        for (const s of SECCIONES) for (const c of todas[s.id]) if (pareceAdulta(c)) propuestas.push(claveCat(s.id, c));
        setSel(propuestas);
      })
      .catch((e: Error) => setError(e.message));
  }, [activo]);

  const alternar = (k: string) => setSel((l) => (l.indexOf(k) >= 0 ? l.filter((x) => x !== k) : l.concat([k])));

  return (
    <dialog
      ref={dialog}
      className="users parental-config"
      onClose={(e) => {
        // En React el cierre sube hasta la ventana de Ajustes, que lo tomaría por suyo.
        e.stopPropagation();
        onClose();
      }}
    >
      <h2>{t('Control parental')}</h2>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!activo) {
            if (!PIN_VALIDO.test(pin)) return setError(t('El PIN tiene que ser de cuatro cifras.'));
            if (pin !== otra) return setError(t('Los dos PIN no son iguales. Vuelve a escribirlos.'));
          }
          if (!sel.length) return setError(t('Elige al menos una categoría para bloquear.'));
          if (activo) cambiarCategorias(sel);
          else activarParental(pin, sel);
          bloquearYa();
          dialog.current?.close();
        }}
      >
        {!activo && (
          <>
            <CampoPin name="pin1" label={t('PIN de cuatro cifras')} value={pin} onChange={setPin} foco />
            <CampoPin name="pin2" label={t('Repite el PIN')} value={otra} onChange={setOtra} />
            <p className="hint-text">{t('Apúntalo: sin él no se puede quitar el bloqueo de este aparato.')}</p>
          </>
        )}
        <div className="sections">
          {SECCIONES.map((s) => (
            <button key={s.id} type="button" className={s.id === ver ? 'tab on' : 'tab'} aria-pressed={s.id === ver} onClick={() => setVer(s.id)}>
              {t(s.label)}
            </button>
          ))}
        </div>
        <ul className="parental-cats">
          {(cats ? cats[ver] : []).map((c) => {
            const k = claveCat(ver, c);
            const on = sel.indexOf(k) >= 0;
            return (
              <li key={k}>
                <button type="button" className={on ? 'parental-cat on' : 'parental-cat'} aria-pressed={on} onClick={() => alternar(k)}>
                  <span className="name">{c}</span>
                  <span>{on ? t('🔒 Bloqueada') : t('Se ve')}</span>
                </button>
              </li>
            );
          })}
        </ul>
        {error && (
          <p className="error" role="alert">
            {t(error)}
          </p>
        )}
        <button type="submit" className="parental-guardar">
          {activo ? t('Guardar y bloquear') : t('Activar')}
        </button>
      </form>
      {activo && (
        <button
          className="ghost danger parental-quitar"
          onClick={() => {
            quitarParental();
            dialog.current?.close();
          }}
        >
          {t('Quitar el control parental')}
        </button>
      )}
      <button className="ghost close" onClick={() => dialog.current?.close()}>
        {t('Cerrar')}
      </button>
    </dialog>
  );
}
