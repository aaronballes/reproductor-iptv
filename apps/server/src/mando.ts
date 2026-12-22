// «Ver en la tele»: el móvil elige y la tele lo pone. Las teles con la app abierta en modo tele
// preguntan cada pocos segundos si hay algo para ellas; el móvil deja ahí lo que se ha elegido.
// Solo viajan el nombre y la dirección de la app (/api/stream/…), nunca la del proveedor.

/** Una tele se da por apagada si lleva este tiempo sin preguntar. */
export const TELE_VIVA_MS = 15_000;
const MAX_TELES = 20;

export interface Tele {
  id: string;
  nombre: string;
}

interface Registro extends Tele {
  visto: number;
  orden: string | null;
}

const ID = /^[A-Za-z0-9_-]{6,40}$/;
const SRC = /^\/api\/(stream|archivo|series)\/[^\s"<>\\]{1,400}$/;
const KINDS = ['hls', 'mpegts', 'file'];
/** Idioma de voz o subtítulos elegido en la ficha ('es', 'spa', 'sí'…; '' sin subtítulos). */
const IDIOMA = /^(?:[a-z0-9-]{0,12}|sí)$/;

type OrdenValida = {
  media: { id: string; name: string; kind: string; src: string; live: boolean; logo?: string };
  voz?: string;
  subtitulos?: string;
};

export const idValido = (id: unknown): id is string => typeof id === 'string' && ID.test(id);

/** Nombre limpio para enseñarlo en el móvil. */
export const nombreValido = (n: unknown) =>
  (typeof n === 'string' ? n : '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 40) || 'Tele';

/**
 * Lo que se manda a la tele, ya comprobado: algo de la propia app y nada más (ni direcciones de
 * fuera ni campos de sobra). null si no vale.
 */
export function ordenValida(o: unknown): OrdenValida | null {
  const m = o && typeof o === 'object' ? (o as { media?: unknown }).media : null;
  if (!m || typeof m !== 'object') return null;
  const x = m as Record<string, unknown>;
  if (typeof x.id !== 'string' || !x.id || x.id.length > 200) return null;
  if (typeof x.name !== 'string' || x.name.length > 300) return null;
  if (typeof x.kind !== 'string' || KINDS.indexOf(x.kind) < 0) return null;
  if (typeof x.src !== 'string' || !SRC.test(x.src)) return null;
  const media: { id: string; name: string; kind: string; src: string; live: boolean; logo?: string } = {
    id: x.id,
    name: x.name,
    kind: x.kind,
    src: x.src,
    live: Boolean(x.live),
  };
  if (typeof x.logo === 'string' && /^https?:\/\//.test(x.logo) && x.logo.length < 500) media.logo = x.logo;
  const orden: OrdenValida = { media };
  const y = o as { voz?: unknown; subtitulos?: unknown };
  if (typeof y.voz === 'string' && y.voz && IDIOMA.test(y.voz)) orden.voz = y.voz;
  if (typeof y.subtitulos === 'string' && IDIOMA.test(y.subtitulos)) orden.subtitulos = y.subtitulos;
  return orden;
}

/** Buzón de las teles (en memoria: si se reinicia el servidor, las teles vuelven a apuntarse solas). */
export class Buzon {
  private teles = new Map<string, Registro>();

  private limpiar(ahora: number) {
    for (const [id, r] of this.teles) if (ahora - r.visto > TELE_VIVA_MS) this.teles.delete(id);
  }

  /** Teles encendidas ahora. */
  lista(ahora = Date.now()): Tele[] {
    this.limpiar(ahora);
    return [...this.teles.values()].map(({ id, nombre }) => ({ id, nombre }));
  }

  /** La tele pregunta: queda apuntada y se lleva lo que le hayan mandado (una sola vez). */
  esperar(id: string, nombre: string, ahora = Date.now()): string | null {
    this.limpiar(ahora);
    let r = this.teles.get(id);
    if (!r) {
      if (this.teles.size >= MAX_TELES) return null;
      r = { id, nombre, visto: ahora, orden: null };
      this.teles.set(id, r);
    }
    r.visto = ahora;
    r.nombre = nombre;
    const orden = r.orden;
    r.orden = null;
    return orden;
  }

  /** Deja algo para una tele. false si esa tele ya no está encendida. */
  mandar(id: string, orden: string, ahora = Date.now()): boolean {
    this.limpiar(ahora);
    const r = this.teles.get(id);
    if (!r) return false;
    r.orden = orden;
    return true;
  }
}
