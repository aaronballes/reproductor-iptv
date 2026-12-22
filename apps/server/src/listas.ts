/**
 * Varias listas (proveedores) guardadas: se usa una cada vez y se cambia de una a otra.
 * Lo comparten el servidor y la app de Android, como catalogo.ts.
 */
import { isConfigured, publicSource, readSourceInput, SourceError, type PublicSource, type Source } from './catalogo.js';

export interface Lista {
  /** '' es la primera, la de siempre. Las demás marcan con el suyo los ids de lo que traen. */
  id: string;
  nombre: string;
  fuente: Source;
}

export interface Listas {
  activa: string;
  listas: Lista[];
}

/** Lo que se enseña de cada lista: nunca la contraseña. */
export interface ListaPublica extends PublicSource {
  id: string;
  nombre: string;
  activa: boolean;
}

export const MAX_LISTAS = 10;
const VACIA: Source = { kind: 'm3u', host: '', user: '', pass: '', m3u: '' };

/** Las guardadas o, si aún no hay (versiones anteriores), una sola con el proveedor de siempre. */
export function listasDe(guardado: unknown, fuente: Source): Listas {
  const g = guardado as Listas | null;
  const buenas = g && Array.isArray(g.listas) ? g.listas.filter((l) => l && typeof l.id === 'string' && l.fuente && isConfigured(l.fuente)) : [];
  if (g && buenas.some((l) => l.id === g.activa)) return { activa: g.activa, listas: buenas };
  return { activa: '', listas: isConfigured(fuente) ? [{ id: '', nombre: 'Lista 1', fuente }] : [] };
}

export const activaDe = (l: Listas): Lista | undefined => l.listas.find((x) => x.id === l.activa);

export const listasPublicas = (l: Listas): ListaPublica[] =>
  l.listas.map(({ id, nombre, fuente }) => ({ ...publicSource(fuente), id, nombre, activa: id === l.activa }));

/** Lo que se ve sin ser administrador: qué lista se usa (y su nombre, si hay varias) o si aún no hay ninguna. */
export const resumenListas = (l: Listas) => ({ sinLista: !activaDe(l), listaId: l.activa, lista: l.listas.length > 1 ? activaDe(l)?.nombre ?? '' : '' });

/**
 * Cómo quedan las listas con lo que llega del formulario: cambia la que diga input.lista (la que
 * se usa, si no dice nada) o añade una con «nueva». La que se guarda pasa a ser la que se usa.
 */
export function guardarEnListas(l: Listas, input: Record<string, unknown>): Listas {
  const cual = input.lista === undefined ? l.activa : String(input.lista);
  const antes = l.listas.find((x) => x.id === cual);
  const nueva = cual === 'nueva';
  if (!antes && !nueva && l.listas.length) throw new SourceError('Esa lista ya no existe. Cierra esta ventana y vuelve a abrirla.');
  if (nueva && l.listas.length >= MAX_LISTAS) throw new SourceError(`Solo se pueden guardar ${MAX_LISTAS} listas. Quita alguna antes de añadir otra.`);
  const fuente = readSourceInput(input, antes ? antes.fuente : VACIA);
  const id = nueva && l.listas.length ? idLibre(l) : antes ? antes.id : '';
  const nombre = String(input.nombre ?? '').trim().slice(0, 40) || antes?.nombre || `Lista ${l.listas.length + 1}`;
  const lista = { id, nombre, fuente };
  return { activa: id, listas: antes ? l.listas.map((x) => (x === antes ? lista : x)) : l.listas.concat([lista]) };
}

/** El primer número libre que no se haya usado hace poco: «b» y la hora, en corto. */
function idLibre(l: Listas): string {
  let n = Date.now();
  while (l.listas.some((x) => x.id === `b${n.toString(36)}`)) n++;
  return `b${n.toString(36)}`;
}

export function usarEnListas(l: Listas, id: string): Listas {
  if (!l.listas.some((x) => x.id === id)) throw new SourceError('Esa lista ya no existe. Cierra esta ventana y vuelve a abrirla.');
  return { ...l, activa: id };
}

export function quitarDeListas(l: Listas, id: string): Listas {
  if (id === l.activa) throw new SourceError('Esa lista se está usando. Usa otra antes de quitarla.');
  return { ...l, listas: l.listas.filter((x) => x.id !== id) };
}
