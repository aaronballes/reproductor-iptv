import { BotonVerTele } from './BarraTele';
import { type FocusEvent, type ReactElement, type RefObject, useEffect, useRef, useState } from 'react';
import { api, type Channel, type Media, type Section } from './api';
import { SourceSettings } from './Source';
import { detectTv, saveTv } from './tv';
import { Cartel, Clock, deEstaLista, leer, Logo, Marca, Nombre, useFlechas, type Progress } from './comun';
import { clave, type Perfil } from './perfil';
import { Avatar } from './Perfiles';
import { install, onInstallChange } from './instalar';
import { region, t } from './i18n';
import { actualizar, alActualizacion, nativo, type Actualizacion } from './nativo';
import { activoPremium, conPremium, diasPrueba, usePremium, verPremium } from './premium';
import { visibles } from './visibles';
import { FilaAvisos } from './Avisos';
import { hayOcultas } from './parental';
import { estadoCompartir, puedeCompartir, type EstadoCompartir } from './wifi';
import { CompartirWifi } from './Compartir';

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

/** Último sitio del inicio en el que se estuvo, para volver a él al regresar de una sección. */
let ultimoSitio: { perfil: string; grupo: string; texto: string; i: number } | null = null;

const textoDe = (el: Element) => (el.querySelector('.name, .home-card-name') || el).textContent || '';
const botonesDe = (grupo: Element) => Array.prototype.slice.call(grupo.querySelectorAll('button')) as HTMLElement[];
/** Las filas se llaman por su título; lo de arriba y los cuatro recuadros, por su clase. */
const nombreGrupo = (grupo: Element) => {
  const h2 = grupo.querySelector('h2');
  return (h2 && h2.textContent) || grupo.className;
};
const GRUPOS = '.home-top, .home-tiles, .home-row';

