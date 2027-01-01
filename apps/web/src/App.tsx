import { forwardRef, lazy, memo, type MutableRefObject, type ReactNode, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  api,
  type Category,
  type Channel,
  type Episode,
  type Media,
  type Orden,
  type Programme,
  type Section,
} from './api';
import { FiltroCategoria } from './FiltroCategoria';
import { Guide, hhmm, onAir, progress } from './Guide';
import { Enlace, Home } from './Home';
import { channelStep, detectTv, dialogoAbierto, digitOf, esCanalAnterior, isBack, isOk, isTextInput, keyDir, moveFocus, mueveCursor, saveTv } from './tv';
import type { PlayerHandle } from './Player';
import { install, onInstallChange } from './instalar';
import { getSubLang, getVoice, setSubLang, setVoice, t, subLabel, voiceLabel } from './i18n';
import { Acceso, accesoGuardado, olvidarAcceso } from './Acceso';
import { alAviso, alCerrar, direccion, hayPantallita, nativo, pantallita, reproducir, sitioPantallita, tienda, type Cierre, type Reproduccion } from './nativo';
import { Cartel, CartelCategoria, Clock, deEstaLista, leer, ponerListaActiva, Logo, Marca, Nombre, Watched, type Progress } from './comun';
import { Buscar } from './Buscar';
import { Parrilla } from './Parrilla';
import { bloqueada, hayOcultas, ocultas, pedirPin, useParental } from './parental';
import { visibles } from './visibles';
import { avisado } from './avisos';
import { AvisoPrograma, buscarCanal } from './Avisos';
import { Perfiles } from './Perfiles';
import { clave, claves, nombreDe, olvidarPerfilElegido, perfilInicial, usarPerfil } from './perfil';
import { ajustes } from './ajustes';
import { hayIdsViejos, pasarIds } from './migrar';
import { AjustesApp, CopiaSeguridad } from './Ajustes';
import { Ficha } from './Ficha';
import { activoPremium, conPremium, usePremium, verPremium } from './premium';
import { informar, puedeMandar, useTeleEscucha, type OrdenAccion } from './mando';
import { BarraTele, BotonTele, BotonVerTele } from './BarraTele';
import { EnvioCtx, useEnvio, type Envio, type Local, type Pedir } from './envio';
import { useCompartir, VerEnTele } from './VerEnTele';
import { dejarDeEnviar, direccionLocal, enviarALaTele, pausaEnLaTele, segundoEnLaTele, useCast } from './cast';

/**
 * El reproductor web pesa el doble que el resto de la app. Se pide nada más abrir, pero sin esperar a
 * tenerlo para enseñar el inicio; en la app de Android, que tiene el suyo, no se pide nunca.
 */
const cargaPlayer = nativo ? null : import('./Player');
// Un fallo al pedirlo lo cuenta <SinPlayer> cuando hace falta el vídeo.
if (cargaPlayer) cargaPlayer.catch(() => {});
const SinPlayer = forwardRef<PlayerHandle, { children?: ReactNode }>(function SinPlayer(_p, _ref) {
  return (
    <div className="player">
      <p className="player-msg error">{t('No se ha podido cargar el reproductor. Comprueba la conexión y vuelve a abrir la app.')}</p>
    </div>
  );
});
type PlayerWeb = (typeof import('./Player'))['Player'];
const Player = lazy<PlayerWeb>(() =>
  (cargaPlayer || import('./Player')).then((m) => ({ default: m.Player }), () => ({ default: SinPlayer as unknown as PlayerWeb })),
);

const FAVS = '★ Favoritos';
/** Películas y series guardadas para otro día. */
const LATER = '⏱ Ver más tarde';
const ALL = 'Todos';
// En películas y series se empieza eligiendo categoría.
const PICK = '';
/** Así llama catalogo.ts a lo que viene sin categoría. */
const SIN_CATEGORIA = 'Sin categoría';

// Los textos se traducen al pintarlos, con t().
const SECTIONS: { id: Section; label: string; search: string; none: string }[] = [
  { id: 'live', label: 'TV en directo', search: 'Buscar canal…', none: 'canales' },
  { id: 'movie', label: 'Películas', search: 'Buscar película…', none: 'películas' },
  { id: 'series', label: 'Series', search: 'Buscar serie…', none: 'series' },
];

const ORDENES: { id: Orden; label: string }[] = [
  { id: '', label: 'Orden del proveedor' },
  { id: 'fecha', label: 'Lo último añadido' },
  { id: 'nota', label: 'Mejor valoradas' },
  { id: 'nombre', label: 'De la A a la Z' },
];

const SEEK_STEP = 10;

/** "Todos" y "Favoritos" son nuestros y se traducen; las categorías del proveedor, no. */
const label = (name: string) => (name === ALL || name === FAVS || name === SIN_CATEGORIA ? t(name) : name);

/** Un capítulo sin título lo llama la app «Capítulo N»: eso sí se traduce. */
const nombreCapitulo = (name: string) => {
  const m = name.match(/^Capítulo (\d+)$/);
  return m ? t('Capítulo {n}', { n: m[1] }) : name;
};

/** Lo que hace falta de una serie para enseñar y poner sus capítulos. */
type SerieRef = { id: string; name: string; logo?: string };

const channelMedia = (ch: Channel): Media => ({
  id: ch.id,
  name: ch.name,
  kind: ch.kind,
  src: `/api/stream/${ch.id}`,
  live: ch.section !== 'movie',
  logo: ch.logo || undefined,
});

const episodeMedia = (s: SerieRef, ep: Episode): Media => ({
  id: `${s.id}/${ep.id}`,
  name: `${s.name} · ${t('T{s} E{e}', { s: ep.season, e: ep.episode })} · ${nombreCapitulo(ep.name)}`,
  kind: ep.kind,
  src: `/api/series/${s.id}/${ep.id}`,
  live: false,
  logo: s.logo || undefined,
});

/** Lo que se pide al entrar en una sección desde el inicio o el buscador. */
export interface Inicio {
  /** Ponerlo a ver nada más entrar. */
  play?: Media;
  /** Abrir los capítulos de esta serie (y, si hay play, ese capítulo). */
  serie?: SerieRef;
  /** Volver a abrirlo aunque ya se esté viendo (ha cambiado el idioma). */
  denuevo?: boolean;
  /** Segundo por el que iba en el móvil y cuántos segundos hace. */
  desde?: number;
  hace?: number;
  /** Enseñar la ficha de esta película o serie. */
  ficha?: Channel;
}

/** Temporizador para dormir: cuándo se para y cuántos minutos se eligieron. */
export interface Sueno {
  fin: number;
  min: number;
}
const SUENO_MINUTOS = [30, 60, 90];
/**
 * Botón «Dormir» de la cabecera. Desactivado de momento (lo pidió el dueño, 2026-12).
 * Sin el botón no se pone nunca el temporizador, así que tampoco llega al reproductor de Android.
 * Para recuperarlo basta con ponerlo a true (y DORMIR a true en pruebas/e2e.cjs).
 */
const CON_DORMIR = false;
/** Un minuto (las pruebas lo acortan para no esperar media hora). */
const minuto = () => (window as Window & { __IPTV_MINUTO__?: number }).__IPTV_MINUTO__ || 60_000;
/** Antes de parar se avisa durante el último minuto. */
const SUENO_AVISO = 60_000;

/** Entrar en una sección (n cambia en cada entrada, aunque sea la misma). */
interface Pedido {
  n: number;
  section: Section;
  inicio: Inicio | null;
}

/** Qué hacer al elegir algo suelto (del buscador o de favoritos): un canal, una película o una serie. */
const inicioDe = (ch: Channel): Inicio => (ch.section === 'live' ? { play: channelMedia(ch) } : { ficha: ch });

/** Sección de algo visto antes: canal, película o capítulo ("serie/capítulo"). */
const seccionDe = (m: Media): Section => (m.id.indexOf('/') >= 0 ? 'series' : m.live ? 'live' : 'movie');

/** Volver a ver algo de «Seguir viendo»: un capítulo abre también su serie. */
const inicioDeMedia = (m: Media): Inicio => {
  const slash = m.id.indexOf('/');
  if (slash < 0) return { play: m };
  return { play: m, serie: { id: m.id.slice(0, slash), name: m.name.split(' · ')[0], logo: m.logo } };
};

/** Texto para comparar: sin mayúsculas ni tildes. */
const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

// Lo que los proveedores añaden al nombre para distinguir calidades o copias del mismo canal.
const CALIDAD = /\b(u?hd|fhd|qhd|sd|4k|8k|hevc|h\.?26[45]|\d{3,4}p|\d{2}fps|backup|alt|raw|vip|multi|dual)\b/g;

/** Nombre del canal sin la calidad: «ES: La 1 FHD» y «La 1 HD (backup)» dan «la 1». */
export const baseName = (name: string) =>
  fold(name)
    .replace(/\(.*?\)|\[.*?\]/g, ' ')
    .replace(/^[a-z]{2,3}\s*[:|]\s*/, ' ')
    .replace(CALIDAD, ' ')
    .replace(/[^a-z0-9ñ+]+/g, ' ')
    .trim();

const MAX_RECIENTES = 12;
/** Un capítulo cuenta como su serie: en recientes sale una vez, con el último que se vio. */
const grupoDe = (m: Media) => m.id.split('/')[0];
const masReciente = (list: Media[], m: Media) =>
  [m].concat((Array.isArray(list) ? list : []).filter((x) => x && x.id && grupoDe(x) !== grupoDe(m))).slice(0, MAX_RECIENTES);

/** El último canal en directo que se vio de la lista que se usa. */
/** Tele: grupo de canales en el que se estaba. Si ahora está bloqueado, todos. */
const grupoGuardado = (): string => {
  const g = leer<string>(clave('grupo'), ALL);
  return typeof g !== 'string' || bloqueada('live', g) ? ALL : g;
};

const ultimoCanal = (): Media | undefined => {
  const lista = leer<Media[]>(clave('recientes'), []);
  return (Array.isArray(lista) ? lista : []).filter((m) => m && m.id && m.src && m.live && m.id.indexOf('/') < 0 && deEstaLista(m.id))[0];
};

/** Lo guardado por versiones anteriores era un canal sin dirección: se completa. */
const normalize = (m: Partial<Media> | null): Media | null =>
  m && m.id ? { name: '', kind: 'hls', ...m, id: m.id, src: m.src || `/api/stream/${m.id}`, live: m.live ?? true } : null;

const clock = (t: number) => {
  if (!isFinite(t)) return '';
  const s = Math.floor(t % 60);
  const m = Math.floor(t / 60) % 60;
  const h = Math.floor(t / 3600);
  return `${h ? `${h}:${m < 10 ? '0' : ''}` : ''}${m}:${s < 10 ? '0' : ''}${s}`;
};

const MAX_PROGRESS = 300;
const UP_NEXT_SECS = 10;

/** Lo apuntado, con lo que dice el móvil de por dónde iba si es más reciente. null si no cambia nada. */
function conDesde(todo: Record<string, Progress>, inicio: Inicio | null): Record<string, Progress> | null {
  const m = inicio && inicio.play;
  if (!m || m.live || inicio!.desde === undefined) return null;
  const mio = todo[m.id];
  const haceMio = mio && mio.at ? (Date.now() - mio.at) / 1000 : Infinity;
  const hace = inicio!.hace === undefined ? Infinity : inicio!.hace;
  if (mio && haceMio <= hace && haceMio !== Infinity) return null;
  return { ...todo, [m.id]: { t: inicio!.desde, d: mio ? mio.d : 0, at: Date.now() } };
}

/** Segundo por el que seguir, o 0 si apenas se empezó o ya se terminó. */
const resumeAt = (p?: Progress) => (p && !p.done && p.t >= 10 ? Math.floor(p.t) : 0);

interface OpenSeries {
  series: SerieRef;
  episodes: Episode[];
  season: number;
}

/** Valor guardado en este aparato. Con start, se empieza por ese en vez de por lo guardado. */
function useStored<T>(key: string, initial: T, start?: T) {
  const [value, setValue] = useState<T>(() => (start !== undefined ? start : leer(key, initial)));
  useEffect(() => localStorage.setItem(key, JSON.stringify(value)), [key, value]);
  return [value, setValue] as const;
}

/**
 * Favoritos, "seguir viendo" y lo último que se vio ya no van por usuario (no hay que entrar
 * con ninguno). Lo guardado antes con un usuario se aprovecha la primera vez.
 */
function migrateStorage() {
  try {
    for (const what of ['favs', 'progress', 'current']) {
      const key = `iptv.${what}`;
      if (localStorage.getItem(key) !== null) continue;
      for (let i = 0; i < localStorage.length; i++) {
        const old = localStorage.key(i);
        if (old && old.indexOf(`${key}.`) === 0) {
          localStorage.setItem(key, localStorage.getItem(old) || '');
          break;
        }
      }
    }
  } catch {
    // Sin almacenamiento no hay nada que aprovechar.
  }
}

