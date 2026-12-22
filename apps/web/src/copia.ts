// Copia de seguridad: lo que esta app guarda en el aparato (perfiles, favoritos, lo visto, ajustes
// y, en la app de Android, el enlace con el proveedor) en un archivo para llevarlo a otro aparato.
// En la web el enlace con el proveedor no está en el aparato sino en el servidor: no viaja.

import { t } from './i18n';
import { nativo } from './nativo';

const MARCA = 'reproductor-iptv';
const FUENTE = 'iptv.fuente';
/** Con el enlace van también las demás listas guardadas. */
const DEL_ENLACE = [FUENTE, 'iptv.listas'];
/** Lo que es de este aparato y no se lleva: la entrada recordada, el modo tele y el perfil elegido. */
const DEL_APARATO = ['iptv.acceso', 'iptv.tv', 'iptv.perfil'];

const copiable = (k: string | null): k is string => Boolean(k && k.indexOf('iptv.') === 0 && DEL_APARATO.indexOf(k) < 0);

export interface Copia {
  app: string;
  version: number;
  fecha: string;
  datos: Record<string, string>;
}

/** Nombre del archivo: reproductor-iptv-copia-2026-12-06.json. */
export function nombreCopia(): string {
  const d = new Date();
  const dos = (n: number) => (n < 10 ? `0${n}` : String(n));
  return `${MARCA}-copia-${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}.json`;
}

/** La copia en texto y si lleva el enlace con el proveedor (usuario y contraseña). */
export function hacerCopia(): { texto: string; conEnlace: boolean } {
  const datos: Record<string, string> = {};
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!copiable(k)) continue;
      const v = localStorage.getItem(k);
      if (v !== null) datos[k] = v;
    }
  } catch {
    // Sin almacenamiento no hay nada que copiar.
  }
  const copia: Copia = { app: MARCA, version: 1, fecha: new Date().toISOString(), datos };
  return { texto: JSON.stringify(copia, null, 1), conEnlace: FUENTE in datos };
}

/** Comprueba que el texto es una copia de esta app. Lanza un error con un mensaje para el usuario. */
export function leerCopia(texto: string): Copia {
  let c: Partial<Copia> | null = null;
  try {
    c = JSON.parse(texto);
  } catch {
    // Se dice abajo.
  }
  if (!c || c.app !== MARCA || !c.datos || typeof c.datos !== 'object') {
    throw new Error(t('Ese archivo no es una copia de esta app. Elige el archivo que guardaste con «Guardar copia».'));
  }
  const datos: Record<string, string> = {};
  for (const k of Object.keys(c.datos)) {
    const v = (c.datos as Record<string, unknown>)[k];
    if (copiable(k) && typeof v === 'string') datos[k] = v;
  }
  return { app: MARCA, version: Number(c.version) || 1, fecha: String(c.fecha || ''), datos };
}

/**
 * Pone lo de la copia en este aparato en lugar de lo que había (perfiles, favoritos, ajustes…).
 * El enlace con el proveedor solo se usa en la app de Android; si la copia no lo trae, se deja el
 * que hubiera. Devuelve si se ha recuperado el enlace.
 */
export function restaurar(c: Copia): boolean {
  const conEnlace = nativo && FUENTE in c.datos;
  const borrar: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (copiable(k) && (DEL_ENLACE.indexOf(k) < 0 || conEnlace)) borrar.push(k);
  }
  for (const k of borrar) localStorage.removeItem(k);
  for (const k of Object.keys(c.datos)) {
    if (DEL_ENLACE.indexOf(k) >= 0 && !conEnlace) continue;
    localStorage.setItem(k, c.datos[k]);
  }
  return conEnlace;
}

/** Descarga la copia como archivo (navegador). */
export function descargar(nombre: string, texto: string) {
  const url = URL.createObjectURL(new Blob([texto], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}