/** Pantalla de inicio: lo primero que se ve al abrir la app, sin tener que entrar con usuario. */
export function Home({
  onPick,
  onSearch,
  onGuia,
  onOpenChannel,
  onOpenMedia,
  onEnlace,
  onAjustes,
  admin,
  onLogout,
  perfil,
  onPerfiles,
  aviso,
  sinEnlace,
  lista,
  sinLista,
}: {
  /** Todavía no hay ninguna lista: solo se explica cómo añadirla. */
  sinLista: boolean;
  /** Nombre de la lista que se usa, si hay varias guardadas. */
  lista?: string;
  /** Abierta desde otro aparato con «Compartir en la wifi»: el enlace solo se cambia en la app. */
  sinEnlace?: boolean;
  /** Algo que contar al llegar al inicio (que se paró con el temporizador, por ejemplo). */
  aviso?: string;
  perfil: Perfil;
  onPerfiles: () => void;
  onPick: (section: Section) => void;
  onSearch: () => void;
  onGuia: () => void;
  onOpenChannel: (ch: Channel) => void;
  onOpenMedia: (m: Media) => void;
  onEnlace: () => void;
  onAjustes: () => void;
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
  // Versión de Google Play: días de prueba o botón para comprar Premium.
  const premium = usePremium();
  const acaba = premium && !premium.comprado ? diasPrueba(premium) : 0;
  // App de Android: «Compartir en la wifi».
  const [compartirAbierto, setCompartirAbierto] = useState(false);
  const [compartiendo, setCompartiendo] = useState<EstadoCompartir | null>(() => (puedeCompartir() ? estadoCompartir() : null));

  useEffect(() => {
    document.documentElement.classList.toggle('tv', tv);
  }, [tv]);

  const raiz = useRef<HTMLDivElement>(null);
  // Al volver de una sección, el foco (y lo que se ve) se queda en lo que se había elegido. Las filas
  // llegan un poco después: se espera a la suya, salvo que ya se haya tocado algo.
  const volverA = useRef(ultimoSitio && ultimoSitio.perfil === perfil.id ? ultimoSitio : null);
  useEffect(() => {
    first.current?.focus();
    const olvidar = () => (volverA.current = null);
    document.addEventListener('keydown', olvidar, true);
    document.addEventListener('touchstart', olvidar);
    document.addEventListener('mousedown', olvidar);
    return () => {
      document.removeEventListener('keydown', olvidar, true);
      document.removeEventListener('touchstart', olvidar);
      document.removeEventListener('mousedown', olvidar);
    };
  }, []);

  // Con el mando (o las flechas del teclado) se pasa de un recuadro a otro.
  useFlechas();

  // Seguir viendo y favoritos de este aparato.
  const [guardados] = useState(() => leer<Media[]>(clave('recientes'), []).filter((m) => m && m.id && m.src && deEstaLista(m.id)));
  // Con el control parental, lo visto de categorías bloqueadas no se enseña.
  const [recientes, setRecientes] = useState<Media[]>(() => (hayOcultas() ? [] : guardados));
  useEffect(() => {
    if (!hayOcultas()) return;
    let stale = false;
    void visibles(guardados).then((l) => !stale && setRecientes(l));
    return () => {
      stale = true;
    };
  }, [guardados]);
  const [progreso] = useState(() => leer<Record<string, Progress>>(clave('progress'), {}));
  const ultimo = recientes.find((m) => m.live);
  const [favoritos, setFavoritos] = useState<Channel[]>([]);
  // Novedades: lo último que ha añadido el proveedor (si dice cuándo, como Xtream).
  const [nuevas, setNuevas] = useState<{ movie: Channel[]; series: Channel[] }>({ movie: [], series: [] });
  useEffect(() => {
    let stale = false;
    const pedir = (section: Section) =>
      api.channels({ section, orden: 'nuevos', limit: 15 }).then((r) => r.items, () => [] as Channel[]);
    Promise.all([pedir('movie'), pedir('series')]).then(([movie, series]) => {
      if (!stale) setNuevas({ movie, series });
    });
    return () => {
      stale = true;
    };
  }, []);
  // «Ver más tarde»: películas y series guardadas para otro día, la última guardada primero.
  const [despues, setDespues] = useState<Channel[]>([]);
  useEffect(() => {
    const ids = leer<string[]>(clave('despues'), []);
    if (!Array.isArray(ids) || !ids.length) return;
    let stale = false;
    Promise.all(
      (['movie', 'series'] as Section[]).map((section) =>
        api.channels({ section, ids, limit: 100 }).then((r) => r.items, () => [] as Channel[]),
      ),
    ).then((partes) => {
      if (stale) return;
      const orden = (ch: Channel) => ids.indexOf(ch.id);
      setDespues(([] as Channel[]).concat(...partes).sort((a, b) => orden(b) - orden(a)));
    });
    return () => {
      stale = true;
    };
  }, []);
  useEffect(() => {
    const ids = leer<string[]>(clave('favs'), []);
    if (!ids.length) return;
    let stale = false;
    Promise.all(
      (['live', 'movie', 'series'] as Section[]).map((section) =>
        api.channels({ section, ids, limit: 100 }).then((r) => r.items, () => [] as Channel[]),
      ),
    ).then((partes) => {
      if (stale) return;
      const todos = ([] as Channel[]).concat(...partes);
      // Primero los últimos que se marcaron.
      const orden = (ch: Channel) => ids.indexOf(ch.id);
      setFavoritos(todos.sort((a, b) => orden(b) - orden(a)));
    });
    return () => {
      stale = true;
    };
  }, []);

  useEffect(() => {
    const s = volverA.current;
    if (!s || !raiz.current || document.querySelector('dialog[open]')) return;
    const grupo = (Array.prototype.slice.call(raiz.current.querySelectorAll(GRUPOS)) as Element[]).filter((g) => nombreGrupo(g) === s.grupo)[0];
    if (!grupo) return;
    const botones = botonesDe(grupo);
    const el = botones.filter((b) => textoDe(b) === s.texto)[0] || botones[Math.min(s.i, botones.length - 1)];
    volverA.current = null;
    if (el) el.focus();
  }, [recientes, despues, nuevas, favoritos]);
  const apuntarSitio = (e: FocusEvent<HTMLElement>) => {
    const grupo = e.target.closest(GRUPOS);
    if (grupo) ultimoSitio = { perfil: perfil.id, grupo: nombreGrupo(grupo), texto: textoDe(e.target), i: botonesDe(grupo).indexOf(e.target) };
  };

  return (
    // data-salir: en la app de Fire TV, «atrás» aquí sale de la app.
    <div className="home" data-salir="" ref={raiz} onFocus={apuntarSitio}>
      <header>
        <span className="brand">
          <Marca />
          <Nombre />
        </span>
        <span className="now" />
        <Clock />
        <button className="ghost perfil-btn" title={t('Cambiar de perfil')} onClick={onPerfiles}>
          <Avatar perfil={perfil} />
          <span className="perfil-btn-nombre">{perfil.nombre}</span>
        </button>
        {/* Encendido se puede abrir siempre: al acabar la prueba hay que poder apagarlo. */}
        {compartiendo && (
          <button className="ghost compartir-btn" title={t('Ver esta app desde el navegador de otro aparato de la wifi')} onClick={() => (compartiendo.activo || compartiendo.pedido || conPremium('tele')) && setCompartirAbierto(true)}>
            {t('Compartir en la wifi')}
          </button>
        )}
        <button className="ghost ajustes-btn" title={t('Tamaño de letra, voz, subtítulos y copia de seguridad')} onClick={onAjustes}>
          {t('Ajustes')}
        </button>
        {premium && !premium.comprado && (
          <button className="ghost premium-btn" title={t('Qué da Premium y cuánto cuesta')} onClick={() => verPremium()}>
            {activoPremium(premium) ? t('Premium: prueba, {n} d', { n: diasPrueba(premium) }) : t('Premium')}
          </button>
        )}
        {canInstall && (
          <button className="ghost" title={t('Instalar en este aparato como una aplicación más')} onClick={install}>
            {t('Instalar app')}
          </button>
        )}
        {/* En la app lo decide el aparato (Fire TV con mando; móvil o tableta con el dedo). */}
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
      {acaba > 0 && acaba <= 2 && (
        <p className="hint-text premium-acaba" role="status">
          {acaba === 1
            ? t('La prueba de Premium acaba en menos de un día. No se cobra nada y tus canales se siguen viendo gratis.')
            : t('La prueba de Premium acaba en menos de 2 días. No se cobra nada y tus canales se siguen viendo gratis.')}
        </p>
      )}
      {nueva && (
        <div className={`update-note ${nueva.estado}`} role="status">
          <span>
            {nueva.estado === 'disponible'
              ? t('Hay una versión nueva de la app ({v}).', { v: nueva.version })
              : nueva.estado === 'descargando'
                ? t('Descargando la versión nueva… Cuando termine, el aparato te pedirá confirmar la instalación.')
                : nueva.mensaje}
          </span>
          {nueva.estado !== 'descargando' && (
            <button onClick={actualizar}>{nueva.estado === 'error' ? t('Reintentar') : t('Actualizar ahora')}</button>
          )}
        </div>
      )}
      {compartiendo && compartiendo.activo && compartiendo.direccion && (
        <div className="update-note compartir-nota" role="status">
          <span>{t('Compartiendo en la wifi: {d} · PIN {pin}', { d: compartiendo.direccion, pin: compartiendo.pin })}</span>
        </div>
      )}
      {compartirAbierto && (
        <CompartirWifi
          onClose={() => {
            setCompartirAbierto(false);
            setCompartiendo(estadoCompartir());
          }}
        />
      )}
      {aviso && (
        <div className="update-note" role="status">
          <span>{aviso}</span>
        </div>
      )}
      {sinLista ? (
        <Bienvenida boton={first} onEnlace={onEnlace} />
      ) : (
      <>
      <h1>{t('¿Qué quieres ver?')}</h1>
      <div className="home-top">
        <button className="home-search" onClick={onSearch}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="10.5" cy="10.5" r="6.5" />
            <path d="M15.5 15.5l5.5 5.5" />
          </svg>
          <span>{t('Buscar un canal, una película o una serie')}</span>
        </button>
        <button className="home-guia" title={t('Lo que echan ahora y después en todos los canales')} onClick={onGuia}>
          {t('Guía')}
        </button>
        <BotonVerTele className="home-guia" />
        {ultimo && (
          <button className="home-volver" title={t('Volver al último canal que viste')} onClick={() => onOpenMedia(ultimo)}>
            <span className="home-volver-label">{t('Volver a')}</span>
            <strong>{ultimo.name}</strong>
          </button>
        )}
      </div>
      <div className="home-tiles">
        {HOME_ITEMS.filter((item) => !(sinEnlace && item.id === 'enlace')).map((item, i) => (
          <button
            key={item.id}
            ref={i === 0 ? first : undefined}
            className={`home-tile home-tile-${item.id}`}
            onClick={() => (item.id === 'enlace' ? onEnlace() : onPick(item.id))}
          >
            <span className="home-icon">{ICONS[item.id]}</span>
            <span className="home-label">{t(item.label)}</span>
            <span className="home-text">
              {item.id === 'enlace' && lista ? t('Viendo «{lista}». Entra para cambiar de lista.', { lista }) : t(item.text)}
            </span>
          </button>
        ))}
      </div>
      {recientes.length > 0 && (
        <section className="home-row">
          <h2>{t('Seguir viendo')}</h2>
          <div className="home-row-items">
            {recientes.map((m) => {
              const ep = m.id.indexOf('/') >= 0;
              const parts = m.name.split(' · ');
              return (
                <button key={m.id} className={m.live ? 'home-card' : 'home-card cartel'} onClick={() => onOpenMedia(m)}>
                  {m.live ? (
                    <>
                      <Logo name={m.name} logo={m.logo} />
                      <span className="home-card-name">{m.name}</span>
                      <span className="home-card-sub">{t('En directo')}</span>
                    </>
                  ) : (
                    <Cartel
                      name={ep ? parts[0] : m.name}
                      logo={m.logo}
                      sub={ep ? parts.slice(1).join(' · ') : t('Película')}
                      p={progreso[m.id]}
                    />
                  )}
                </button>
              );
            })}
          </div>
        </section>
      )}
      <FilaAvisos />
      {despues.length > 0 && (
        <section className="home-row home-despues">
          <h2>{t('Ver más tarde')}</h2>
          <div className="home-row-items">
            {despues.map((ch) => (
              <button key={ch.id} className="home-card cartel" onClick={() => onOpenChannel(ch)}>
                <Cartel
                  name={ch.name}
                  logo={ch.logo}
                  rating={ch.rating}
                  sub={ch.section === 'movie' ? t('Película') : t('Serie')}
                  p={ch.section === 'movie' ? progreso[ch.id] : undefined}
                />
              </button>
            ))}
          </div>
        </section>
      )}
      {nuevas.movie.length > 0 && (
        <FilaNovedades titulo={t('Películas nuevas')} items={nuevas.movie} onOpen={onOpenChannel} />
      )}
      {nuevas.series.length > 0 && (
        <FilaNovedades titulo={t('Series nuevas')} items={nuevas.series} onOpen={onOpenChannel} />
      )}
      {favoritos.length > 0 && (
        <section className="home-row">
          <h2>{t('Favoritos')}</h2>
          <div className="home-row-items">
            {favoritos.map((ch) => (
              <button key={ch.id} className={ch.section === 'live' ? 'home-card' : 'home-card cartel'} onClick={() => onOpenChannel(ch)}>
                {ch.section === 'live' ? (
                  <>
                    <Logo name={ch.name} logo={ch.logo} />
                    <span className="home-card-name">{ch.name}</span>
                    <span className="home-card-sub">{t('Canal')}</span>
                  </>
                ) : (
                  <Cartel name={ch.name} logo={ch.logo} rating={ch.rating} sub={ch.section === 'movie' ? t('Película') : t('Serie')} />
                )}
              </button>
            ))}
          </div>
        </section>
      )}
      </>
      )}
      {tv && <p className="hint">{t('◀▶▲▼ moverse · OK entrar')}</p>}
    </div>
  );
}

/** Primera vez: sin lista no hay nada que ver, así que solo se explica cómo ponerla. */
function Bienvenida({ boton, onEnlace }: { boton: RefObject<HTMLButtonElement>; onEnlace: () => void }) {
  return (
    <section className="bienvenida">
      <Marca className="bienvenida-logo" />
      <h1>{t('Añade tu lista para empezar')}</h1>
      <p>
        {t('Esta app es un reproductor: los canales, las películas y las series los pone la lista de tu proveedor IPTV.')}
      </p>
      <ol>
        <li>{t('Ten a mano lo que te dio tu proveedor: un enlace, o un servidor con usuario y contraseña.')}</li>
        <li>{t('Pulsa el botón y escríbelo, o pega el enlace completo.')}</li>
        <li>{t('Se comprueba en el momento y ya puedes ver tus canales.')}</li>
      </ol>
      <button ref={boton} className="bienvenida-boton" onClick={onEnlace}>
        {t('Añadir tu lista')}
      </button>
    </section>
  );
}

/** Día en que el proveedor añadió algo: «5 dic.». */
const diaDe = (segundos: number) => {
  try {
    return new Date(segundos * 1000).toLocaleDateString(region, { day: 'numeric', month: 'short' });
  } catch {
    return '';
  }
};

/** Fila del inicio con lo último que ha añadido el proveedor. */
function FilaNovedades({ titulo, items, onOpen }: { titulo: string; items: Channel[]; onOpen: (ch: Channel) => void }) {
  return (
    <section className="home-row home-novedades">
      <h2>{titulo}</h2>
      <div className="home-row-items">
        {items.map((ch) => (
          <button key={ch.id} className="home-card cartel" onClick={() => onOpen(ch)}>
            <Cartel
              name={ch.name}
              logo={ch.logo}
              rating={ch.rating}
              sub={ch.added ? t('Añadida el {dia}', { dia: diaDe(ch.added) }) : ch.category}
            />
          </button>
        ))}
      </div>
    </section>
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
              aria-label={t('Contraseña de administrador')}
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
