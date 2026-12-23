// Ficha de una película o serie: carátula grande, sinopsis, año, duración y valoración
// (lo que dé el proveedor), con los botones para verla.

import { type ReactNode, useEffect, useRef, useState } from 'react';
import { api, type Channel, type Ficha as Datos } from './api';
import { Logo, type Progress } from './comun';
import { decimal, getSubLang, getVoice, IDIOMAS, mejorPista, setSubLang, setVoice, t, voiceLabel, voiceOf } from './i18n';

interface Opcion {
  id: string;
  name: string;
}

const todos = (): Opcion[] => IDIOMAS.map((x) => ({ id: x.id, name: t(x.name) }));
const nombreIdioma = (id: string) => {
  const x = IDIOMAS.find((i) => i.id === id);
  return x ? t(x.name) : id;
};
/** Sin repetir idioma: vale el primero (castellano y latino son distintos). */
const unicos = (l: Opcion[]) => l.filter((x, i) => x.id && l.findIndex((y) => y.id === x.id) === i);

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
  audioSrc,
  tele,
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
  /** Película: dirección en la app, para mirar qué voces y subtítulos trae al abrir «Idioma». */
  audioSrc?: string;
  /** Tele conectada: «Ver» lo pone en ella. */
  tele?: string;
  /** Botones de más, tras «Ver» (ver en la tele…). */
  children?: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const primero = useRef<HTMLButtonElement>(null);
  const [datos, setDatos] = useState<Datos | null>(null);
  const [error, setError] = useState('');
  const serie = item.section === 'series';
  // «Idioma»: voz y subtítulos con los que se pondrá (aquí o en la tele a la que se mande).
  const [voz, setVoz] = useState(getVoice);
  const [subs, setSubs] = useState(getSubLang);
  const [idioma, setIdioma] = useState<{ voces: Opcion[]; subs: Opcion[]; aviso: string; mirando: boolean } | null>(null);
  const vozElegida = useRef<HTMLButtonElement>(null);
  const abierto = Boolean(idioma);
  useEffect(() => {
    if (abierto) vozElegida.current?.focus();
  }, [abierto]);
  const abrirIdioma = () => {
    if (idioma) {
      setIdioma(null);
      return;
    }
    if (!audioSrc) {
      setIdioma({ voces: todos(), subs: todos(), aviso: t('Se pondrá en el idioma elegido en los capítulos que lo traigan.'), mirando: false });
      return;
    }
    setIdioma({ voces: todos(), subs: todos(), aviso: '', mirando: true });
    // Solo al pulsar «Idioma»: así no se gasta la conexión con el proveedor sin necesidad.
    api
      .audio(audioSrc)
      .then((r) => {
        if (!r.available) {
          setIdioma({ voces: todos(), subs: todos(), aviso: t('No se ha podido mirar qué idiomas trae: se pondrá en el elegido si lo tiene.'), mirando: false });
          return;
        }
        const voces = unicos(r.tracks.map((tr) => ({ id: voiceOf(tr.lang, tr.title), name: voiceLabel(tr) })));
        const conSubs = unicos((r.subs || []).map((s) => ({ id: voiceOf(s.lang, s.title) || s.lang, name: voiceLabel({ ...s }, 'Subtítulos {n}') })));
        const avisos = [
          voces.length < 2 ? t('Esta película solo trae una voz.') : '',
          conSubs.length ? '' : t('No trae subtítulos.'),
        ].filter(Boolean);
        setIdioma({ voces: voces.length ? voces : todos(), subs: conSubs, aviso: avisos.join(' '), mirando: false });
      })
      .catch(() =>
        setIdioma({ voces: todos(), subs: todos(), aviso: t('No se ha podido mirar qué idiomas trae: se pondrá en el elegido si lo tiene.'), mirando: false }),
      );
  };
  // Lo que se pondrá de verdad: si se quiere castellano y solo hay latino, sale marcado el latino.
  const marcada = (l: Opcion[], id: string) => {
    if (!id || l.some((x) => x.id === id)) return id;
    const i = mejorPista(l.map((x) => ({ lang: x.id })), id);
    return i < 0 ? id : l[i].id;
  };
  const vozMarcada = idioma ? marcada(idioma.voces, voz) : voz;
  const subsMarcados = idioma ? marcada(idioma.subs, subs) : subs;
  const elegir = (v: string, s: string) => {
    setVoz(v);
    setSubs(s);
    setVoice(v);
    setSubLang(s);
  };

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
  const fondo = datos && datos.backdrop ? { backgroundImage: `linear-gradient(rgba(31, 24, 20, 0.82), #1f1814 70%), url("${datos.backdrop.replace(/"/g, '%22')}")` } : undefined;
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
              {datos && datos.rating > 0 && <span className="ficha-nota">★ {decimal(datos.rating)}</span>}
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
              {serie ? t('▶ Ver capítulos') : tele ? t('📺 Ver en «{tele}»', { tele }) : seguir ? t('▶ Seguir viendo ({time})', { time: reloj(seguir) }) : t('▶ Ver')}
            </button>
            {seguir > 0 && (
              <button className="ghost ficha-principio" onClick={() => onVer(true)}>
                {t('Desde el principio')}
              </button>
            )}
            {children}
            <button className={`ghost ficha-idioma${idioma ? ' on' : ''}`} aria-expanded={abierto} onClick={abrirIdioma}>
              {t('🗣 Idioma: {voz} · {subs}', { voz: nombreIdioma(voz), subs: subs ? t('subtítulos en {s}', { s: subs === 'sí' ? t('sí') : nombreIdioma(subs).toLowerCase() }) : t('sin subtítulos') })}
            </button>
            {idioma && (
              <div className="ficha-pistas">
                {idioma.mirando && <p className="ficha-cargando">{t('Mirando qué idiomas trae…')}</p>}
                <p className="ficha-fila">
                  <span className="ficha-fila-nombre">{t('Voz')}</span>
                  {idioma.voces.map((x) => (
                    <button
                      key={x.id}
                      ref={x.id === vozMarcada ? vozElegida : undefined}
                      className={`ghost ficha-voz${x.id === vozMarcada ? ' on' : ''}`}
                      aria-pressed={x.id === vozMarcada}
                      onClick={() => elegir(x.id, subs)}
                    >
                      {x.name}
                    </button>
                  ))}
                </p>
                <p className="ficha-fila">
                  <span className="ficha-fila-nombre">{t('Subtítulos')}</span>
                  <button className={`ghost ficha-sub${subs ? '' : ' on'}`} aria-pressed={!subs} onClick={() => elegir(voz, '')}>
                    {t('No')}
                  </button>
                  {idioma.subs.map((x) => (
                    <button key={x.id} className={`ghost ficha-sub${x.id === subsMarcados ? ' on' : ''}`} aria-pressed={x.id === subsMarcados} onClick={() => elegir(voz, x.id)}>
                      {x.name}
                    </button>
                  ))}
                </p>
                {idioma.aviso && <p className="ficha-cargando">{idioma.aviso}</p>}
              </div>
            )}
            <button className={`ghost ficha-despues${despues ? ' on' : ''}`} aria-pressed={despues} onClick={onDespues}>
              {despues ? t('✓ En «Ver más tarde»') : t('＋ Ver más tarde')}
            </button>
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
