// Ficha de una película o serie: carátula grande, sinopsis, año, duración y valoración
// (lo que dé el proveedor), con los botones para verla.

import { type ReactNode, useEffect, useRef, useState } from 'react';
import { api, type Channel, type Ficha as Datos } from './api';
import { Logo, type Progress } from './comun';
import { t } from './i18n';

/** «1 h 52 min» o «45 min». */
export const duracion = (min: number) => (min >= 60 ? `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}` : `${min} min`);

const reloj = (s: number) => {
  const h = Math.floor(s / 3600);
  const m = Math.floor(s / 60) % 60;
  const ss = Math.floor(s % 60);
  return `${h ? `${h}:${m < 10 ? '0' : ''}` : ''}${m}:${ss < 10 ? '0' : ''}${ss}`;
};

export function Ficha({
  item,
  progreso,
  fav,
  onFav,
  despues,
  onDespues,
  onVer,
  onClose,
  children,
}: {
  item: Channel;
  /** Por dónde iba (películas). */
  progreso?: Progress;
  fav: boolean;
  onFav: () => void;
  /** Está en «Ver más tarde». */
  despues: boolean;
  onDespues: () => void;
  /** Película: ponerla (desde el principio o donde se dejó). Serie: abrir sus capítulos. */
  onVer: (desdeElPrincipio: boolean) => void;
  onClose: () => void;
  /** Botones de más (ver más tarde, enviar a la tele…). */
  children?: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const primero = useRef<HTMLButtonElement>(null);
  const [datos, setDatos] = useState<Datos | null>(null);
  const [error, setError] = useState('');
  const serie = item.section === 'series';

  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
    primero.current?.focus();
    let stale = false;
    api
      .ficha(item.id)
      .then((r) => !stale && setDatos(r.ficha))
      .catch(() => !stale && setError(t('No se han podido cargar la sinopsis ni los datos. Puedes verla igualmente.')));
    return () => {
      stale = true;
    };
  }, [item.id]);

  const seguir = !serie && progreso && !progreso.done && progreso.t >= 10 ? progreso.t : 0;
  const meta = datos
    ? [
        datos.year,
        datos.minutes ? (serie ? t('{d} por capítulo', { d: duracion(datos.minutes) }) : duracion(datos.minutes)) : '',
        datos.genre,
      ].filter(Boolean)
    : [];
  const fondo = datos && datos.backdrop ? { backgroundImage: `linear-gradient(rgba(23, 27, 34, 0.82), #171b22 70%), url("${datos.backdrop.replace(/"/g, '%22')}")` } : undefined;
  const cerrar = () => dialog.current?.close();

  return (
    <dialog ref={dialog} className="users ficha" onClose={onClose} style={fondo}>
      <div className="ficha-cuerpo">
        <div className="ficha-portada">
          {datos && datos.cover ? (
            <img src={datos.cover} alt="" referrerPolicy="no-referrer" />
          ) : (
            <Logo name={item.name} logo={item.logo} />
          )}
        </div>
        <div className="ficha-datos">
          <span className="ficha-tipo">{serie ? t('Serie') : t('Película')} · {item.category}</span>
          <h2>{item.name}</h2>
          {(meta.length > 0 || (datos && datos.rating > 0)) && (
            <p className="ficha-meta">
              {datos && datos.rating > 0 && <span className="ficha-nota">★ {String(datos.rating).replace('.', ',')}</span>}
              {meta.join(' · ')}
            </p>
          )}
          {!datos && !error && <p className="ficha-cargando">{t('Cargando la ficha…')}</p>}
          {datos && datos.plot && <p className="ficha-sinopsis">{datos.plot}</p>}
          {datos && !datos.plot && !datos.year && !datos.cover && (
            <p className="ficha-cargando">{t('El proveedor no da sinopsis ni otros datos de esta {que}.', { que: serie ? t('serie') : t('película') })}</p>
          )}
          {datos && datos.director && (
            <p className="ficha-gente">
              <b>{t('Dirección:')}</b> {datos.director}
            </p>
          )}
          {datos && datos.cast && (
            <p className="ficha-gente">
              <b>{t('Reparto:')}</b> {datos.cast}
            </p>
          )}
          {error && <p className="ficha-cargando">{error}</p>}
          <div className="ficha-botones">
            <button ref={primero} className="ficha-ver" onClick={() => onVer(false)}>
              {serie ? t('▶ Ver capítulos') : seguir ? t('▶ Seguir viendo ({time})', { time: reloj(seguir) }) : t('▶ Ver')}
            </button>
            {seguir > 0 && (
              <button className="ghost ficha-principio" onClick={() => onVer(true)}>
                {t('Desde el principio')}
              </button>
            )}
            <button className={`ghost ficha-despues${despues ? ' on' : ''}`} aria-pressed={despues} onClick={onDespues}>
              {despues ? t('✓ En «Ver más tarde»') : t('＋ Ver más tarde')}
            </button>
            {children}
            <button className={`ghost ficha-fav${fav ? ' on' : ''}`} aria-pressed={fav} onClick={onFav}>
              {fav ? t('★ En favoritos') : t('☆ Favorito')}
            </button>
            <button className="ghost ficha-cerrar" onClick={cerrar}>
              {t('Cerrar')}
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
}