export function App() {
  const [session, setSession] = useState<{ authRequired: boolean; admin: boolean; compartida?: boolean; sinLista?: boolean; lista?: string } | undefined>(undefined);
  // Lo primero que se ve es el inicio; desde ahí se entra en una sección.
  const [screen, setScreen] = useState<'main' | 'home' | 'buscar' | 'guia'>('home');
  // Sección en la que entrar y lo que hay que poner o abrir al hacerlo (desde el buscador o el
  // inicio). Mientras exista, la pantalla de canales sigue montada: fuera de ella, el vídeo
  // sigue en el mini reproductor de la esquina.
  const [pedido, setPedido] = useState<Pedido | null>(null);
  // Temporizador para dormir y lo que queda (en ms; se actualiza cada minuto y, al final, cada segundo).
  const [sueno, setSueno] = useState<Sueno | null>(null);
  const [quedan, setQuedan] = useState(0);
  // Se ha parado por el temporizador: se dice en el inicio.
  const [dormido, setDormido] = useState(false);
  useEffect(() => {
    if (!sueno) return;
    const tick = () => {
      const ms = sueno.fin - Date.now();
      if (ms <= 0) {
        setSueno(null);
        // En la app de Android el vídeo va en su reproductor, que se para él solo.
        if (!nativo) {
          setPedido(null);
          setScreen('home');
          setDormido(true);
        }
        return;
      }
      setQuedan(ms <= SUENO_AVISO ? Math.ceil(ms / 1000) * 1000 : Math.ceil(ms / minuto()) * minuto());
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [sueno]);
  const avisoSueno = Boolean(sueno && pedido && !nativo && quedan <= SUENO_AVISO);
  // Durante el aviso, cualquier tecla del mando o del teclado sigue viendo (y quita el temporizador).
  useEffect(() => {
    if (!avisoSueno) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setSueno(null);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [avisoSueno]);
  /** Botón «Dormir»: sin temporizador → 30 → 60 → 90 minutos → sin temporizador. */
  const cambiarSueno = () =>
    setSueno((s) => {
      const i = s ? SUENO_MINUTOS.indexOf(s.min) + 1 : 0;
      if (i >= SUENO_MINUTOS.length) return null;
      setQuedan(SUENO_MINUTOS[i] * minuto());
      return { fin: Date.now() + SUENO_MINUTOS[i] * minuto(), min: SUENO_MINUTOS[i] };
    });
  const [tv] = useState(detectTv);
  const [showEnlace, setShowEnlace] = useState(false);
  const [showAjustes, setShowAjustes] = useState(false);
  // Al bloquear o desbloquear con el control parental, el inicio se vuelve a cargar.
  const parental = useParental();
  // Al cambiar de proveedor la pantalla se vuelve a montar con la lista nueva.
  const [generation, setGeneration] = useState(0);
  // App de Fire TV: pide usuario y contraseña la primera vez en cada aparato (la de Google Play, no).
  const [dentro, setDentro] = useState(() => !nativo || tienda || accesoGuardado());
  // Perfil de quien está viendo (null: hay varios y hay que preguntar).
  const [perfil, setPerfil] = useState<string | null>(perfilInicial);

  // Lo guardado con los números de antes se pasa una vez a los ids nuevos, antes de enseñar nada.
  const [alDia, setAlDia] = useState(() => !hayIdsViejos());
  useEffect(() => {
    if (!alDia && dentro) void pasarIds().then(() => setAlDia(true));
  }, [alDia, dentro]);

  // «Al abrir la app: poner el último canal». Una sola vez, en cuanto se sabe quién va a ver.
  const arrancado = useRef(false);
  useEffect(() => {
    if (arrancado.current || !dentro || !alDia || session === undefined || perfil === null || !nombreDe(perfil)) return;
    arrancado.current = true;
    if (ajustes().arranque !== 'ultimo') return;
    const ultimo = ultimoCanal();
    if (!ultimo) return;
    // Si es de una categoría bloqueada con el control parental, se queda en el inicio.
    void visibles([ultimo]).then((l) => {
      if (!l.length) return;
      setPedido({ n: 1, section: 'live', inicio: { play: ultimo } });
      setScreen('main');
    });
  }, [dentro, alDia, session, perfil]);

  // «Ver en la tele»: en modo tele, lo que se elige en el móvil se pone aquí.
  const listaParaVer = dentro && alDia && session !== undefined && perfil !== null && Boolean(nombreDe(perfil));
  const accionTele = useRef<(a: OrdenAccion) => void>(() => {});
  const alPedir = (a: OrdenAccion) => {
    if (a.accion !== 'parar') {
      accionTele.current(a);
      return;
    }
    setPedido(null);
    setScreen('home');
  };
  useTeleEscucha(tv && listaParaVer, (o) => {
    setDormido(false);
    // Idioma elegido en el móvil: se guarda aquí antes de abrir el vídeo.
    const denuevo = (o.voz !== undefined && o.voz !== getVoice()) || (o.subtitulos !== undefined && o.subtitulos !== getSubLang());
    if (o.voz) setVoice(o.voz);
    if (o.subtitulos !== undefined) setSubLang(o.subtitulos);
    // Lo que hubiera abierto encima taparía el vídeo.
    setShowEnlace(false);
    setShowAjustes(false);
    setPedido((p) => ({ n: (p ? p.n : 0) + 1, section: seccionDe(o.media), inicio: { ...inicioDeMedia(o.media), denuevo, desde: o.desde, hace: o.hace } }));
    setScreen('main');
  }, alPedir);

  // Al revés: este aparato conectado a una tele. Lo que se manda pasa también a «Seguir viendo» (si la
  // pantalla de canales está abierta ya lo hace ella).
  const local = useRef<Local | null>(null);
  const envio = useEnvio(!tv && puedeMandar(), local, (m) => {
    if (local.current || m.id.indexOf('@') >= 0) return;
    const list = leer<Media[]>(clave('recientes'), []);
    try {
      localStorage.setItem(clave('recientes'), JSON.stringify(masReciente(list, m)));
    } catch {
      // No se recordará.
    }
  });

  // Avisos de programas de Android («Ver ahora» en la notificación o encima del vídeo).
  useEffect(() => {
    if (!listaParaVer) return;
    return alAviso((id) => {
      avisado(id);
      void buscarCanal(id).then((m) => {
        if (!m) return;
        setPedido((p) => ({ n: (p ? p.n : 0) + 1, section: 'live', inicio: { play: m } }));
        setScreen('main');
      });
    }, avisado);
  }, [listaParaVer]);

  useEffect(() => {
    migrateStorage();
    api
      .session()
      .then((s) => {
        ponerListaActiva(s.listaId);
        setSession(s);
      })
      .catch(() => setSession({ authRequired: true, admin: false }));
  }, []);

  if (!dentro) return <Acceso onDentro={() => setDentro(true)} />;
  if (!alDia) return <p className="preparando">{t('Preparando tus favoritos y lo que has visto…')}</p>;
  if (session === undefined) return null;
  if (perfil === null || !nombreDe(perfil)) {
    return (
      <Perfiles
        actual={perfil}
        onElegir={(id) => {
          usarPerfil(id);
          setPerfil(id);
          setScreen('home');
        }}
      />
    );
  }
  const perfilActual = nombreDe(perfil)!;
  const setAdmin = (admin: boolean) => setSession({ ...session, admin });
  const logout = nativo
    ? () => {
        olvidarAcceso();
        olvidarPerfilElegido();
        setPedido(null);
        setPerfil(perfilInicial());
        setScreen('home');
        setDentro(false);
      }
    : () => api.logout().then(() => setAdmin(false), () => setAdmin(false));
  // El botón «Salir»: en la web cierra la sesión de administrador; en la app, la entrada.
  const canLogout = nativo ? !tienda : session.admin;
  const enlace = showEnlace && (
    <Enlace
      admin={session.admin}
      authRequired={session.authRequired}
      onAdmin={setAdmin}
      onClose={() => setShowEnlace(false)}
      onSaved={() => {
        // Con otra lista, lo que se estaba viendo ya no vale.
        try {
          for (const key of claves('current')) localStorage.removeItem(key);
        } catch {
          // Nada que borrar.
        }
        api
          .session()
          .then((s) => {
            ponerListaActiva(s.listaId);
            setSession(s);
            // La primera lista: se va derecho a lo que trae, sin tener que cerrar la ventana.
            if (session.sinLista && !s.sinLista) setShowEnlace(false);
          })
          .catch(() => {})
          .then(() => {
            setPedido((p) => (p && screen === 'main' ? { n: p.n + 1, section: p.section, inicio: null } : null));
            setGeneration((n) => n + 1);
          });
      }}
    />
  );
  const conMini = Boolean(pedido) && screen !== 'main' && !nativo && !envio.destino;
  document.documentElement.classList.toggle('con-mini', conMini);
  const enter = (section: Section, what: Inicio | null = null) => {
    setDormido(false);
    // Con una tele conectada, un canal o una película se pone allí sin salir de donde se está.
    if (envio.destino && what && what.play) {
      envio.poner(what.play);
      return;
    }
    setPedido((p) => ({ n: (p ? p.n : 0) + 1, section, inicio: what }));
    setScreen('main');
  };
  /** «Verlo aquí»: la tele ya ha parado y se sigue aquí. */
  const verAqui = (m: Media) => {
    setPedido((p) => ({ n: (p ? p.n : 0) + 1, section: seccionDe(m), inicio: { ...inicioDeMedia(m), denuevo: true } }));
    setScreen('main');
  };
  // En la app de Android el vídeo va en su propio reproductor: al salir de la lista no queda nada.
  const toHome = () => {
    if (nativo) setPedido(null);
    setScreen('home');
  };
  const irAGuia = () => {
    if (!conPremium('guia')) return;
    if (nativo) setPedido(null);
    setScreen('guia');
  };
  return (
    <EnvioCtx.Provider value={envio}>
      {screen === 'home' ? (
        <Home
          key={`${generation}-${parental}`}
          lista={session.lista}
          sinLista={Boolean(session.sinLista)}
          onPick={(section) => enter(section)}
          onSearch={() => setScreen('buscar')}
          onGuia={irAGuia}
          onOpenChannel={(ch) => enter(ch.section, inicioDe(ch))}
          onOpenMedia={(m) => enter(seccionDe(m), inicioDeMedia(m))}
          perfil={perfilActual}
          onPerfiles={() => {
            setPedido(null);
            olvidarPerfilElegido();
            setPerfil(null);
          }}
          onEnlace={() => setShowEnlace(true)}
          onAjustes={() => setShowAjustes(true)}
          admin={canLogout}
          onLogout={logout}
          aviso={dormido ? t('Se ha parado la reproducción con el temporizador para dormir.') : ''}
          sinEnlace={Boolean(session.compartida)}
        />
      ) : screen === 'buscar' ? (
        <Buscar tv={tv} onOpen={(ch) => enter(ch.section, inicioDe(ch))} onClose={() => setScreen('home')} />
      ) : screen === 'guia' ? (
        <Parrilla tv={tv} onVer={(ch) => enter('live', { play: channelMedia(ch) })} onVerMedia={(m) => enter('live', { play: m })} onClose={() => setScreen('home')} />
      ) : null}
      {pedido && (
        <Main
          key={generation}
          pedido={pedido}
          mini={screen !== 'main'}
          onAmpliar={() => setScreen('main')}
          onCerrar={() => setPedido(null)}
          admin={canLogout}
          onHome={toHome}
          onEnlace={() => setShowEnlace(true)}
          onLogout={logout}
          dialogOpen={showEnlace || showAjustes}
          onAjustes={() => setShowAjustes(true)}
          onGuia={irAGuia}
          compartida={Boolean(session.compartida)}
          accionTele={accionTele}
          envio={envio}
          local={local}
          sueno={sueno}
          quedan={quedan}
          onSueno={cambiarSueno}
          onSuenoNativo={(estado) => {
            // El reproductor de Android ha parado el vídeo o se ha seguido viendo durante el aviso.
            if (estado === 'apagado') {
              setSueno(null);
              setPedido(null);
              setScreen('home');
              setDormido(true);
            } else if (estado === 'cancelado') setSueno(null);
          }}
        />
      )}
      <AvisoPrograma key={perfil} onVer={(m) => enter('live', { play: m })} />
      {avisoSueno && (
        <div className="sueno-aviso" role="alert">
          <span>{t('La reproducción se parará en {n} s por el temporizador para dormir.', { n: Math.round(quedan / 1000) })}</span>
          <button onClick={() => setSueno(null)}>{t('Seguir viendo')}</button>
        </div>
      )}
      {enlace}
      {showAjustes && (
        <AjustesApp onClose={() => setShowAjustes(false)}>
          <CopiaSeguridad />
        </AjustesApp>
      )}
      <BarraTele onAqui={verAqui} />
      {envio.pidiendo && (
        <VerEnTele
          que={envio.pidiendo.que}
          teles={envio.teles}
          compartida={Boolean(session.compartida)}
          onTele={(id) => envio.conectar(id, envio.pidiendo!)}
          onClose={envio.cancelar}
        />
      )}
    </EnvioCtx.Provider>
  );
}

function Main({
  pedido,
  mini,
  onAmpliar,
  onCerrar,
  admin,
  onHome,
  onEnlace,
  onLogout,
  dialogOpen,
  sueno,
  quedan,
  onSueno,
  onSuenoNativo,
  onAjustes,
  onGuia,
  compartida,
  accionTele,
  envio,
  local,
}: {
  pedido: Pedido;
  /** Fuera de la lista (inicio, buscador): solo el vídeo, pequeño, en una esquina. */
  mini: boolean;
  onAmpliar: () => void;
  onCerrar: () => void;
  admin: boolean;
  onHome: () => void;
  onEnlace: () => void;
  onLogout: () => void;
  dialogOpen: boolean;
  sueno: Sueno | null;
  quedan: number;
  onSueno: () => void;
  /** Lo que dice el reproductor de Android del temporizador al cerrarse. */
  onSuenoNativo: (estado: string) => void;
  /** Abre los ajustes de la app (desde los controles de la película en la tele). */
  onAjustes: () => void;
  /** Abre la guía de todos los canales. */
  onGuia: () => void;
  /** Abierta con «Compartir en la wifi» desde la app de Android (allí no hay ffmpeg). */
  compartida: boolean;
  /** Tele: aquí se deja lo que hay que hacer cuando pausan o adelantan desde el móvil. */
  accionTele: MutableRefObject<(a: OrdenAccion) => void>;
  envio: Envio;
  /** Lo que esta pantalla le cuenta a envio.ts. */
  local: MutableRefObject<Local | null>;
}) {
  const parental = useParental();
  const [showGuide, setShowGuide] = useState(false);
  // Sin Premium (versión de Google Play) de la guía solo se ve lo que echan ahora.
  const guiaCompleta = activoPremium(usePremium());
  const abrirGuia = () => {
    if (conPremium('guia')) setShowGuide(true);
  };
  // Guía de los canales cargados: el programa de ahora y el siguiente de cada uno.
  const [epg, setEpg] = useState<Record<string, Programme[]>>({});
  const [now, setNow] = useState(Date.now);
  const epgRequested = useMemo(() => new Map<string, number>(), []);
  const [tv, setTv] = useState(detectTv);
  const [canInstall, setCanInstall] = useState(false);
  useEffect(() => onInstallChange(setCanInstall), []);
  // En la tele, "viendo" es el vídeo a pantalla completa sin lista.
  const [watching, setWatching] = useState(false);
  const [section, setSection] = useState<Section>(pedido.section);
  const [categories, setCategories] = useState<Category[]>([]);
  const [total, setTotal] = useState(0);
  const [loaded, setLoaded] = useState(0);
  const [category, setCategory] = useState(() => (section === 'live' ? (tv ? grupoGuardado() : ALL) : PICK));
  // En la tele se vuelve a entrar en el grupo de canales en el que se estaba.
  useEffect(() => {
    if (tv && section === 'live' && category !== PICK) localStorage.setItem(clave('grupo'), JSON.stringify(category));
  }, [tv, section, category]);
  // Orden de películas y series (se recuerda en este aparato).
  const [orden, setOrden] = useStored<Orden>('iptv.orden', '');
  // Categoría de la que se viene, para dejar el foco en ella al volver.
  const [lastCategory, setLastCategory] = useState('');
  // Ventana para cambiar de categoría desde la propia lista de películas o series.
  const [eligiendoCat, setEligiendoCat] = useState(false);
  const [q, setQ] = useState('');
  const [items, setItems] = useState<Channel[]>([]);
  const [found, setFound] = useState(0);
  const [busy, setBusy] = useState(false);
  // La primera lista ya ha llegado (para cumplir lo pedido al entrar con la lista a mano).
  const [listo, setListo] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<OpenSeries | null>(null);
  // Ficha de la película o serie elegida (antes de ponerla).
  const [ficha, setFicha] = useState<Channel | null>(null);
  // Si se entra a ver algo concreto, se empieza por eso (sin asomar antes lo último que se vio).
  // En «TV en directo», por el último canal, aunque después se haya visto una película.
  const [alEntrar] = useState(() =>
    pedido.inicio ? pedido.inicio.play : pedido.section === 'live' ? ultimoCanal() : undefined,
  );
  // Con el control parental hay que mirar antes si se puede enseñar.
  const [porMirar] = useState(() =>
    pedido.inicio || !hayOcultas() ? null : alEntrar || normalize(leer<Media | null>(clave('current'), null)),
  );
  const [stored, setCurrent] = useStored<Media | null>(clave('current'), null, porMirar ? null : alEntrar);
  useEffect(() => {
    if (porMirar) void visibles([porMirar]).then((l) => l.length && setCurrent((c) => c || porMirar));
  }, [porMirar, setCurrent]);
  const current = useMemo(() => normalize(stored), [stored]);
  // Favoritos, recientes y por dónde va cada cosa son de cada perfil.
  const [favs, setFavs] = useStored<string[]>(clave('favs'), []);
  // «Ver más tarde»: películas y series guardadas para otro día (lo último que se guarda, al final).
  const [despues, setDespues] = useStored<string[]>(clave('despues'), []);
  const [recientes, setRecientes] = useStored<Media[]>(clave('recientes'), []);
  // Lo que se pone a ver pasa al principio de «Seguir viendo» en el inicio.
  useEffect(() => {
    // Lo ya emitido de un canal no: caduca en unos días.
    if (!current || current.id.indexOf('@') >= 0) return;
    const m = current;
    setRecientes((list) =>
      masReciente(list, m),
    );
  }, [current, setRecientes]);
  // Hace reaparecer el rótulo al adelantar o pausar una película.
  const [osdTick, setOsdTick] = useState(0);
  const player = useRef<PlayerHandle>(null);
  const [progresoInicial] = useState(() => conDesde(leer<Record<string, Progress>>(clave('progress'), {}), pedido.inicio) || undefined);
  const [progressMap, setProgressMap] = useStored<Record<string, Progress>>(clave('progress'), {}, progresoInicial);
  const progressRef = useRef(progressMap);
  progressRef.current = progressMap;
  // Siguiente capítulo que va a empezar solo, con la cuenta atrás.
  const [upNext, setUpNext] = useState<{ media: Media; secs: number } | null>(null);
  // Aviso de que se sigue donde se dejó.
  const [resumed, setResumed] = useState<{ id: string; at: number } | null>(null);
  // Viendo una película, el rótulo se refresca cada segundo (tiempo y voz al día).
  const [, setSecond] = useState(0);
  const watchingVod = watching && Boolean(current && !current.live);
  useEffect(() => {
    if (!watchingVod) return;
    const t = setInterval(() => setSecond((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [watchingVod]);

  // Tele: controles de la película o el capítulo. «ver» enseña la barra y el tiempo; «mando»
  // además los botones (pausa, idioma, subtítulos, ajustes…), que se recorren con las flechas.
  const [panel, setPanel] = useState<'no' | 'ver' | 'mando'>('no');
  const panelRef = useRef(panel);
  panelRef.current = panel;
  // Cada toque reinicia la cuenta para esconderlos; foco: botón al que llevar el foco.
  const [toque, setToque] = useState<{ n: number; foco: string }>({ n: 0, foco: '' });
  const [avisoPanel, setAvisoPanel] = useState('');
  const verPanel = useCallback((modo: 'ver' | 'mando', foco = '') => {
    setPanel((p) => (p === 'mando' && modo === 'ver' ? p : modo));
    setToque((x) => ({ n: x.n + 1, foco }));
  }, []);
  // Lista de voces o de subtítulos abierta en los controles (se elige con un clic o con OK).
  const [elegir, setElegir] = useState<'no' | 'voz' | 'subs'>('no');
  const elegirRef = useRef(elegir);
  elegirRef.current = elegir;
  const ocultarPanel = useCallback(() => {
    setPanel('no');
    setElegir('no');
    setAvisoPanel('');
    const a = document.activeElement as HTMLElement | null;
    if (a && a.closest && a.closest('.vod-panel, .live-panel')) a.blur();
  }, []);
  // Tele con puntero (el mando de muchas teles, como las Hisense, mueve una flecha por la
  // pantalla): al moverlo o hacer clic salen los controles con botones grandes.
  useEffect(() => {
    if (!watching || !tv || nativo || mini) return;
    let ultimo = 0;
    let x = -1;
    let y = -1;
    const avisar = () => {
      const ahora = Date.now();
      if (ahora - ultimo < 400) return;
      ultimo = ahora;
      verPanel('mando');
    };
    // El navegador también avisa de un «movimiento» cuando cambia lo que hay debajo de la flecha
    // quieta: solo cuenta si la flecha se ha movido de verdad.
    const mover = (e: MouseEvent) => {
      const quieta = Math.abs(e.clientX - x) < 3 && Math.abs(e.clientY - y) < 3;
      const primera = x < 0;
      x = e.clientX;
      y = e.clientY;
      if (!quieta && !primera) avisar();
    };
    document.addEventListener('mousemove', mover);
    document.addEventListener('mousedown', avisar);
    document.addEventListener('touchstart', avisar);
    return () => {
      document.removeEventListener('mousemove', mover);
      document.removeEventListener('mousedown', avisar);
      document.removeEventListener('touchstart', avisar);
    };
  }, [watching, tv, mini, verPanel]);
  useEffect(() => {
    // Al empezar una película se enseñan un momento, para que se sepa que están.
    if (watchingVod && tv && !nativo) verPanel('ver');
    // Al cambiar de canal con los botones, los botones siguen a la vista.
    else if (!watching) ocultarPanel();
  }, [watchingVod, watching, current && current.id, tv, verPanel, ocultarPanel]);
  useEffect(() => {
    if (panel === 'no') return;
    if (toque.foco) {
      const el = document.querySelector<HTMLElement>(`.vod-panel ${toque.foco}, .live-panel ${toque.foco}`);
      if (el) el.focus();
    }
    // Se esconden solos al rato, salvo con la película en pausa.
    const timer = setTimeout(() => {
      const v = document.querySelector('video');
      if (v && v.paused) return;
      ocultarPanel();
    }, panel === 'mando' ? 8000 : 5000);
    return () => clearTimeout(timer);
  }, [panel, toque, ocultarPanel]);

  const guard = useCallback((err: unknown) => setError((err as Error).message), []);

  const info = SECTIONS.find((x) => x.id === section) ?? SECTIONS[0];

  // «Reintentar» repite lo último que ha fallado: la lista, los capítulos de una serie o «Ver más».
  const reintento = useRef<() => void>(() => {});
  const turnoCategorias = useRef(0);
  const loadCategories = useCallback(() => {
    setError('');
    reintento.current = () => void loadCategories();
    const turno = ++turnoCategorias.current;
    return api
      .categories(section)
      .then((r) => {
        // Ya se ha pasado a otra sección: estas categorías no son las suyas.
        if (turno !== turnoCategorias.current) return;
        setCategories(r.categories);
        setTotal(r.total);
        // El grupo guardado puede no estar ya en la lista del proveedor.
        if (section === 'live')
          setCategory((c) => (c === ALL || c === FAVS || c === PICK || r.categories.some((x) => x.name === c) ? c : ALL));
        setLoaded((n) => n + 1);
      })
      .catch((e) => turno === turnoCategorias.current && guard(e));
  }, [guard, section]);

  useEffect(() => {
    void loadCategories();
  }, [loadCategories]);

  const changeSection = (next: Section) => {
    if (next === section) return;
    setSection(next);
    setCategory(next === 'live' ? (tv ? grupoGuardado() : ALL) : PICK);
    setQ('');
    setItems([]);
    setOpen(null);
  };

  // Tele: los canales entre los que se mueven ▲▼ viendo uno. La lista de la pantalla trae solo los
  // primeros; aquí están los de alrededor del que se ve, sea cual sea su sitio (los busca vecinos()).
  const cerca = useRef<{ clave: string; lista: Channel[]; total: number }>({ clave: '', lista: [], total: 0 });
  const turnoCerca = useRef(0);
  const claveCerca = (q: object) => JSON.stringify([q, loaded, parental]);

  const query = useMemo(() => {
    const o = section === 'live' ? {} : { orden };
    if (category === FAVS) return { section, ids: favs, q, ...o };
    if (category === LATER) return { section, ids: despues, q, ...o };
    return { section, ...o, category: category === ALL || category === PICK ? undefined : category, q };
    // Los favoritos solo cambian la consulta cuando se está viendo esa lista.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section, orden, category, q, category === FAVS ? favs : null, category === LATER ? despues : null]);

  // La última consulta que ya tiene respuesta: hasta entonces no se sabe si la lista está vacía.
  const [respondida, setRespondida] = useState<unknown>(null);
  useEffect(() => {
    let stale = false;
    setBusy(true);
    const t = setTimeout(() => {
      api
        .channels(query)
        .then((r) => {
          if (stale) return;
          // Si se está viendo un canal de más abajo, la lista llega hasta él para poder volver a su sitio.
          const c = cerca.current;
          const i = c.clave === claveCerca(query) ? c.lista.findIndex((ch) => ch.id === currentRef.current?.id) : -1;
          setItems(i >= r.items.length ? c.lista.slice(0, i + 50) : r.items);
          setFound(r.total);
        })
        .catch((e) => !stale && guard(e))
        .finally(() => {
          if (stale) return;
          setBusy(false);
          setRespondida(query);
          setListo(true);
        });
    }, 200);
    return () => {
      stale = true;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, guard, loaded, parental]);

  /** Alarga la lista de la pantalla, si hace falta, para que se vea ese canal. */
  const listaHasta = (lista: Channel[], id: string) => {
    const i = lista.findIndex((ch) => ch.id === id);
    if (i >= 0) setItems((prev) => (prev.length > i ? prev : lista.slice(0, i + 50)));
  };
  /** Pide la lista q hasta pasar de ese canal (como mucho, max). null si no está. */
  const pedirHasta = async (id: string, q: Parameters<typeof api.channels>[0], max: number) => {
    const clave = claveCerca(q);
    let { lista, total } = cerca.current.clave === clave ? cerca.current : { lista: [] as Channel[], total: Infinity };
    let i = lista.findIndex((ch) => ch.id === id);
    while ((i < 0 || i >= lista.length - 50) && lista.length < Math.min(total, max)) {
      const r = await api.channels({ ...q, offset: lista.length, limit: 500 });
      lista = lista.concat(r.items);
      total = r.items.length ? r.total : lista.length;
      i = lista.findIndex((ch) => ch.id === id);
    }
    return i < 0 ? null : { clave, lista, total };
  };
  /**
   * Tele: los canales de alrededor del que se ve, para ▲▼. Si no está en la lista abierta (se ha
   * entrado desde el inicio, el buscador o la guía), se pasa a su categoría: así también se vuelve a ella.
   */
  const vecinos = async (id: string): Promise<Channel[] | null> => {
    const turno = ++turnoCerca.current;
    let c = await pedirHasta(id, query, 1000);
    if (!c) {
      const ch = (await api.channels({ section: 'live', ids: [id], limit: 1 })).items[0];
      if (!ch) return null;
      c = await pedirHasta(id, { section: 'live', category: ch.category, q: '' }, 10000);
      if (!c) return null;
      if (turno === turnoCerca.current) {
        cerca.current = c;
        setQ('');
        setCategory(ch.category);
      }
    } else if (turno === turnoCerca.current) {
      cerca.current = c;
      listaHasta(c.lista, id);
    }
    return c.lista;
  };

  const browsing = section !== 'live' && category === PICK && !q;

  // Lista a la que se le están pidiendo más, para no pedir dos veces lo mismo ni mezclar dos listas.
  const pidiendo = useRef<Channel[] | null>(null);
  const more = () => {
    if (pidiendo.current === items) return;
    pidiendo.current = items;
    api
      .channels({ ...query, offset: items.length })
      .then((r) => {
        // El botón «Ver más» se va al final (o desaparece): el mando sigue por la última de antes.
        const boton = document.activeElement;
        const ultima = document.querySelectorAll<HTMLElement>('.channels > li > .channel')[items.length - 1];
        if (tv && boton && boton.classList.contains('more') && ultima) ultima.focus();
        setItems((prev) => (prev === items ? [...prev, ...r.items] : prev));
      })
      .catch((e) => {
        pidiendo.current = null;
        reintento.current = () => {
          setError('');
          more();
        };
        guard(e);
      });
  };
  // Con el mando, al acercarse al final de los canales o de las carátulas llegan más solos, sin pasar por «Ver más».
  useEffect(() => {
    if (!tv || browsing || open || items.length >= found) return;
    const mirar = () => {
      const lista = document.querySelectorAll('.channels > li');
      const li = document.activeElement?.closest('.channels > li');
      if (li && Array.prototype.indexOf.call(lista, li) >= lista.length - 30) more();
    };
    mirar();
    document.addEventListener('focusin', mirar);
    return () => document.removeEventListener('focusin', mirar);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tv, section, browsing, open, items, found, query]);

  const toggleFav = (id: string) =>
    setFavs((f) => (f.includes(id) ? f.filter((x) => x !== id) : [...f, id]));
  const toggleDespues = (id: string) => {
    // Sin Premium se puede quitar lo que ya estaba guardado, pero no añadir.
    if (!(Array.isArray(despues) && despues.includes(id)) && !conPremium('despues')) return;
    setDespues((l) => (Array.isArray(l) && l.includes(id) ? l.filter((x) => x !== id) : (Array.isArray(l) ? l : []).concat([id])));
  };

  /** Una categoría bloqueada con el control parental pide antes el PIN. */
  const abrirCategoria = (name: string, abrir: () => void) => {
    if (!bloqueada(section, name)) abrir();
    else void pedirPin().then((ok) => ok && abrir());
  };
  const pickCategory = (name: string) => {
    if (section !== 'live') setLastCategory(name);
    setItems([]);
    setCategory(name);
  };
  /** Cambia de categoría desde la lista, sin perder lo escrito en el buscador. */
  const filtrarCategoria = (name: string) => {
    if (name === category) return;
    abrirCategoria(name, () => {
      pickCategory(name);
      // En la tele el foco pasa a la primera carátula (o canal) de la categoría en cuanto llegue.
      if (tv) (document.activeElement as HTMLElement | null)?.blur();
    });
  };

  const saveProgress = useCallback(
    (id: string, p: Progress) => {
      // Una película vista entera sale sola de «Ver más tarde».
      if (p.done && id.indexOf('/') < 0) setDespues((l) => (Array.isArray(l) && l.includes(id) ? l.filter((x) => x !== id) : l));
      setProgressMap((all) => {
        const next = { ...all, [id]: { ...p, at: Date.now() } };
        // Se guarda solo lo último que se ha visto para no llenar el almacenamiento.
        const ids = Object.keys(next);
        if (ids.length > MAX_PROGRESS) for (const old of ids.slice(0, ids.length - MAX_PROGRESS)) delete next[old];
        return next;
      });
    },
    [setProgressMap, setDespues],
  );

  // Seguir viendo: cada pocos segundos se apunta por dónde va la película o el capítulo.
  useEffect(() => {
    if (!current || current.live) return;
    const id = current.id;
    const timer = setInterval(() => {
      const p = player.current;
      const video = document.querySelector('video');
      if (!p || !video || video.paused) return;
      const time = p.time();
      const d = p.duration();
      if (!(time > 0)) return;
      const dur = isFinite(d) && d > 0 ? d : 0;
      saveProgress(id, { t: Math.floor(time), d: Math.floor(dur), done: dur > 0 && time >= dur * 0.95 });
    }, 3000);
    return () => clearInterval(timer);
  }, [current, saveProgress]);

  const startAt = current && !current.live ? resumeAt(progressMap[current.id]) : 0;

  // Enviar a la tele (Chromecast) desde Chrome: mientras tanto el vídeo de aquí se para.
  const cast = useCast(!nativo && !tv);
  const enTele = Boolean(cast.tele) && !nativo;
  const [avisoTele, setAvisoTele] = useState('');
  const enviado = useRef('');
  useEffect(() => {
    if (!avisoTele) return;
    const timer = setTimeout(() => setAvisoTele(''), 10000);
    return () => clearTimeout(timer);
  }, [avisoTele]);
  const enviarTele = () => {
    if (!current) return;
    if (direccionLocal()) {
      setAvisoTele(
        t('La tele no puede abrir esta dirección del ordenador. Abre la app con la dirección de tu red (la que usas en el móvil) o con tu enlace de Tailscale y vuelve a probar.'),
      );
      return;
    }
    enviado.current = current.id + current.src;
    const desde = !current.live && player.current ? player.current.time() : 0;
    enviarALaTele(current, desde).catch((e: Error) => setAvisoTele(e.message));
  };
  // Con la tele conectada, lo que se elija aquí se pone allí.
  useEffect(() => {
    if (!enTele || !current) {
      if (!enTele) enviado.current = '';
      return;
    }
    if (enviado.current === current.id + current.src) return;
    enviado.current = current.id + current.src;
    enviarALaTele(current, startAt).catch((e: Error) => setAvisoTele(e.message));
    // Solo al cambiar lo que se ve o al conectar la tele.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enTele, current]);
  const verAqui = () => {
    // Se sigue aquí por donde iba la tele.
    if (current && !current.live) {
      const s = Math.floor(segundoEnLaTele());
      if (s > 0) saveProgress(current.id, { t: s, d: progressMap[current.id] ? progressMap[current.id].d : 0 });
    }
    dejarDeEnviar();
  };

  // «Ver en la tele» (envio.ts): con una tele conectada, lo que se elige aquí se pone allí y aquí no se
  // reproduce nada.
  const destino = envio.destino;
  const conTele = envio.puede;
  const [compartiendo] = useCompartir(3000, conTele);
  // En cada canal y capítulo, solo si hay una tele a la que mandarlo o se está compartiendo. Con la
  // tele ya conectada basta con tocar el canal.
  const filaTele = conTele && !destino && (envio.teles.length > 0 || compartida || Boolean(compartiendo && compartiendo.pedido));
  local.current = {
    progreso: (id) => progressRef.current[id],
    apuntar: saveProgress,
    viendo: () => (!nativo && !destino && current && player.current ? { media: current, t: current.live ? 0 : player.current.time(), d: current.live ? 0 : player.current.duration() || 0 } : null),
  };
  useEffect(
    () => () => {
      local.current = null;
    },
    [local],
  );
  // La tele ha pasado a otra cosa (el capítulo siguiente, o se ha cambiado con su mando): aquí se sigue.
  const enOtra = destino && envio.media;
  useEffect(() => {
    if (enOtra && (!currentRef.current || currentRef.current.id !== enOtra.id)) setCurrent(enOtra);
  }, [enOtra, setCurrent]);
  /** Los canales de la lista, para pasar al siguiente o al anterior desde el mando. */
  const canalesDe = () => (section === 'live' && !open ? items.map(channelMedia) : []);

  /** Botón «Ver» de la ficha. */
  const verFicha = (f: Channel, desdeElPrincipio: boolean) => {
    setFicha(null);
    // Serie: se abren sus capítulos (con una tele conectada, el que se toque va allí).
    if (f.section === 'series') {
      openSeries(f);
      return;
    }
    if (desdeElPrincipio) {
      saveProgress(f.id, { t: 0, d: 0 });
      progressRef.current = { ...progressRef.current, [f.id]: { t: 0, d: 0, at: Date.now() } };
      // Si ya se estaba viendo (en el mini reproductor), vuelve al principio sin cortar.
      if (current && current.id === f.id) player.current?.seek(0);
    }
    play(channelMedia(f));
  };

  // Tele en el navegador: lo que piden desde el móvil y contarle qué se está viendo. (En la app de
  // Fire TV lo hace su reproductor.)
  accionTele.current = ({ accion, valor }) => {
    const video = document.querySelector('video');
    if (!video || !current) return;
    if (accion === 'pausa') video.pause();
    else if (accion === 'seguir') void Promise.resolve(video.play()).catch(() => {});
    else if (!current.live && player.current) player.current.seek(accion === 'ir' ? valor : player.current.time() + valor);
    if (watching && !current.live) verPanel('ver');
  };
  useEffect(() => {
    if (!tv || nativo) return;
    let clave = '';
    let ultimo = 0;
    let t0 = 0;
    const mirar = () => {
      const m = currentRef.current;
      const video = document.querySelector('video');
      const p = player.current;
      if (!m || !video || !p) return;
      const pausa = video.paused && video.readyState >= 2;
      const pos = m.live ? 0 : p.time();
      const dur = m.live ? 0 : p.duration();
      const ahora = Date.now();
      const cargando = !video.paused && video.readyState < 3;
      const k = `${m.id} ${m.src} ${pausa} ${cargando}`;
      const salto = Math.abs(pos - (t0 + (pausa || m.live ? 0 : (ahora - ultimo) / 1000))) > 3;
      // Al momento si cambia algo; si no, de vez en cuando para que el móvil no se descuadre.
      if (k === clave && !salto && ahora - ultimo < 4000) return;
      clave = k;
      ultimo = ahora;
      t0 = pos;
      informar({ media: m, t: Math.floor(pos) || 0, d: isFinite(dur) && dur > 0 ? Math.floor(dur) : 0, pausa, cargando });
    };
    const timer = setInterval(mirar, 1000);
    return () => {
      clearInterval(timer);
      informar(null);
    };
  }, [tv]);

  // Al cambiar de vídeo: se avisa si se sigue donde se dejó y se olvida la cuenta atrás.
  useEffect(() => {
    setUpNext(null);
    if (!current || current.live || !startAt) {
      setResumed(null);
      return;
    }
    setResumed({ id: current.id, at: startAt });
    const timer = setTimeout(() => setResumed(null), 8000);
    return () => clearTimeout(timer);
    // Solo al cambiar de vídeo, no cada vez que se apunta el progreso.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current]);

  /** Al acabar un capítulo se busca el siguiente (también el primero de la temporada siguiente). */
  const onEnded = () => {
    if (!current || current.live) return;
    const d = player.current ? player.current.duration() : 0;
    saveProgress(current.id, { t: isFinite(d) ? Math.floor(d) : 0, d: isFinite(d) ? Math.floor(d) : 0, done: true });
    const slash = current.id.indexOf('/');
    if (slash < 0) return;
    const sid = current.id.slice(0, slash);
    const epId = current.id.slice(slash + 1);
    const from = current;
    const known = open && open.series.id === sid ? Promise.resolve({ episodes: open.episodes }) : api.series(sid);
    known
      .then(({ episodes }) => {
        const i = episodes.findIndex((ep) => ep.id === epId);
        const ep = i >= 0 ? episodes[i + 1] : undefined;
        if (!ep) return;
        const name = open && open.series.id === sid ? open.series.name : from.name.split(' · ')[0];
        const media = episodeMedia({ id: sid, name } as Channel, ep);
        setUpNext((u) => (u ? u : { media, secs: UP_NEXT_SECS }));
      })
      .catch(() => {});
  };

  // Canales que no han arrancado y aviso de que se ha puesto el mismo canal en otra calidad.
  const probados = useRef(new Set<string>());
  const [cambio, setCambio] = useState('');
  useEffect(() => {
    if (!cambio) return;
    const timer = setTimeout(() => setCambio(''), 10000);
    return () => clearTimeout(timer);
  }, [cambio]);
  const currentRef = useRef(current);
  currentRef.current = current;
  /** El canal no arranca: se busca el mismo con otra calidad («La 1 HD» → «La 1 FHD») y se pone. */
  const onFallo = useCallback(() => {
    const m = currentRef.current;
    if (!m || !m.live || m.id.indexOf('/') >= 0) return;
    probados.current.add(m.id);
    const base = baseName(m.name);
    if (!base) return;
    api
      .channels({ section: 'live', q: base, limit: 100 })
      .then((r) => {
        const alt = r.items.find((ch) => !probados.current.has(ch.id) && baseName(ch.name) === base);
        if (!alt || !currentRef.current || currentRef.current.id !== m.id) return;
        setCambio(t('«{a}» no funciona ahora mismo: se ha puesto «{b}», el mismo canal en otra calidad.', { a: m.name, b: alt.name }));
        setCurrent(channelMedia(alt));
      })
      .catch(() => {});
  }, [setCurrent]);

  // Canal anterior: el último canal en directo que se vio antes del actual (como el botón de la tele).
  const anterior = useMemo(() => {
    if (!current || !current.live || current.id.indexOf('/') >= 0) return null;
    const list = Array.isArray(recientes) ? recientes : [];
    return list.filter((m) => m && m.id && m.src && m.live && m.id.indexOf('/') < 0 && m.id !== current.id && deEstaLista(m.id))[0] || null;
  }, [current, recientes]);
  const play = (m: Media, denuevo = false) => {
    probados.current.clear();
    setCambio('');
    // Con una tele conectada se pone allí; aquí solo se apunta.
    if (destino) {
      envio.poner(m, m.live ? canalesDe() : undefined);
      setCurrent({ ...m });
      return;
    }
    // Lo que ya se está viendo (en el mini reproductor, por ejemplo) no se vuelve a abrir.
    if (!nativo && !denuevo && current && current.id === m.id && current.src === m.src) {
      if (tv) setWatching(true);
      return;
    }
    setCurrent(denuevo ? { ...m } : m);
    if (tv || nativo) setWatching(true);
  };

  /**
   * Elegir un canal en la lista. En la tele se ve primero en pequeño, al lado de la lista; elegirlo
   * otra vez lo pone a pantalla completa.
   */
  const elegirCanal = (ch: Channel) => {
    const m = channelMedia(ch);
    if (!tv || (nativo && !hayPantallita) || (current && current.id === m.id && current.src === m.src)) {
      play(m);
      return;
    }
    window.clearTimeout(zapTimer.current);
    pendingRef.current = null;
    setPending(null);
    probados.current.clear();
    setCambio('');
    setCurrent(m);
  };

  // App de Fire TV: "viendo" es el reproductor de Android, que se abre a pantalla completa.
  const launched = useRef<Media | null>(null);
  useEffect(() => {
    if (!nativo || !watching || !current || launched.current === current) return;
    launched.current = current;
    const m = current;
    const slash = m.id.indexOf('/');
    const sid = slash < 0 ? '' : m.id.slice(0, slash);
    let list: { id: string; name: string; src: string }[] = [{ id: m.id, name: m.name, src: m.src }];
    const deCanales = (l: Channel[]) => l.map((ch) => ({ id: ch.id, name: ch.name, src: channelMedia(ch).src }));
    const enVivo = m.live && slash < 0 && section === 'live';
    if (enVivo && items.some((ch) => ch.id === m.id)) {
      list = deCanales(items);
    } else if (slash >= 0 && open && open.series.id === sid) {
      list = open.episodes.map((ep) => {
        const e = episodeMedia(open.series, ep);
        return { id: e.id, name: e.name, src: e.src };
      });
    }
    // Canal anterior: el reproductor de Android vuelve a él con ◀ (o la tecla de canal anterior).
    const previo = m.live && slash < 0 ? anterior : null;
    let start = 0;
    (tv && enVivo ? vecinos(m.id).catch(() => null) : Promise.resolve(null))
      .then((l) => {
        // Con ▲▼ se llega a los canales de antes y de después; una lista entera puede no caber al abrirlo.
        if (l) {
          const i = l.findIndex((ch) => ch.id === m.id);
          list = deCanales(l.slice(Math.max(0, i - 150), i + 150));
        }
        if (previo && !list.some((x) => x.id === previo.id)) list.push({ id: previo.id, name: previo.name, src: previo.src });
        start = Math.max(0, list.findIndex((x) => x.id === m.id));
        return Promise.all(list.map((x) => direccion(x.src).catch(() => null)));
      })
      .then((urls) => {
        // Mientras tanto se ha pedido otra cosa.
        if (launched.current !== m) return;
        const r: Reproduccion = { live: m.live, start: 0, startAt: m.live ? 0 : startAt, items: [] };
        if (sueno) r.apagarEn = sueno.fin;
        // Voz y subtítulos preferidos (Ajustes): el reproductor de Android los elige si el vídeo los trae.
        r.voz = getVoice();
        r.subtitulos = getSubLang();
        list.forEach((x, i) => {
          const u = urls[i];
          if (!u) return;
          if (i === start) r.start = r.items.length;
          if (previo && x.id === previo.id) r.anterior = r.items.length;
          r.items.push({ id: x.id, name: x.name, src: x.src, kind: m.live ? 'hls' : 'file', url: u.url, hls: u.hls, ...(u.alt ? { alt: u.alt } : {}) });
        });
        if (!urls[start]) throw new Error('missing');
        reproducir(r);
      })
      .catch(() => {
        setError(t('No se ha encontrado este vídeo en la lista. Vuelve a la lista, elígelo otra vez y, si sigue sin salir, cierra la app y ábrela de nuevo.'));
        setWatching(false);
      });
    // Solo al pedir ver algo; la lista y el punto de partida se leen en ese momento.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [watching, current]);

  // Al volver del reproductor de Android: se apunta por dónde iba y qué se estaba viendo.
  const onNativeClose = useRef<(c: Cierre) => void>(() => {});
  onNativeClose.current = (c: Cierre) => {
    // Voz o subtítulos cambiados en el reproductor: se recuerdan para la próxima vez.
    if (c.voz) setVoice(c.voz);
    if (c.subtitulos !== undefined) setSubLang(c.subtitulos);
    for (const p of c.progress) saveProgress(p.id, { t: Math.floor(p.t), d: Math.floor(p.d), done: p.done });
    // Se cerró porque ya se está abriendo otra cosa: no se vuelve a la lista.
    if (c.reemplazado) return;
    if (c.temporizador) onSuenoNativo(c.temporizador);
    if (c.premium === 'tele' || c.premium === 'mini') verPremium(c.premium);
    let visto = current;
    if (current && c.last && c.last !== current.id) {
      const slash = c.last.indexOf('/');
      const ch = items.find((x) => x.id === c.last) || cerca.current.lista.find((x) => x.id === c.last);
      const antes = !ch && anterior && anterior.id === c.last ? anterior : null;
      const ep = slash >= 0 && open ? open.episodes.find((e) => `${open.series.id}/${e.id}` === c.last) : undefined;
      const next = ch ? channelMedia(ch) : antes ? antes : ep && open ? episodeMedia(open.series, ep) : null;
      if (next) {
        launched.current = next;
        visto = next;
        setCurrent(next);
        if (ch && tv) listaHasta(cerca.current.lista, ch.id);
        if (ep && open && ep.season !== open.season) setOpen({ ...open, season: ep.season });
      }
    }
    setWatching(false);
    // Parado desde el móvil que hace de mando: no sigue ni en pequeño.
    if (c.parado) {
      onHome();
      return;
    }
    // Icono de la tele del reproductor: se sigue en ella por donde iba.
    if (c.tele && visto) envio.conectar(c.tele, { que: visto.name, media: visto, canales: visto.live ? canalesDe() : [] }, c.teleNombre);
  };
  useEffect(() => (nativo ? alCerrar((c) => onNativeClose.current(c)) : undefined), []);
  // Móvil: el reproductor de Android pasa a la ventanita y se vuelve a la lista para elegir otra cosa.
  useEffect(() => {
    if (!nativo) return;
    window.iptvNativoMinimizado = (enVentana) => {
      if (enVentana) setWatching(false);
    };
    return () => {
      window.iptvNativoMinimizado = undefined;
    };
  }, []);

  // App de Fire TV: el canal en pequeño al lado de la lista lo pone Android encima del hueco que le
  // deja la página. Al pasar a pantalla completa se lo lleva su reproductor, sin volver a conectar.
  const enPequeno =
    hayPantallita && tv && !mini && !watching && section === 'live' && current && current.live && current.id.indexOf('/') < 0 ? current : null;
  useEffect(() => {
    if (!hayPantallita || watching) return;
    if (!enPequeno) {
      pantallita(null);
      return;
    }
    let viejo = false;
    const { id, name, src } = enPequeno;
    direccion(src)
      .catch(() => null)
      .then((u) => {
        if (viejo) return;
        pantallita(u && { id, name, src, kind: 'hls', url: u.url, hls: u.hls, ...(u.alt ? { alt: u.alt } : {}), voz: getVoice(), subtitulos: getSubLang() });
      });
    return () => {
      viejo = true;
    };
    // El objeto cambia aunque sea el mismo canal.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [watching, enPequeno && enPequeno.id, enPequeno && enPequeno.src]);
  useEffect(() => (hayPantallita ? () => pantallita(null) : undefined), []);
  const hueco = useRef<HTMLSpanElement>(null);
  /** De dónde venía el foco al ir a la pantallita. */
  const antesDeChica = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!enPequeno) return;
    let ultimo = '';
    const mirar = () => {
      const el = hueco.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const w = window.innerWidth;
      const h = window.innerHeight;
      // Con una ventana de la app encima (la guía, un aviso…) se quita para no taparla.
      const libre = [[0.5, 0.5], [0.05, 0.05], [0.95, 0.05], [0.05, 0.95], [0.95, 0.95]].every(([a, b]) => {
        const e = document.elementFromPoint(r.left + r.width * a, r.top + r.height * b);
        return Boolean(e && el.contains(e));
      });
      const sitio = { x: r.left / w, y: r.top / h, w: r.width / w, h: r.height / h, tapada: !libre };
      const json = JSON.stringify(sitio);
      if (json === ultimo) return;
      ultimo = json;
      sitioPantallita(sitio);
    };
    mirar();
    const timer = setInterval(mirar, 200);
    return () => clearInterval(timer);
  }, [Boolean(enPequeno)]);

  // Cuenta atrás del siguiente capítulo.
  useEffect(() => {
    if (!upNext) return;
    if (upNext.secs <= 0) {
      setUpNext(null);
      setCurrent(upNext.media);
      if (open && upNext.media.id.startsWith(`${open.series.id}/`)) {
        const ep = open.episodes.find((e) => upNext.media.id === `${open.series.id}/${e.id}`);
        if (ep && ep.season !== open.season) setOpen({ ...open, season: ep.season });
      }
      return;
    }
    const timer = setTimeout(() => setUpNext((u) => (u ? { ...u, secs: u.secs - 1 } : u)), 1000);
    return () => clearTimeout(timer);
  }, [upNext, open, setCurrent]);

  // Mientras llegan los capítulos se puede haber ido a otro sitio: entonces ya no se abren.
  const sitio = useRef('');
  sitio.current = [section, category, q, mini, pedido.n].join('|');
  const turnoSerie = useRef(0);
  const [abriendo, setAbriendo] = useState('');
  const openSeries = (s: SerieRef, m?: Media, denuevo = false) => {
    setError('');
    const turno = ++turnoSerie.current;
    const desde = sitio.current;
    const sigue = () => turno === turnoSerie.current && desde === sitio.current;
    setAbriendo(desde);
    const fin = () => turno === turnoSerie.current && setAbriendo('');
    api
      .series(s.id)
      .then((r) => {
        fin();
        if (!sigue()) return;
        const elegido = m || current;
        const playing = elegido ? r.episodes.find((ep) => elegido.id === `${s.id}/${ep.id}`) : undefined;
        const first = playing ?? r.episodes[0];
        setOpen({ series: s, episodes: r.episodes, season: first ? first.season : 1 });
        if (m && playing) play(m, denuevo);
      })
      .catch((e) => {
        fin();
        if (!sigue()) return;
        reintento.current = () => openSeries(s, m, denuevo);
        guard(e);
      });
  };

  // Lo pedido al entrar: ver algo ya o abrir una serie. Se espera a la primera lista para que,
  // en la app de Fire TV, ▲▼ puedan cambiar de canal desde el reproductor.
  const [pendiente, setPendiente] = useState<Inicio | null>(pedido.inicio);
  // Se vuelve a entrar desde el inicio o el buscador con el vídeo en pequeño: otra sección u
  // otra cosa que ver, sin cortar lo que se está viendo hasta que se elija otra cosa.
  // Se hace al pintar (no después) para que no asome ni un momento la sección anterior.
  const [ultimoPedido, setUltimoPedido] = useState(pedido.n);
  if (pedido.n !== ultimoPedido) {
    setUltimoPedido(pedido.n);
    setWatching(false);
    setFicha(null);
    setShowGuide(false);
    if (pedido.section !== section) {
      setListo(false);
      changeSection(pedido.section);
    }
    setPendiente(pedido.inicio);
  }
  useEffect(() => {
    if (!pendiente || !listo) return;
    setPendiente(null);
    const { play: m, serie, ficha: f, denuevo } = pendiente;
    // Desde el móvil: por donde iba allí, si es más reciente que lo de aquí.
    const nuevo = conDesde(progressMap, pendiente);
    if (nuevo) {
      setProgressMap(nuevo);
      if (m && !nativo && !denuevo && current && current.id === m.id) player.current?.seek(pendiente.desde!);
    }
    if (f) {
      setFicha(f);
      return;
    }
    if (!serie) {
      if (m) play(m, denuevo);
      return;
    }
    openSeries(serie, m, denuevo);
    // Cuando hay algo pedido y ya ha llegado la lista.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listo, pendiente]);

  useEffect(() => {
    document.documentElement.classList.toggle('tv', tv);
    if (!tv) setWatching(false);
  }, [tv]);

  // Cambio rápido de canal. El canal elegido sale al momento en pantalla, pero el vídeo solo
  // se abre cuando se deja de pulsar: así, al pasar varios canales seguidos, no se abre y
  // cierra una conexión con el proveedor por cada uno (muchos solo permiten una).
  const [pending, setPending] = useState<Channel | null>(null);
  const pendingRef = useRef<Channel | null>(null);
  const zapTimer = useRef(0);
  const goTo = useCallback(
    (ch: Channel, fullScreen: boolean) => {
      pendingRef.current = ch;
      setPending(ch);
      probados.current.clear();
      window.clearTimeout(zapTimer.current);
      zapTimer.current = window.setTimeout(() => {
        pendingRef.current = null;
        setPending(null);
        setCurrent(channelMedia(ch));
        if (fullScreen && tv) setWatching(true);
      }, 600);
    },
    [setCurrent, tv],
  );
  useEffect(() => () => window.clearTimeout(zapTimer.current), []);
  // Aplica ya el cambio de canal pendiente (al salir de pantalla completa, por ejemplo).
  const flushPending = useCallback(() => {
    const ch = pendingRef.current;
    if (!ch) return;
    window.clearTimeout(zapTimer.current);
    pendingRef.current = null;
    setPending(null);
    setCurrent(channelMedia(ch));
  }, [setCurrent]);

  const irAnterior = useCallback(() => {
    if (!anterior) return;
    window.clearTimeout(zapTimer.current);
    pendingRef.current = null;
    setPending(null);
    probados.current.clear();
    setCambio('');
    setCurrent(anterior);
  }, [anterior, setCurrent]);

  // Cambia al canal anterior o siguiente de la lista que se está viendo (la categoría elegida).
  const zap = useCallback(
    (step: number) => {
      if (section !== 'live' || (current && !current.live)) return;
      const from = pendingRef.current ? pendingRef.current.id : current?.id;
      const pasar = (lista: Channel[]) => {
        if (!lista.length) return;
        const i = lista.findIndex((ch) => ch.id === from);
        goTo(lista[i < 0 ? 0 : (i + step + lista.length) % lista.length], false);
      };
      const esta = (lista: Channel[]) => lista.some((ch) => ch.id === from);
      if (tv && esta(cerca.current.lista)) pasar(cerca.current.lista);
      else if (!tv || !from || esta(items)) pasar(items);
      else void vecinos(from).catch(() => null).then((l) => pasar(l || items));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [section, items, current, goTo, tv, query],
  );
  // Al ver un canal en la tele se buscan ya los de alrededor. (La app de Fire TV los pide al abrirlo.)
  const enTeleViendo = tv && !nativo && watching && section === 'live' && current && current.live && current.id.indexOf('/') < 0 ? current.id : '';
  useEffect(() => {
    if (enTeleViendo) void vecinos(enTeleViendo).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enTeleViendo, query, loaded, parental]);

  // Ir a un canal escribiendo su número (su posición en la lista). Se espera un momento por
  // si llegan más cifras; OK lo confirma antes.
  const [typed, setTyped] = useState('');
  const [zapMsg, setZapMsg] = useState('');
  const typedRef = useRef('');
  const typedTimer = useRef(0);
  const jumpTo = useCallback(
    async (n: number) => {
      let ch: Channel | undefined = items[n - 1];
      if (!ch && n > 0) {
        const r = await api.channels({ ...query, offset: n - 1, limit: 1 }).catch(() => null);
        ch = r ? r.items[0] : undefined;
      }
      if (ch && ch.section === 'live') goTo(ch, true);
      else {
        setZapMsg(t('No hay ningún canal con el número {n}', { n }));
        window.setTimeout(() => setZapMsg(''), 2500);
      }
    },
    [items, query, goTo],
  );
  const commitNumber = useCallback(() => {
    window.clearTimeout(typedTimer.current);
    const n = Number(typedRef.current);
    typedRef.current = '';
    setTyped('');
    if (n) void jumpTo(n);
  }, [jumpTo]);
  const typeDigit = useCallback(
    (d: number) => {
      const next = (typedRef.current + d).slice(-4);
      typedRef.current = next;
      setTyped(next);
      setZapMsg('');
      window.clearTimeout(typedTimer.current);
      typedTimer.current = window.setTimeout(commitNumber, 1500);
    },
    [commitNumber],
  );
  useEffect(() => () => window.clearTimeout(typedTimer.current), []);

  // Teclas de cambio de canal, con mando o teclado. Devuelve true si la ha usado.
  const channelKey = useCallback(
    (e: KeyboardEvent) => {
      if (section !== 'live' || (current && !current.live) || isTextInput(e.target)) return false;
      if (document.querySelector('dialog[open]')) return false;
      const digit = digitOf(e);
      if (digit !== null) typeDigit(digit);
      else if (typedRef.current && isOk(e)) commitNumber();
      else return false;
      e.preventDefault();
      return true;
    },
    [section, current, typeDigit, commitNumber],
  );

  // En pequeño (fuera de la lista) las teclas son de la otra pantalla.
  useEffect(() => {
    if (mini) setWatching(false);
  }, [mini]);

  // Fuera del modo tele (ordenador): RePág/AvPág cambian de canal y las cifras saltan a uno.
  useEffect(() => {
    if (tv || mini) return;
    const onKey = (e: KeyboardEvent) => {
      if (channelKey(e)) return;
      if (nativo && isBack(e) && !document.querySelector('dialog[open]')) {
        // App en el móvil: el «atrás» de Android (nativo.ts) hace lo mismo que con el mando.
        e.preventDefault();
        if (upNext) setUpNext(null);
        else if (open) setOpen(null);
        else if (section !== 'live' && category !== PICK) {
          setQ('');
          setCategory(PICK);
        } else onHome();
        return;
      }
      const step = channelStep(e);
      const atras = esCanalAnterior(e) || e.key === 'Backspace';
      if ((!step && !atras) || isTextInput(e.target) || document.querySelector('dialog[open]')) return;
      if (atras) {
        // Retroceso (o la tecla de canal anterior del mando): vuelve al canal de antes.
        if (!anterior) return;
        e.preventDefault();
        irAnterior();
        return;
      }
      if (section !== 'live' || (current && !current.live)) return;
      e.preventDefault();
      zap(step);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [tv, mini, channelKey, zap, section, current, anterior, irAnterior, category, open, upNext, onHome]);

  useEffect(() => {
    if (!tv || mini) return;
    const onKey = (e: KeyboardEvent) => {
      if (channelKey(e)) return;
      // «Atrás» sin soltar cuenta una vez: si no, del vídeo se pasaría de largo hasta el inicio.
      if (isBack(e) && e.repeat) {
        e.preventDefault();
        return;
      }
      const dialog = dialogoAbierto();
      const dir = keyDir(e);
      const step = channelStep(e);

      if (upNext && !dialog && (watching || isBack(e))) {
        // Con la cuenta atrás en pantalla: OK pone ya el siguiente; atrás o una flecha la cancelan.
        if (isOk(e)) setUpNext({ ...upNext, secs: 0 });
        else if (dir || isBack(e)) setUpNext(null);
        else return;
        e.preventDefault();
        return;
      }
      if (watching && !dialog && current && !current.live) {
        // Película o capítulo. Con los botones a la vista: las flechas van de uno a otro, OK pulsa
        // y «atrás» los esconde. Sin ellos: ◀ ▶ retroceden y adelantan, OK pausa y los enseña,
        // ▲ ▼ los enseñan y «atrás» vuelve a la lista.
        const video = document.querySelector('video');
        const p = player.current;
        if (panelRef.current === 'mando') {
          const caja = document.querySelector('.vod-panel');
          if (isBack(e) && elegirRef.current !== 'no') {
            setElegir('no');
            verPanel('mando', '.vp-voz');
          } else if (isBack(e)) ocultarPanel();
          else if (dir) {
            // ◀ ▶ pasan al botón de antes o de después (aunque estén en otra fila); ▲ ▼ cambian de fila.
            const botones = caja ? (Array.prototype.slice.call(caja.querySelectorAll('button')) as HTMLElement[]) : [];
            const i = botones.indexOf(document.activeElement as HTMLElement);
            if ((dir === 'left' || dir === 'right') && botones.length) {
              const j = i < 0 ? 0 : Math.max(0, Math.min(botones.length - 1, i + (dir === 'left' ? -1 : 1)));
              botones[j].focus();
            } else if (caja) moveFocus(dir, caja);
            verPanel('mando');
          } else if (isOk(e)) {
            const el = document.activeElement as HTMLElement | null;
            if (el && caja && caja.contains(el)) el.click();
            else verPanel('mando', '.vp-play');
          } else return;
          e.preventDefault();
          return;
        }
        if (p && (dir === 'left' || dir === 'right')) {
          p.seek(p.time() + (dir === 'left' ? -SEEK_STEP : SEEK_STEP));
          verPanel('ver');
        } else if (video && isOk(e)) {
          if (video.paused) void video.play();
          else video.pause();
          verPanel('mando', '.vp-play');
        } else if (dir === 'down' || dir === 'up') verPanel('mando', dir === 'down' ? '.vp-voz' : '.vp-play');
        else if (isBack(e)) setWatching(false);
        else return;
        e.preventDefault();
        return;
      }
      if (watching && !dialog) {
        // En directo: ▶ cambia la voz si el canal trae varias.
        const p = player.current;
        const voces = p ? p.voices() : { tracks: [], track: 0 };
        if (dir === 'up' || dir === 'down' || step) zap(step || (dir === 'up' ? -1 : 1));
        else if (dir === 'right' && p && voces.tracks.length > 1) {
          p.setVoice((voces.track + 1) % voces.tracks.length);
          setOsdTick((n) => n + 1);
        } else if ((dir === 'left' || esCanalAnterior(e)) && anterior) irAnterior();
        else if (dir || isOk(e) || isBack(e)) {
          flushPending();
          setWatching(false);
        } else return;
        e.preventDefault();
        return;
      }
      if (dialog) {
        if (dir && !mueveCursor(e, dir)) {
          e.preventDefault();
          moveFocus(dir, dialog);
        }
        return;
      }
      if (step) {
        e.preventDefault();
        zap(step);
        return;
      }
      if (isBack(e) && open) {
        // Desde los capítulos, "atrás" vuelve a la lista de series.
        e.preventDefault();
        setOpen(null);
        return;
      }
      if (isBack(e) && section !== 'live' && category !== PICK) {
        // Desde una categoría de películas o series, "atrás" vuelve a las categorías.
        e.preventDefault();
        setQ('');
        setCategory(PICK);
        return;
      }
      const foco = document.activeElement as HTMLElement | null;
      const enChica = Boolean(foco && foco.classList.contains('pantallita-boton'));
      if (enChica && (isBack(e) || dir === 'right' || dir === 'down')) {
        // De la pantallita se vuelve al canal del que se venía. (Debajo de ella no hay nada.)
        e.preventDefault();
        if (dir === 'down') return;
        const antes = antesDeChica.current;
        const canal = antes && document.body.contains(antes) ? antes
          : document.querySelector<HTMLElement>('.channels li.active .channel') || document.querySelector<HTMLElement>('.channels .channel');
        if (canal) canal.focus();
        else moveFocus('right');
        return;
      }
      if (isBack(e) && section === 'live' && foco && foco.closest('.channels')) {
        // Desde un canal, "atrás" sube al grupo de canales, por muy abajo que se esté.
        const grupo = document.querySelector<HTMLElement>('.cat-fila .filtro-cat');
        if (grupo) {
          e.preventDefault();
          grupo.focus();
          return;
        }
      }
      if (isBack(e)) {
        // Desde el resto, "atrás" vuelve al inicio.
        e.preventDefault();
        onHome();
        return;
      }
      if (!dir) return;
      if (mueveCursor(e, dir)) return;
      e.preventDefault();
      // A la izquierda de la lista está el vídeo: en la app se va a la pantallita (OK la abre en
      // grande), esté el canal a su altura o más abajo; en el navegador se pasa a pantalla completa.
      const aside = foco && foco.closest('aside');
      const chica = dir === 'left' && aside ? document.querySelector<HTMLElement>('.pantallita-boton') : null;
      if (moveFocus(dir, chica && aside ? aside : document)) return;
      if (chica) {
        antesDeChica.current = foco;
        chica.focus();
        return;
      }
      if (enChica) return;
      if (dir === 'left' && !isTextInput(e.target) && current && !(nativo && section !== 'live')) setWatching(true);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [tv, mini, watching, zap, channelKey, flushPending, current, open, section, category, upNext, onHome, anterior, irAnterior, verPanel, ocultarPanel]);

  // Al volver de los capítulos, la lista sigue por la serie en la que se estaba.
  const serieAbierta = useRef('');
  useEffect(() => {
    if (open) {
      serieAbierta.current = open.series.id;
      return;
    }
    const id = serieAbierta.current;
    serieAbierta.current = '';
    if (!id || section !== 'series') return;
    const li = Array.prototype.filter.call(document.querySelectorAll('.carteles > li'), (x: HTMLElement) => x.getAttribute('data-id') === id)[0] as
      | HTMLElement
      | undefined;
    if (!li) return;
    if (tv) li.querySelector<HTMLElement>('.channel')?.focus();
    else li.scrollIntoView();
  }, [open, section, tv]);

  // Con mando siempre tiene que haber algo enfocado: si el foco se pierde, vuelve a la lista.
  const veniaDeVer = useRef(false);
  useEffect(() => {
    // Al volver de ver un canal, el foco va a ese canal aunque se eligiera otro para empezar.
    const alCanal = veniaDeVer.current && !watching && section === 'live';
    veniaDeVer.current = watching;
    if (!tv || mini || watching || dialogOpen || showGuide || ficha) return;
    const enfocar = (siempre: boolean) => {
      const active = document.activeElement;
      if (!siempre && active && document.body.contains(active) && /^(BUTTON|INPUT|SELECT|DIALOG)$/.test(active.nodeName)) return;
      const target =
        document.querySelector<HTMLElement>('.channels li.active .channel') ??
        document.querySelector<HTMLElement>('.channels .channel') ??
        // Nada en la lista: «Reintentar» si ha fallado o, si está vacía, lo que deja salir de ahí.
        (busy || abriendo || respondida !== query ? null : document.querySelector<HTMLElement>('.reintentar') ?? document.querySelector<HTMLElement>('aside .filtro-cat, aside .back'));
      target?.focus();
    };
    enfocar(alCanal);
    // Al volver del reproductor, Android pone el foco un poco después en la página entera, donde el
    // mando no hace nada: se devuelve al canal.
    let repaso = 0;
    const alFoco = () => {
      window.clearTimeout(repaso);
      repaso = window.setTimeout(() => enfocar(false), 50);
    };
    document.addEventListener('focusin', alFoco);
    document.addEventListener('focusout', alFoco);
    return () => {
      window.clearTimeout(repaso);
      document.removeEventListener('focusin', alFoco);
      document.removeEventListener('focusout', alFoco);
    };
  }, [tv, mini, watching, dialogOpen, showGuide, ficha, items, open, browsing, busy, abriendo, respondida, query, error]);

  // La hora avanza sola para que el programa y la barra de progreso estén al día.
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  // La guía solo existe para los canales en directo (no para películas ni capítulos).
  const liveCurrent = current && current.live && current.id.indexOf('/') < 0 ? current : null;
  const guideIds = useMemo(() => {
    const ids = section === 'live' ? items.map((ch) => ch.id) : [];
    if (liveCurrent && ids.indexOf(liveCurrent.id) < 0) ids.push(liveCurrent.id);
    return ids;
  }, [section, items, liveCurrent?.id]);

  // Se pide la guía de los canales que faltan o cuyo programa ya ha terminado.
  useEffect(() => {
    const t = Date.now();
    const missing = guideIds.filter((id) => {
      const air = onAir(epg[id], t);
      if (air.live && air.next) return false;
      // Sin datos, se vuelve a preguntar como mucho cada 10 minutos.
      return t - (epgRequested.get(id) ?? 0) > 10 * 60_000;
    });
    if (missing.length === 0) return;
    for (const id of missing) epgRequested.set(id, t);
    for (let i = 0; i < missing.length; i += 200) {
      api
        .epg(missing.slice(i, i + 200))
        .then((r) => setEpg((prev) => ({ ...prev, ...r.guide })))
        .catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guideIds, now]);

  const enAntena = liveCurrent ? onAir(epg[liveCurrent.id], now) : { live: undefined, next: undefined };
  const air = guiaCompleta ? enAntena : { live: enAntena.live, next: undefined };

  // Lo bloqueado no cuenta en «Todos».
  const cerradas = ocultas(section);
  const totalVisible = total - categories.filter((c) => cerradas.indexOf(c.name) >= 0).reduce((n, c) => n + c.count, 0);
  const tabs = [
    { name: ALL, count: totalVisible },
    { name: FAVS, count: -1 },
    ...categories,
  ];

  // «Todas» enseña una carátula de cada una de las primeras categorías.
  const portadas = categories
    .filter((c) => c.logos && c.logos.length && cerradas.indexOf(c.name) < 0)
    .slice(0, 8)
    .map((c) => c.logos![c.logos!.length > 1 ? 1 : 0]);

  // Lo que se puede elegir en películas y series, en el mismo orden al entrar y en el filtro.
  const opcionesCat = [
    { name: section === 'live' ? label(ALL) : t('Todas'), value: ALL, count: totalVisible, logos: portadas, simbolo: '▦', cerrada: false },
    { name: t(FAVS), value: FAVS, count: -1, logos: [] as string[], simbolo: '★', cerrada: false },
    { name: t(LATER), value: LATER, count: -1, logos: [] as string[], simbolo: '⏱', cerrada: false },
  ].concat(
    categories.map((c) => {
      // Lo bloqueado con el control parental no enseña sus carátulas.
      const cerrada = bloqueada(section, c.name);
      return { name: label(c.name), value: c.name, count: c.count, logos: cerrada ? [] : c.logos || [], simbolo: cerrada ? '🔒' : '', cerrada };
    }),
  );

  // Lo que hacen los botones de cada fila. Va por una referencia para que las filas no se repinten todas
  // cada vez que cambia algo de la pantalla (con cientos de canales, en una tele se nota).
  const acciones = useRef<AccionesFila>(null!);
  acciones.current = {
    elegir: (ch) => (ch.section === 'live' ? elegirCanal(ch) : setFicha(ch)),
    fav: toggleFav,
    tele: (ch) => ({ que: ch.name, media: channelMedia(ch), canales: canalesDe() }),
  };
  const misFavs = useMemo(() => new Set(favs), [favs]);

  // Sin vídeo a la vista (la app de Android lo pone aparte), películas y series ocupan toda la pantalla.
  const anchas = Boolean(destino) || (section !== 'live' && !cast.tele && (nativo || !current));

  const seasons = open ? [...new Set(open.episodes.map((ep) => ep.season))] : [];
  const video = watching && current && !current.live ? document.querySelector('video') : null;
  const voices = video && player.current ? player.current.voices() : { tracks: [], track: 0 };
  const subs = video && player.current ? player.current.subtitles() : { subs: [], sub: -1 };
  const subNow = subs.subs.find((x) => x.index === subs.sub);
  const vocesDirecto = watching && current && current.live && player.current ? player.current.voices() : { tracks: [], track: 0 };
  // Controles de la película en la tele: qué pasa con cada botón.
  const tiempo = video && player.current ? player.current.time() : 0;
  const duracion = video && player.current ? player.current.duration() : NaN;
  const pct = isFinite(duracion) && duracion > 0 ? Math.min(100, Math.max(0, (tiempo / duracion) * 100)) : 0;
  const tocarPanel = () => verPanel('mando');
  // Por qué no se puede elegir el idioma: lo que trae el archivo y qué hacer para cambiarlo.
  const avisoSinIdiomas = () => {
    const sin = player.current ? player.current.sinVoces() : { enArchivo: [], servidor: false };
    const nombres = sin.enArchivo.map((x) => voiceLabel(x, 'Voz {n}'));
    if (sin.enArchivo.length === 1) return t('Esta película solo trae un idioma: {name}.', { name: nombres[0] });
    if (sin.enArchivo.length > 1) {
      const lista = t('Esta película trae {names}, pero el navegador de esta tele no deja cambiar el idioma.', {
        names: nombres.join(', '),
      });
      if (compartida) return `${lista} ${t('Para elegirlo, ábrela en la app del Fire TV.')}`;
      return `${lista} ${t('Para elegirlo, el ordenador que hace de servidor necesita ffmpeg (en Windows: winget install Gyan.FFmpeg).')}`;
    }
    if (sin.servidor) return t('Esta película solo trae un idioma.');
    return t('Esta película solo trae un idioma, o este aparato no deja cambiarlo.');
  };
  const cambiarVozPanel = () => {
    if (voices.tracks.length < 2) {
      setAvisoPanel(avisoSinIdiomas());
      tocarPanel();
      return;
    }
    setAvisoPanel('');
    setElegir('voz');
    verPanel('mando', '.vp-opcion.on');
  };
  const cambiarSubsPanel = () => {
    if (!subs.subs.length) {
      setAvisoPanel(t('Esta película no trae subtítulos.'));
      tocarPanel();
      return;
    }
    setAvisoPanel('');
    setElegir('subs');
    verPanel('mando', '.vp-opcion.on');
  };
  /** Clic en la barra de progreso: se va a ese punto de la película. */
  const saltarA = (e: { clientX: number; currentTarget: HTMLElement }) => {
    const r = e.currentTarget.getBoundingClientRect();
    // La duración se mira al hacer clic (la del último repintado puede ser de antes de cambiar de voz).
    const d = player.current ? player.current.duration() : NaN;
    if (!player.current || !(r.width > 0) || !isFinite(d) || !(d > 0)) return;
    player.current.seek(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * d);
    tocarPanel();
  };

  return (
    <div className={`app${anchas ? ' anchas' : ''}${watching ? ' watching' : ''}${mini ? ' mini' : ''}${mini && (!current || nativo || destino) ? ' vacio' : ''}`}>
      <header>
        <button className="ghost home-btn" title={t('Volver al inicio')} onClick={onHome}>
          {t('← Inicio')}
        </button>
        <span className="brand">
          <Marca />
          <Nombre />
        </span>
        <span className="now">
          {current ? current.name : ''}
          {air.live && <span className="now-prog"> · {air.live.title}</span>}
        </span>
        <Clock />
        {canInstall && (
          <button className="ghost" title={t('Instalar en este aparato como una aplicación más')} onClick={install}>
            {t('Instalar app')}
          </button>
        )}
        {cast.disponible && current && !enTele && !destino && (
          <button className="ghost enviar-btn" title={t('Ver esto en una tele con Chromecast o Google TV')} onClick={enviarTele}>
            {t('Enviar a la tele')}
          </button>
        )}
        <BotonVerTele />
        {liveCurrent && anterior && !nativo && (
          <button
            className="ghost anterior-btn"
            title={t('Volver a «{name}», el canal que veías antes', { name: anterior.name })}
            onClick={irAnterior}
          >
            {t('↺ Canal anterior')}
          </button>
        )}
        {liveCurrent && (
          <button className="ghost" title={t('Programación del canal actual')} onClick={abrirGuia}>
            {t('Guía')}
          </button>
        )}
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
        {CON_DORMIR && (
          <button
            className={sueno ? 'ghost sueno on' : 'ghost sueno'}
            title={t('Temporizador para dormir: para el vídeo dentro de 30, 60 o 90 minutos')}
            onClick={onSueno}
          >
            {sueno ? t('Dormir: {n} min', { n: Math.max(1, Math.round(quedan / minuto())) }) : t('Dormir')}
          </button>
        )}
        <button className="ghost" title={t('Datos de tu proveedor IPTV')} onClick={onEnlace}>
          {t('Enlace')}
        </button>
        {admin && (
          <button className="ghost" title={nativo ? t('Salir: la próxima vez pedirá usuario y contraseña') : t('Cerrar la sesión de administrador')} onClick={onLogout}>
            {t('Salir')}
          </button>
        )}
      </header>

      <main>
        {destino ? null : nativo ? (
          <div className={enPequeno ? 'player nativo-info con-pantallita' : 'player nativo-info'}>
            {enPequeno && (
              // El marco va por fuera del hueco: el vídeo lo pone Android encima y lo taparía.
              <button className="pantallita-boton" aria-label={t('Ver {name} en grande', { name: enPequeno.name })} onClick={() => setWatching(true)}>
                <span className="pantallita" ref={hueco}>
                  <span className="player-msg">{t('Abriendo el canal…')}</span>
                </span>
                <span className="pantallita-pie">{t('OK para verlo en grande')}</span>
              </button>
            )}
            {watching ? (
              <p className="player-msg">{t('Abriendo el reproductor…')}</p>
            ) : current ? (
              <div className="nativo-card">
                <span className="nativo-label">{enPequeno ? t('Viendo ahora') : current.live ? t('Último canal') : t('Lo último que has visto')}</span>
                <strong className="nativo-name">{current.name}</strong>
                {air.live && (
                  <div className="nativo-prog">
                    <span className="nativo-now">
                      {t('Ahora')} · {hhmm(air.live.start)} {air.live.title}
                    </span>
                    <span className="bar">
                      <span style={{ width: `${Math.round(progress(air.live, now))}%` }} />
                    </span>
                    {air.next && (
                      <span className="nativo-next">
                        {t('Después')} · {hhmm(air.next.start)} {air.next.title}
                      </span>
                    )}
                  </div>
                )}
                <p className="nativo-hint">{enPequeno
                    ? t('Para verlo en grande, pulsa OK otra vez en el mismo canal o ven aquí con ◀ y pulsa OK.')
                    : tv
                    ? t('Elige en la lista y pulsa OK para verlo a pantalla completa.')
                    : t('Toca un canal, una película o un capítulo para verlo a pantalla completa.')}</p>
                {!tv && (
                  <button className="nativo-seguir" onClick={() => setWatching(true)}>
                    {current.live ? t('▶ Ver ahora') : t('▶ Seguir viendo')}
                  </button>
                )}
              </div>
            ) : (
              <div className="nativo-card">
                <strong className="nativo-name">{t('¿Qué te apetece ver?')}</strong>
                <p className="nativo-hint">{tv
                    ? t('Elige en la lista y pulsa OK para verlo a pantalla completa.')
                    : t('Toca un canal, una película o un capítulo para verlo a pantalla completa.')}</p>
              </div>
            )}
          </div>
        ) : enTele ? (
          <div className="player en-tele" role="region" aria-label={t('Enviando a la tele')}>
            <div className="nativo-card">
              <span className="nativo-label">{t('Se está viendo en «{tele}»', { tele: cast.tele })}</span>
              <strong className="nativo-name">{current ? current.name : ''}</strong>
              <p className="nativo-hint">{t('Lo que elijas en la lista se pondrá en la tele.')}</p>
              <div className="en-tele-botones">
                <button onClick={pausaEnLaTele}>{cast.pausa ? t('▶ Seguir') : t('❚❚ Pausa')}</button>
                <button className="ghost" onClick={verAqui}>
                  {t('Dejar de enviar y verlo aquí')}
                </button>
              </div>
              {avisoTele && <p className="error">{avisoTele}</p>}
            </div>
          </div>
        ) : (
        <Suspense fallback={<div className="player" />}>
        <Player ref={player} media={current} tv={tv || mini} startAt={startAt} onEnded={onEnded} onFallo={onFallo} onTocar={tv && !mini && !watching && current ? () => setWatching(true) : undefined}>
        {avisoTele && (
          <div className="resume-note cast-note" role="status">
            <span>{avisoTele}</span>
          </div>
        )}
        {cambio && current && current.live && (
          <div className="resume-note cambio-note" role="status">
            <span>{cambio}</span>
          </div>
        )}
        {resumed && current && resumed.id === current.id && !upNext && (
          <div className="resume-note">
            <span>{t('Sigues donde lo dejaste ({time})', { time: clock(resumed.at) })}</span>
            {!tv && (
              <button
                className="ghost"
                onClick={() => {
                  player.current?.seek(0);
                  setResumed(null);
                }}
              >
                {t('Empezar desde el principio')}
              </button>
            )}
          </div>
        )}
        {upNext && (
          <div className="upnext">
            <span className="upnext-label">{t('Siguiente capítulo en {n} s', { n: upNext.secs })}</span>
            <strong>{upNext.media.name}</strong>
            <div className="upnext-actions">
              <button onClick={() => setUpNext({ ...upNext, secs: 0 })}>{t('Ver ahora')}</button>
              <button className="ghost" onClick={() => setUpNext(null)}>
                {t('Cancelar')}
              </button>
            </div>
            {tv && <span className="upnext-hint">{t('OK ver ahora · Atrás cancelar')}</span>}
          </div>
        )}
        </Player>
        </Suspense>
        )}
        {(typed || zapMsg || (pending && !watching)) && (
          <div className="zap-box" role="status">
            {typed ? <strong>{typed}</strong> : zapMsg || (pending ? pending.name : '')}
          </div>
        )}
        {watching && !nativo && current && current.live && !(tv && panel === 'mando') && (
          <div className="osd" key={`${pending ? pending.id : current.id}-${osdTick}`}>
            <strong>{pending ? pending.name : current.name}</strong>
            {air.live && (
              <p className="osd-prog">
                <b>{t('Ahora')}</b> {hhmm(air.live.start)} {air.live.title}
                <span className="bar">
                  <span style={{ width: `${progress(air.live, now)}%` }} />
                </span>
              </p>
            )}
            {air.next && (
              <p className="osd-prog">
                <b>{t('Después')}</b> {hhmm(air.next.start)} {air.next.title}
              </p>
            )}
            {vocesDirecto.tracks.length > 1 && (
              <span className="time voice-now">
                {t('Voz: {name}', { name: voiceLabel(vocesDirecto.tracks[vocesDirecto.track]) })}
              </span>
            )}
            <span>
              {anterior
                ? t('▲▼ cambiar de canal · ◀ volver a {name} · 0-9 ir a un número · OK lista de canales', { name: anterior.name })
                : t('▲▼ cambiar de canal · 0-9 ir a un número · OK lista de canales')}
              {vocesDirecto.tracks.length > 1 ? t(' · ▶ cambiar voz') : ''}
            </span>
          </div>
        )}
        {watching && !nativo && tv && current && current.live && panel === 'mando' && (
          <div className="osd vod-panel live-panel activo" role="region" aria-label={t('Controles del canal')}>
            <strong>{pending ? pending.name : current.name}</strong>
            {vocesDirecto.tracks.length > 1 && (
              <p className="vp-pistas">
                <span className="voice-now">{t('Voz: {name}', { name: voiceLabel(vocesDirecto.tracks[vocesDirecto.track]) })}</span>
              </p>
            )}
            <div className="vp-botones">
              <button className="vp-canal-menos" onClick={() => { zap(-1); tocarPanel(); }}>
                {t('▲ Canal anterior')}
              </button>
              <button className="vp-canal-mas" onClick={() => { zap(1); tocarPanel(); }}>
                {t('▼ Canal siguiente')}
              </button>
              {anterior && (
                <button className="vp-ultimo" onClick={() => { irAnterior(); tocarPanel(); }}>
                  {t('↺ {name}', { name: anterior.name })}
                </button>
              )}
              {vocesDirecto.tracks.length > 1 &&
                vocesDirecto.tracks.map((tr, i) => (
                  <button
                    key={tr.index}
                    className={i === vocesDirecto.track ? 'vp-opcion on' : 'vp-opcion'}
                    onClick={() => {
                      player.current?.setVoice(i);
                      tocarPanel();
                    }}
                  >
                    {t('Voz: {name}', { name: voiceLabel(tr) })}
                  </button>
                ))}
              <button className="vp-guia" onClick={() => { ocultarPanel(); abrirGuia(); }}>
                {t('Guía')}
              </button>
              <button className="vp-volver" onClick={() => { flushPending(); setWatching(false); }}>
                {t('← Lista de canales')}
              </button>
            </div>
          </div>
        )}
        {watching && !nativo && current && !current.live && !upNext && panel !== 'no' && (
          <div className={`osd vod-panel${panel === 'mando' ? ' activo' : ''}`} role="region" aria-label={t('Controles de la película')}>
            <strong>{current.name}</strong>
            {video && player.current && (
              <div className="vp-tiempo">
                <span className="time">
                  {video.paused ? t('En pausa · ') : ''}
                  {clock(tiempo)}
                  {isFinite(duracion) ? ` / ${clock(duracion)}` : ''}
                </span>
                <span className="vp-barra" title={t('Haz clic para ir a ese punto')} onClick={saltarA}>
                  <span className="bar vp-bar">
                    <span style={{ width: `${pct}%` }} />
                  </span>
                </span>
              </div>
            )}
            <p className="vp-pistas">
              {voices.tracks.length > 1 && (
                <span className="voice-now">{t('Voz: {name}', { name: voiceLabel(voices.tracks[voices.track]) })}</span>
              )}
              {subs.subs.length > 0 && (
                <span className="voice-now">
                  {subNow ? t('Subtítulos: {name}', { name: subLabel(subNow) }) : t('Subtítulos: no')}
                </span>
              )}
            </p>
            {panel === 'mando' && elegir === 'voz' ? (
              <div className="vp-botones vp-elegir">
                {voices.tracks.map((tr, i) => (
                  <button
                    key={tr.index}
                    className={i === voices.track ? 'vp-opcion on' : 'vp-opcion'}
                    onClick={() => {
                      player.current?.setVoice(i);
                      setElegir('no');
                      verPanel('mando', '.vp-voz');
                    }}
                  >
                    {voiceLabel(tr)}
                  </button>
                ))}
                <button className="vp-cerrar" onClick={() => { setElegir('no'); verPanel('mando', '.vp-voz'); }}>
                  {t('← Atrás')}
                </button>
              </div>
            ) : panel === 'mando' && elegir === 'subs' ? (
              <div className="vp-botones vp-elegir">
                <button
                  className={subs.sub < 0 ? 'vp-opcion on' : 'vp-opcion'}
                  onClick={() => {
                    player.current?.setSubtitles(-1);
                    setElegir('no');
                    verPanel('mando', '.vp-subs');
                  }}
                >
                  {t('Sin subtítulos')}
                </button>
                {subs.subs.map((x) => (
                  <button
                    key={x.index}
                    className={x.index === subs.sub ? 'vp-opcion on' : 'vp-opcion'}
                    onClick={() => {
                      player.current?.setSubtitles(x.index);
                      setElegir('no');
                      verPanel('mando', '.vp-subs');
                    }}
                  >
                    {subLabel(x)}
                  </button>
                ))}
                <button className="vp-cerrar" onClick={() => { setElegir('no'); verPanel('mando', '.vp-subs'); }}>
                  {t('← Atrás')}
                </button>
              </div>
            ) : panel === 'mando' ? (
              <div className="vp-botones">
                <button className="vp-atras" onClick={() => { player.current?.seek(tiempo - SEEK_STEP); tocarPanel(); }}>
                  {t('⏪ 10 s')}
                </button>
                <button
                  className="vp-play"
                  onClick={() => {
                    if (video && video.paused) void video.play();
                    else if (video) video.pause();
                    tocarPanel();
                  }}
                >
                  {video && video.paused ? t('▶ Seguir') : t('❚❚ Pausa')}
                </button>
                <button className="vp-adelante" onClick={() => { player.current?.seek(tiempo + SEEK_STEP); tocarPanel(); }}>
                  {t('10 s ⏩')}
                </button>
                <button className="vp-voz" onClick={cambiarVozPanel}>
                  {voices.tracks.length > 1
                    ? t('Idioma: {name}', { name: voiceLabel(voices.tracks[voices.track]) })
                    : t('Idioma')}
                </button>
                <button className="vp-subs" onClick={cambiarSubsPanel}>
                  {subs.subs.length ? (subNow ? t('Subtítulos: {name}', { name: subLabel(subNow) }) : t('Subtítulos: no')) : t('Subtítulos')}
                </button>
                <button
                  className="vp-ajustes"
                  onClick={() => {
                    ocultarPanel();
                    onAjustes();
                  }}
                >
                  {t('Ajustes')}
                </button>
                <button className="vp-volver" onClick={() => setWatching(false)}>
                  {t('← Volver')}
                </button>
              </div>
            ) : (
              <span className="vp-ayuda">{t('OK pausa y más opciones · ◀▶ 10 s · ▼ idioma y subtítulos · Atrás volver a la lista')}</span>
            )}
            {avisoPanel && panel === 'mando' && <p className="vp-aviso">{avisoPanel}</p>}
          </div>
        )}

        <aside>
          <div className="sections">
            {SECTIONS.map((x) => (
              <button
                key={x.id}
                className={x.id === section ? 'tab on' : 'tab'}
                aria-pressed={x.id === section}
                onClick={() => changeSection(x.id)}
              >
                {t(x.label)}
              </button>
            ))}
          </div>

          {open ? (
            <div className="series-head">
              <button className="ghost back" onClick={() => setOpen(null)}>
                {t('← Series')}
              </button>
              <strong>{open.series.name}</strong>
            </div>
          ) : (
            <input
              type="search"
              aria-label={t(info.search)}
              placeholder={t(info.search)}
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          )}
          {open ? (
            seasons.length > 1 && (
              <select
                aria-label={t('Temporada')}
                value={open.season}
                onChange={(e) => setOpen({ ...open, season: Number(e.target.value) })}
              >
                {seasons.map((n) => (
                  <option key={n} value={n}>
                    {t('Temporada {n}', { n })}
                  </option>
                ))}
              </select>
            )
          ) : section !== 'live' ? (
            !browsing && (
              <div className="series-head con-filtro">
                <button
                  className="ghost back"
                  onClick={() => {
                    setQ('');
                    setCategory(PICK);
                  }}
                >
                  {t('← Categorías')}
                </button>
                <button className="filtro-cat" aria-haspopup="dialog" onClick={() => setEligiendoCat(true)}>
                  <span className="filtro-rotulo">{t('Categoría')}</span>
                  <strong>{category === PICK || category === ALL ? t('Todas') : category === LATER ? t(LATER) : label(category)}</strong>
                </button>
                <select className="orden" aria-label={t('Orden')} value={orden} onChange={(e) => setOrden(e.target.value as Orden)}>
                  {ORDENES.map((o) => (
                    <option key={o.id} value={o.id}>
                      {t(o.label)}
                    </option>
                  ))}
                </select>
              </div>
            )
          ) : (
            <div className="cat-fila">
            {tv ? (
              // El desplegable de la tele no deja claro en qué grupo se está: se usa la misma ventana que en películas.
              <button className="filtro-cat" aria-haspopup="dialog" onClick={() => setEligiendoCat(true)}>
                <strong>{label(category)}</strong>
                {(tabs.find((c) => c.name === category)?.count ?? -1) >= 0 && (
                  <span className="count">{tabs.find((c) => c.name === category)!.count}</span>
                )}
              </button>
            ) : (
            <select
              aria-label={t('Categoría')}
              value={category}
              onChange={(e) => {
                const c = e.target.value;
                abrirCategoria(c, () => setCategory(c));
              }}
            >
              {tabs.map((c) => (
                <option key={c.name} value={c.name}>
                  {bloqueada(section, c.name) ? '🔒 ' : ''}
                  {c.count >= 0 ? `${label(c.name)} (${c.count})` : label(c.name)}
                </option>
              ))}
            </select>
            )}
            <button className="ghost guia-todos" title={t('Guía de todos los canales')} onClick={onGuia}>
              {t('Guía TV')}
            </button>
            </div>
          )}

          {error && (
            <div className="error-lista" role="alert">
              <p className="error">{error}</p>
              <button className="reintentar" onClick={() => reintento.current()}>
                {t('Reintentar')}
              </button>
            </div>
          )}
          {abriendo && abriendo === sitio.current && !open && (
            <p className="empty abriendo" role="status">
              {t('Cargando los capítulos…')}
            </p>
          )}
          {destino && <p className="va-a-tele">{t('📺 Lo que toques se verá en «{tele}»', { tele: destino.nombre })}</p>}

          {open ? (
            <ul className="channels episodes">
              {open.episodes
                .filter((ep) => ep.season === open.season)
                .map((ep) => {
                  const m = episodeMedia(open.series, ep);
                  return (
                    <li key={ep.id} className={`${current?.id === m.id ? 'active' : ''}${current?.id === m.id && destino ? ' en-la-tele' : ''}`}>
                      <button className="channel" onClick={() => play(m)}>
                        <span className="epnum">{ep.episode}</span>
                        <span className="name">{nombreCapitulo(ep.name)}</span>
                        <Watched p={progressMap[m.id]} />
                      </button>
                      {filaTele && <BotonTele que={nombreCapitulo(ep.name)} pedir={() => ({ que: m.name, media: m })} />}
                    </li>
                  );
                })}
            </ul>
          ) : browsing ? (
            <ul className="channels cats">
              {opcionesCat.map((c) => (
                <li key={c.value} className={lastCategory === c.value ? 'active' : ''}>
                  <button className="channel" onClick={() => abrirCategoria(c.value, () => pickCategory(c.value))}>
                    <CartelCategoria name={c.name} logos={c.logos} simbolo={c.simbolo} />
                    <span className="name">{c.cerrada ? `🔒 ${c.name}` : c.name}</span>
                    {c.count >= 0 && <span className="count">{c.count}</span>}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <ul className={section === 'live' ? 'channels' : 'channels carteles'}>
              {items.map((ch, i) => {
                const directo = ch.section === 'live';
                return (
                  <FilaLista
                    key={ch.id}
                    ch={ch}
                    n={i + 1}
                    active={ch.section === 'series' ? Boolean(current?.id.startsWith(`${ch.id}/`)) : current?.id === ch.id}
                    destino={Boolean(destino)}
                    tv={tv}
                    fav={misFavs.has(ch.id)}
                    epg={directo ? epg[ch.id] : undefined}
                    now={directo ? now : 0}
                    p={ch.section === 'movie' ? progressMap[ch.id] : undefined}
                    conTele={filaTele && directo}
                    acciones={acciones}
                  />
                );
              })}
            </ul>
          )}

          {open && open.episodes.length === 0 && (
            <p className="empty">{t('El proveedor no tiene capítulos de esta serie.')}</p>
          )}
          {browsing && !error && total === 0 && <p className="empty">{t('Tu lista no incluye {what}.', { what: t(info.none) })}</p>}
          {!open && !browsing && busy && !error && items.length === 0 && (
            <p className="empty cargando" role="status">
              {t('Cargando la lista…')}
            </p>
          )}
          {!open && !browsing && !busy && !error && items.length === 0 && (
            <p className="empty">
              {total === 0 && (category === ALL || category === PICK) && !q
                ? t('Tu lista no incluye {what}.', { what: t(info.none) })
                : category === FAVS && !q
                  ? t('Aún no tienes favoritos aquí. Márcalos con la estrella.')
                  : category === LATER && !q
                    ? t('No has guardado nada para ver más tarde. Ábrelo y pulsa «Ver más tarde» en su ficha.')
                  : t('No hay {what} que coincidan.', { what: t(info.none) })}
            </p>
          )}
          {!open && !browsing && items.length > 0 && items.length < found && (
            <button className="more" onClick={more}>
              {t('Ver más ({n})', { n: found - items.length })}
            </button>
          )}
          {tv && (
            <p className="hint">
              {open
                ? t('▲▼ moverse · OK ver capítulo · Atrás volver a las series')
                : browsing
                  ? t('◀▶▲▼ moverse · OK abrir categoría')
                  : section !== 'live'
                    ? t('◀▶▲▼ moverse · OK ver la ficha · Atrás categorías')
                    : enPequeno
                      ? t('OK ver · ◀ ir al vídeo · ▶ favorito · Atrás categorías')
                      : t('▲▼ moverse · OK ver · ▶ favorito · Atrás categorías')}
            </p>
          )}
        </aside>
      </main>
      {mini && current && !nativo && (
        <div className="mini-bar" role="region" aria-label={t('Mini reproductor')}>
          <span className="mini-name">{current.name}</span>
          {/* En el móvil no caben las palabras: se queda solo el icono (styles.css). */}
          <button
            className="mini-ampliar"
            aria-label={t('Ver en grande')}
            title={t('Volver a la lista con el vídeo en grande')}
            onClick={onAmpliar}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M7 14H5v5h5v-2H7v-3zM5 10h2V7h3V5H5v5zM17 17h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z" />
            </svg>
            <span>{t('Ver en grande')}</span>
          </button>
          <button className="ghost mini-cerrar" aria-label={t('Cerrar')} title={t('Dejar de ver')} onClick={onCerrar}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M19 6.4L17.6 5 12 10.6 6.4 5 5 6.4l5.6 5.6L5 17.6 6.4 19l5.6-5.6 5.6 5.6 1.4-1.4-5.6-5.6z" />
            </svg>
            <span>{t('Cerrar')}</span>
          </button>
        </div>
      )}
      {eligiendoCat && !mini && (
        <FiltroCategoria
          opciones={section === 'live' ? opcionesCat.filter((c) => c.value !== LATER) : opcionesCat}
          actual={category === PICK ? ALL : category}
          onElegir={filtrarCategoria}
          onClose={() => setEligiendoCat(false)}
        />
      )}
      {ficha && !mini && (
        <Ficha
          item={ficha}
          progreso={progressMap[ficha.id]}
          fav={favs.includes(ficha.id)}
          onFav={() => toggleFav(ficha.id)}
          despues={despues.includes(ficha.id)}
          onDespues={() => toggleDespues(ficha.id)}
          onClose={() => setFicha(null)}
          onVer={(desdeElPrincipio) => verFicha(ficha, desdeElPrincipio)}
          audioSrc={ficha.section === 'movie' ? channelMedia(ficha).src : undefined}
          tele={destino ? destino.nombre : undefined}
        >
          {/* «Ver en la tele» también desde la ficha: se elige la tele y se pone allí. */}
          {conTele && !destino && (
            <button
              className="ghost ficha-tele"
              title={t('Elegir aquí y que lo ponga la tele')}
              onClick={() => {
                const f = ficha;
                setFicha(null);
                envio.pedir(f.section === 'series' ? { que: f.name, luego: () => openSeries(f) } : { que: f.name, media: channelMedia(f) });
              }}
            >
              {envio.teles.length === 1 ? t('📺 Ver en «{tele}»', { tele: envio.teles[0].nombre }) : t('📺 Ver en la tele')}
            </button>
          )}
        </Ficha>
      )}
      {showGuide && liveCurrent && (
        <Guide
          channel={liveCurrent}
          onVerMedia={(m) => {
            setShowGuide(false);
            play(m);
          }}
          onClose={() => setShowGuide(false)}
          onExpired={() => setShowGuide(false)}
        />
      )}
    </div>
  );
}

interface AccionesFila {
  elegir: (ch: Channel) => void;
  fav: (id: string) => void;
  tele: (ch: Channel) => Pedir;
}

/** Un canal, una película o una serie de la lista. */
const FilaLista = memo(function FilaLista({
  ch,
  n,
  active,
  destino,
  tv,
  fav,
  epg,
  now,
  p,
  conTele,
  acciones,
}: {
  ch: Channel;
  n: number;
  active: boolean;
  destino: boolean;
  tv: boolean;
  fav: boolean;
  epg?: Programme[];
  now: number;
  p?: Progress;
  conTele: boolean;
  acciones: MutableRefObject<AccionesFila>;
}) {
  const directo = ch.section === 'live';
  return (
    <li data-id={ch.id} className={`${active ? 'active' : ''}${active && destino ? ' en-la-tele' : ''}`}>
      <button className="channel" onClick={() => acciones.current.elegir(ch)}>
        {/* El número se pinta desde CSS para que no se mezcle con el nombre del canal. */}
        {directo && <span className="num" data-n={n} />}
        {directo ? (
          <>
            <Logo name={ch.name} logo={ch.logo} />
            <ChannelInfo name={ch.name} list={epg} now={now} />
          </>
        ) : (
          <Cartel name={ch.name} logo={ch.logo} rating={ch.rating} p={p} />
        )}
      </button>
      {conTele && <BotonTele que={ch.name} pedir={() => acciones.current.tele(ch)} />}
      <button
        className={`fav ${fav ? 'on' : ''}`}
        disabled={tv && !directo}
        aria-label={fav ? t('Quitar de favoritos') : t('Añadir a favoritos')}
        onClick={() => acciones.current.fav(ch.id)}
      >
        ★
      </button>
    </li>
  );
});

function ChannelInfo({ name, list, now }: { name: string; list?: Programme[]; now: number }) {
  const { live } = onAir(list, now);
  return (
    <span className="info">
      <span className="name">{name}</span>
      {live && (
        <span className="prog">
          <span className="prog-title">
            {hhmm(live.start)} {live.title}
          </span>
          <span className="bar">
            <span style={{ width: `${progress(live, now)}%` }} />
          </span>
        </span>
      )}
    </span>
  );
}
