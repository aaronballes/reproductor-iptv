// El móvil conectado a una tele («Ver en la tele»). Vive por encima de todas las pantallas: se puede
// volver al inicio, buscar o abrir una ficha sin soltar la tele, y lo que se toca se pone en ella.
// (Cómo se habla con la tele está en mando.ts; la barra y el mando, en BarraTele.tsx.)

import { createContext, useEffect, useRef, useState } from 'react';
import type { Media } from './api';
import { leer, type Progress } from './comun';
import { t } from './i18n';
import { mandar, mandarAccion, soltarVideo, useTeles, type Accion, type EstadoTele, type Tele } from './mando';
import { clave } from './perfil';
import { conPremium } from './premium';

/** Lo que se quiere poner al elegir tele: un vídeo, o algo que hacer luego (abrir una serie). */
export interface Pedir {
  que: string;
  media?: Media;
  canales?: Media[];
  luego?: () => void;
}

/**
 * Cómo va lo que se ha mandado: «lista» (conectada, sin nada elegido), «permiso» (la tele pregunta),
 * «negado», «abriendo», «viendo», «parada» (ya no ve nada), «fallo» y «perdida» (la tele no está).
 */
export type Fase = 'lista' | 'permiso' | 'negado' | 'abriendo' | 'viendo' | 'parada' | 'fallo' | 'perdida';

/** Lo que pone la pantalla de canales mientras está abierta. */
export interface Local {
  progreso: (id: string) => Progress | undefined;
  apuntar: (id: string, p: Progress) => void;
  /** Lo que se está viendo en este aparato (en el navegador), para seguirlo en la tele. */
  viendo: () => { media: Media; t: number; d: number } | null;
}

export interface Envio {
  /** Desde aquí se puede mandar a una tele. */
  puede: boolean;
  /** Teles abiertas ahora, con el nombre con el que se enseñan. */
  teles: Tele[];
  destino: { id: string; nombre: string } | null;
  media: Media | null;
  /** Lo que cuenta la tele de lo último que se mandó (null si todavía nada). */
  estado: EstadoTele | null;
  fase: Fase;
  /** Qué ha pasado, si ha ido mal. */
  aviso: string;
  /** Se está eligiendo tele, o esperando a que se abra una. */
  pidiendo: Pedir | null;
  /** «Ver en la tele»: con una sola tele abierta se conecta ya; si no, se elige o se explica. */
  pedir: (p: Pedir) => void;
  cancelar: () => void;
  /** nombre: el de la tele, si la ha encontrado el reproductor de Android y no esta página. */
  conectar: (id: string, p: Pedir, nombre?: string) => void;
  poner: (m: Media, canales?: Media[]) => void;
  /** Canal siguiente (1) o anterior (-1); undefined si no se sabe la lista. */
  canal?: (paso: number) => void;
  accion: (a: Accion, valor?: number) => void;
  /** Para la tele y se desconecta. Devuelve lo que se estaba viendo. */
  parar: () => Promise<Media | null>;
}

export const EnvioCtx = createContext<Envio | null>(null);

const GUARDADO = 'iptv.destino';
/** Al volver a abrir la app se recupera la tele si no ha pasado mucho. */
const RECORDAR_MS = 6 * 3_600_000;
/** Sin noticias de la tele este tiempo: ya no está. */
const PERDIDA_MS = 10_000;
/** Lo que se le da para empezar a poner algo antes de decir que no contesta. */
const RESPUESTA_MS = 15_000;
const ATASCO_MS = 25_000;

interface Guardado {
  id: string;
  nombre: string;
  media: Media | null;
  at: number;
}

const guardado = (): Guardado | null => {
  const g = leer<Guardado | null>(GUARDADO, null);
  return g && typeof g.id === 'string' && typeof g.nombre === 'string' && Date.now() - g.at < RECORDAR_MS ? g : null;
};

const seguirPor = (p: Progress) => (!p.done && p.t >= 10 ? Math.floor(p.t) : 0);
const igual = (a: Media, b: Media) => a.id === b.id || (a.name === b.name && a.live === b.live);

/** Si hay dos teles que se llaman igual, se numeran. */
const conNombres = (l: Tele[]) =>
  l.map((x) => {
    const iguales = l.filter((y) => y.nombre === x.nombre);
    return iguales.length < 2 ? x : { ...x, nombre: `${x.nombre} ${iguales.indexOf(x) + 1}` };
  });

