// «Ver en la tele»: el móvil elige y la tele lo pone. Las teles con la app abierta en modo tele
// preguntan cada pocos segundos si hay algo para ellas; el móvil deja ahí lo que se ha elegido.
// Solo viajan el nombre y la dirección de la app (/api/stream/…), nunca la del proveedor.

/** Una tele se da por apagada si lleva este tiempo sin preguntar. */
export const TELE_VIVA_MS = 15_000;
const MAX_TELES = 20;
const MAX_ORDENES = 10;
/** Lo que se puede hacer desde el móvil con lo que está puesto en la tele. */
const ACCIONES = ['pausa', 'seguir', 'saltar', 'ir', 'parar'];

export interface Tele {
  id: string;
  nombre: string;
  /** Lo que está poniendo (JSON de EstadoTele, ver mando.ts de la web), o vacío si nada. */
  estado: string;
}

interface Registro extends Tele {
  visto: number;
  /** Lo mandado que aún no ha recogido, por orden. */
  ordenes: string[];
  /** Peticiones de la tele que esperan a que le manden algo. */
  despertar: Set<() => void>;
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
  /** Segundo por el que seguir y cuántos segundos hace que se apuntó. */
  desde?: number;
  hace?: number;
};

type AccionValida = { accion: string; valor?: number };
const segundos = (n: unknown): n is number => typeof n === 'number' && isFinite(n) && n >= 0;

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
  const z = o as { desde?: unknown; hace?: unknown };
  if (segundos(z.desde)) orden.desde = Math.floor(z.desde);
  if (segundos(z.hace)) orden.hace = Math.floor(z.hace);
  return orden;
}

/** Pausar, adelantar, parar…: solo las conocidas, con un número si hace falta. null si no vale. */
export function accionValida(o: unknown): AccionValida | null {
  const x = (o && typeof o === 'object' ? o : {}) as { accion?: unknown; valor?: unknown };
  if (typeof x.accion !== 'string' || ACCIONES.indexOf(x.accion) < 0) return null;
  if (x.accion !== 'saltar' && x.accion !== 'ir') return { accion: x.accion };
  return typeof x.valor === 'number' && isFinite(x.valor) ? { accion: x.accion, valor: Math.round(x.valor) } : null;
}

/** Lo que cuenta la tele de lo que está poniendo, comprobado y como texto ('' si no hay nada). */
export function estadoValido(o: unknown): string {
  const orden = ordenValida(o);
  if (!orden) return '';
  const x = o as { t?: unknown; d?: unknown; pausa?: unknown; cargando?: unknown };
  return JSON.stringify({ media: orden.media, t: segundos(x.t) ? x.t : 0, d: segundos(x.d) ? x.d : 0, pausa: Boolean(x.pausa), ...(x.cargando ? { cargando: true } : {}) });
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
    return [...this.teles.values()].map(({ id, nombre, estado }) => ({ id, nombre, estado }));
  }

  /** La tele pregunta: queda apuntada y se lleva lo que le hayan mandado (una sola vez). */
  esperar(id: string, nombre: string, ahora = Date.now()): string | null {
    this.limpiar(ahora);
    let r = this.teles.get(id);
    if (!r) {
      if (this.teles.size >= MAX_TELES) return null;
      r = { id, nombre, visto: ahora, estado: '', ordenes: [], despertar: new Set() };
      this.teles.set(id, r);
    }
    r.visto = ahora;
    r.nombre = nombre;
    return r.ordenes.shift() ?? null;
  }

  /**
   * Igual, pero si no hay nada espera hasta «ms» a que lo manden: así la tele obedece al momento.
   * alCerrar avisa de que la tele ya no escucha (para no darle algo que se perdería).
   */
  async escuchar(id: string, nombre: string, ms: number, alCerrar: (fn: () => void) => void): Promise<string | null> {
    const ya = this.esperar(id, nombre);
    const r = this.teles.get(id);
    if (ya || ms <= 0 || !r) return ya;
    let cerrada = false;
    await new Promise<void>((ok) => {
      const fin = () => {
        clearTimeout(timer);
        r.despertar.delete(fin);
        ok();
      };
      const timer = setTimeout(fin, ms);
      r.despertar.add(fin);
      alCerrar(() => {
        cerrada = true;
        fin();
      });
    });
    return cerrada ? null : this.esperar(id, nombre);
  }

  /** La tele cuenta qué está poniendo. */
  informar(id: string, estado: string) {
    const r = this.teles.get(id);
    if (r) r.estado = estado;
  }

  /** Deja algo para una tele. false si esa tele ya no está encendida. */
  mandar(id: string, orden: string, ahora = Date.now()): boolean {
    this.limpiar(ahora);
    const r = this.teles.get(id);
    if (!r) return false;
    // Un vídeo nuevo deja sin sentido lo que hubiera pendiente para el anterior.
    if (orden.indexOf('{"media"') === 0) r.ordenes = [];
    if (r.ordenes.length < MAX_ORDENES) r.ordenes.push(orden);
    r.despertar.forEach((fn) => fn());
    return true;
  }
}
