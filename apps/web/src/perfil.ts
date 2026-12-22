// Perfiles: cada persona de la casa con sus favoritos, lo que ha visto y por dónde va.
// Se guardan en el propio aparato (como lo demás de esta app), no en el servidor.

import { leer } from './comun';
import { t } from './i18n';

export interface Perfil {
  id: string;
  nombre: string;
  /** Color del círculo con la inicial (posición en COLORES). */
  color: number;
}

const LISTA = 'iptv.perfiles';
const ELEGIDO = 'iptv.perfil';
/** El primero usa las claves de siempre: lo guardado antes de haber perfiles es suyo. */
export const PRINCIPAL = 'principal';
export const COLORES = ['#2563eb', '#e11d48', '#16a34a', '#9333ea', '#ea580c', '#0891b2', '#ca8a04', '#db2777'];
export const MAX_PERFILES = 8;
/** Lo que se guarda por perfil. */
const DATOS = ['favs', 'progress', 'current', 'recientes', 'despues', 'avisos'];

const valido = (p: Perfil) => p && typeof p.id === 'string' && p.id && typeof p.nombre === 'string';

export function perfiles(): Perfil[] {
  const lista = leer<Perfil[]>(LISTA, []);
  const buenos = Array.isArray(lista) ? lista.filter(valido) : [];
  return buenos.length ? buenos : [{ id: PRINCIPAL, nombre: t('Principal'), color: 0 }];
}

function guardar(lista: Perfil[]) {
  try {
    localStorage.setItem(LISTA, JSON.stringify(lista));
  } catch {
    // Sin almacenamiento no se pueden guardar perfiles.
  }
}

let activo = PRINCIPAL;

/** Clave en este aparato de algo del perfil que se está usando ("favs", "progress"…). */
export const clave = (what: string) => (activo === PRINCIPAL ? `iptv.${what}` : `iptv.p.${activo}.${what}`);

/** La misma clave para todos los perfiles (para borrar algo de todos). */
export const claves = (what: string) =>
  perfiles().map((p) => (p.id === PRINCIPAL ? `iptv.${what}` : `iptv.p.${p.id}.${what}`));

export function usarPerfil(id: string) {
  activo = id;
  try {
    sessionStorage.setItem(ELEGIDO, id);
  } catch {
    // Se volverá a preguntar al recargar.
  }
}

export function olvidarPerfilElegido() {
  try {
    sessionStorage.removeItem(ELEGIDO);
  } catch {
    // Nada que olvidar.
  }
}

/**
 * Perfil con el que empezar: el elegido antes en esta misma visita o, si solo hay uno, ese.
 * Con varios, null: hay que preguntar quién va a ver.
 */
export function perfilInicial(): string | null {
  const lista = perfiles();
  let elegido: string | null = null;
  try {
    elegido = sessionStorage.getItem(ELEGIDO);
  } catch {
    // Sin almacenamiento de la visita.
  }
  const id = lista.some((p) => p.id === elegido) ? elegido : lista.length === 1 ? lista[0].id : null;
  if (id) usarPerfil(id);
  return id;
}

export function nombreDe(id: string): Perfil | undefined {
  return perfiles().filter((p) => p.id === id)[0];
}

export function crearPerfil(nombre: string): Perfil[] {
  const lista = perfiles();
  const usados = lista.map((p) => p.color);
  let color = 0;
  while (usados.indexOf(color) >= 0 && color < COLORES.length - 1) color++;
  const id = `p${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
  const nueva = lista.concat([{ id, nombre, color }]);
  guardar(nueva);
  return nueva;
}

export function renombrarPerfil(id: string, nombre: string): Perfil[] {
  const nueva = perfiles().map((p) => (p.id === id ? { ...p, nombre } : p));
  guardar(nueva);
  return nueva;
}

/** Borra el perfil y todo lo suyo (favoritos, historial y por dónde iba). */
export function borrarPerfil(id: string): Perfil[] {
  const lista = perfiles();
  if (lista.length < 2) return lista;
  for (const what of DATOS) {
    try {
      localStorage.removeItem(id === PRINCIPAL ? `iptv.${what}` : `iptv.p.${id}.${what}`);
    } catch {
      // Nada que borrar.
    }
  }
  const nueva = lista.filter((p) => p.id !== id);
  guardar(nueva);
  return nueva;
}
