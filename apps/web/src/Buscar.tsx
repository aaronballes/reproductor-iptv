import { useEffect, useRef, useState } from 'react';
import { api, type Channel, type Section } from './api';
import { Cartel, Clock, Logo, Marca, Nombre, useFlechas } from './comun';
import { t } from './i18n';
import { useParental } from './parental';

const GRUPOS: { id: Section; label: string }[] = [
  { id: 'live', label: 'TV en directo' },
  { id: 'movie', label: 'Películas' },
  { id: 'series', label: 'Series' },
];

const POR_GRUPO = 20;

type Resultados = Record<Section, { total: number; items: Channel[] }>;

/**
 * Buscador de todo: canales, películas y series a la vez, por su nombre. Con el mando, OK en el
 * cuadro abre el teclado de la tele y ▼ baja a los resultados.
 */
export function Buscar({
  tv,
  onOpen,
  onClose,
}: {
  tv: boolean;
  onOpen: (ch: Channel) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const [res, setRes] = useState<Resultados | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [intento, setIntento] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const parental = useParental();
  useFlechas(onClose);

  useEffect(() => {
    input.current?.focus();
  }, []);

  useEffect(() => {
    const texto = q.trim();
    if (texto.length < 2) {
      setRes(null);
      setBusy(false);
      return;
    }
    let stale = false;
    setBusy(true);
    const timer = setTimeout(() => {
      Promise.all(GRUPOS.map((g) => api.channels({ section: g.id, q: texto, limit: POR_GRUPO })))
        .then(([live, movie, series]) => {
          if (stale) return;
          setError('');
          setRes({ live, movie, series });
        })
        .catch((e: Error) => !stale && setError(e.message))
        .finally(() => !stale && setBusy(false));
    }, 300);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [q, parental, intento]);

  const nada = res && GRUPOS.every((g) => res[g.id].total === 0);

  return (
    <div className="home buscar">
      <header>
        <button className="ghost home-btn" title={t('Volver al inicio')} onClick={onClose}>
          {t('← Inicio')}
        </button>
        <span className="brand">
          <Marca />
          <Nombre />
        </span>
        <span className="now" />
        <Clock />
      </header>
      <div className="buscar-cuerpo">
        <h1>{t('Buscar')}</h1>
        <form onSubmit={(e) => e.preventDefault()}>
          <input
            ref={input}
            type="search"
            name="buscar"
            aria-label={t('Nombre del canal, la película o la serie')}
            enterKeyHint="search"
            autoComplete="off"
            placeholder={t('Nombre del canal, la película o la serie')}
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </form>
        {tv && <p className="hint">{t('OK escribir · ▼ ir a los resultados · Atrás volver al inicio')}</p>}
        {error && (
          <div className="error-lista" role="alert">
            <p className="error">{error}</p>
            <button
              className="reintentar"
              onClick={() => {
                setError('');
                setIntento((n) => n + 1);
                input.current?.focus();
              }}
            >
              {t('Reintentar')}
            </button>
          </div>
        )}
        {!res && !error && q.trim().length < 2 && (
          <p className="empty">{t('Escribe al menos dos letras. Busca a la vez en TV en directo, películas y series.')}</p>
        )}
        {busy && !res && !error && <p className="empty">{t('Buscando…')}</p>}
        {nada && !busy && <p className="empty">{t('No hay nada que se llame así. Prueba con otra palabra.')}</p>}
        {res &&
          GRUPOS.filter((g) => res[g.id].total > 0).map((g) => (
            <section key={g.id} className="buscar-grupo">
              <h2>
                {t(g.label)} <span className="count">{res[g.id].total}</span>
              </h2>
              <ul className={g.id === 'live' ? 'channels' : 'channels carteles'}>
                {res[g.id].items.map((ch) => (
                  <li key={ch.id}>
                    <button className="channel" onClick={() => onOpen(ch)}>
                      {ch.section === 'live' ? (
                        <>
                          <Logo name={ch.name} logo={ch.logo} />
                          <span className="info">
                            <span className="name">{ch.name}</span>
                            {ch.category && <span className="prog">{ch.category}</span>}
                          </span>
                        </>
                      ) : (
                        <Cartel name={ch.name} logo={ch.logo} rating={ch.rating} sub={ch.category} />
                      )}
                    </button>
                  </li>
                ))}
              </ul>
              {res[g.id].total > res[g.id].items.length && (
                <p className="empty">
                  {t('Y {n} más. Escribe más letras para afinar.', { n: res[g.id].total - res[g.id].items.length })}
                </p>
              )}
            </section>
          ))}
      </div>
    </div>
  );
}