export function useEnvio(puede: boolean, local: { current: Local | null }, alPoner: (m: Media) => void): Envio {
  const [inicial] = useState(() => (puede ? guardado() : null));
  const [destino, setDestino] = useState<{ id: string; nombre: string } | null>(inicial ? { id: inicial.id, nombre: inicial.nombre } : null);
  const [media, setMedia] = useState<Media | null>(inicial ? inicial.media : null);
  const [canales, setCanales] = useState<Media[]>([]);
  const [pidiendo, setPidiendo] = useState<Pedir | null>(null);
  const [error, setError] = useState('');
  /** Cuándo se mandó lo último; 0 si la tele ya lo tenía puesto. */
  const [mandado, setMandado] = useState(0);
  /** La tele ya ha puesto lo último: si luego pone otra cosa (el capítulo siguiente), aquí se sigue. */
  const [confirmado, setConfirmado] = useState(Boolean(inicial));
  const vivas = conNombres(useTeles(puede, destino || pidiendo ? 1500 : 5000));
  const tele = destino ? vivas.find((x) => x.id === destino.id) : undefined;
  const visto = useRef(Date.now());
  const recuperando = useRef(Boolean(inicial));
  if (tele) {
    visto.current = Date.now();
    recuperando.current = false;
  }
  // El paso del tiempo también cambia lo que se dice («no contesta», «ya no está»).
  const [, setTic] = useState(0);
  useEffect(() => {
    if (!destino) return;
    const timer = window.setInterval(() => {
      setTic((n) => n + 1);
      // Se abrió la app y la tele de antes ya no está: se olvida sin decir nada.
      if (recuperando.current && Date.now() - visto.current > PERDIDA_MS) setDestino(null);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [destino]);

  useEffect(() => {
    if (!puede) return;
    try {
      if (destino) localStorage.setItem(GUARDADO, JSON.stringify({ ...destino, media, at: Date.now() }));
      else localStorage.removeItem(GUARDADO);
    } catch {
      // Sin almacenamiento, al volver a abrir la app habrá que elegir la tele otra vez.
    }
  }, [puede, destino, media, confirmado]);

  const cuenta = (tele && tele.estado) || null;
  useEffect(() => {
    if (!cuenta) return;
    const m = cuenta.media;
    const mismo = media ? igual(media, m) : false;
    if (!mismo && !confirmado) return;
    if (!confirmado) setConfirmado(true);
    if (!mismo) setMedia(m);
    // Por dónde va: así se puede seguir aquí después.
    if (!m.live && cuenta.t > 0) {
      const p = { t: Math.floor(cuenta.t), d: Math.floor(cuenta.d), done: cuenta.d > 0 && cuenta.t >= cuenta.d * 0.95 };
      apuntar(mismo ? media!.id : m.id, p);
    }
    // Solo cuando la tele cuenta algo nuevo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cuenta]);

  const apuntar = (id: string, p: Progress) => {
    if (local.current) {
      local.current.apuntar(id, p);
      return;
    }
    try {
      const k = clave('progress');
      localStorage.setItem(k, JSON.stringify({ ...leer<Record<string, Progress>>(k, {}), [id]: { ...p, at: Date.now() } }));
    } catch {
      // No se recordará por dónde iba.
    }
  };

  const espera = useRef(0);
  const turno = useRef(0);
  useEffect(() => () => window.clearTimeout(espera.current), []);
  const enviar = (id: string, m: Media, lista: Media[], ms = 0) => {
    const n = ++turno.current;
    setMedia(m);
    setCanales(lista);
    setConfirmado(false);
    setError('');
    setMandado(Date.now());
    window.clearTimeout(espera.current);
    espera.current = window.setTimeout(() => {
      soltarVideo()
        .then(() => {
          // Mientras se cerraba el vídeo se ha elegido otra cosa: se manda esa.
          if (n !== turno.current) return;
          const p = local.current ? local.current.progreso(m.id) : leer<Record<string, Progress>>(clave('progress'), {})[m.id];
          return mandar(id, m, p ? { t: seguirPor(p), at: p.at } : undefined);
        })
        .catch((e: Error) => n === turno.current && setError(e.message));
    }, ms);
    alPoner(m);
  };

  const conectar = (id: string, p: Pedir, nombre?: string) => {
    setPidiendo(null);
    const x = vivas.find((y) => y.id === id) || (nombre ? ({ id, nombre } as Tele) : undefined);
    if (!x || !conPremium('tele')) return;
    // Lo que se estuviera viendo aquí sigue en la tele por el mismo punto.
    const aqui = !p.media && !p.luego && local.current ? local.current.viendo() : null;
    if (aqui && !aqui.media.live && aqui.t > 0) apuntar(aqui.media.id, { t: Math.floor(aqui.t), d: Math.floor(aqui.d) });
    setDestino({ id: x.id, nombre: x.nombre });
    visto.current = Date.now();
    const m = p.media || (aqui && aqui.media);
    if (m) enviar(id, m, p.canales || []);
    else {
      // Sin nada elegido no se toca lo que la tele tenga puesto: solo se coge el mando.
      turno.current++;
      setMedia(x.estado ? x.estado.media : null);
      setConfirmado(Boolean(x.estado));
      setCanales([]);
      setError('');
      setMandado(0);
    }
    if (p.luego) p.luego();
  };

  const olvidar = () => {
    turno.current++;
    window.clearTimeout(espera.current);
    setDestino(null);
    setMedia(null);
    setCanales([]);
    setError('');
    setConfirmado(false);
  };

  const i = media && media.live ? canales.findIndex((c) => c.id === media.id) : -1;
  // Lleva un buen rato cargando: por mucho que lo intente, ahí no se está viendo nada.
  const cargandoDesde = useRef(0);
  if (!cuenta || !cuenta.cargando || cuenta.pausa) cargandoDesde.current = 0;
  else if (!cargandoDesde.current) cargandoDesde.current = Date.now();
  const atascado = cargandoDesde.current > 0 && Date.now() - cargandoDesde.current > ATASCO_MS;
  const falloLista = tele && tele.fallo && media && tele.fallo === media.name ? tele.fallo : '';
  const tarde = !confirmado && mandado > 0 && Date.now() - mandado > RESPUESTA_MS;
  const permiso = tele ? tele.permiso : undefined;
  const perdida = !tele && Date.now() - visto.current > PERDIDA_MS;
  const aviso = error
    ? error
    : perdida
      ? t('La tele ya no contesta. Mira que siga encendida y con la app abierta.')
      : falloLista
        ? t('«{nombre}» no está en la lista de la tele. Pon en ella la misma lista que en el móvil o elige otra cosa.', { nombre: falloLista })
        : confirmado && cuenta && (cuenta.error || atascado)
          ? t('La tele no consigue abrirlo. Prueba con otro canal o vídeo.')
          : tarde && !permiso
            ? t('La tele no lo ha puesto todavía. Vuelve a tocarlo o elige otra cosa.')
            : '';
  const fase: Fase =
    permiso === 'pedido'
      ? 'permiso'
      : permiso === 'no'
        ? 'negado'
        : perdida
          ? 'perdida'
          : aviso
            ? 'fallo'
            : !media
              ? 'lista'
              : !confirmado || (cuenta && cuenta.cargando)
                ? 'abriendo'
                : cuenta || !tele
                  ? 'viendo'
                  : 'parada';

  return {
    puede,
    teles: vivas,
    destino,
    media,
    estado: confirmado ? cuenta : null,
    fase,
    aviso,
    pidiendo,
    pedir: (p) => {
      if (!conPremium('tele')) return;
      if (destino && p.media) enviar(destino.id, p.media, p.canales || []);
      else if (vivas.length === 1) conectar(vivas[0].id, p);
      else setPidiendo(p);
    },
    cancelar: () => setPidiendo(null),
    conectar,
    poner: (m, lista) => destino && enviar(destino.id, m, lista || []),
    // Al pasar varios canales seguidos solo se manda el último.
    canal: destino && i >= 0 && canales.length > 1 ? (paso) => enviar(destino.id, canales[(i + paso + canales.length) % canales.length], canales, 500) : undefined,
    accion: (a, valor) => {
      if (!destino) return;
      setError('');
      mandarAccion(destino.id, a, valor).catch((e: Error) => setError(e.message));
    },
    parar: () => {
      const m = media;
      const id = destino && tele ? destino.id : '';
      olvidar();
      // El proveedor suele dejar una sola conexión: se espera a que la tele la suelte.
      return (id ? mandarAccion(id, 'parar').then(() => new Promise((ok) => setTimeout(ok, 1000)), () => {}) : Promise.resolve()).then(() => m);
    },
  };
}
