// Hasta 2026-12 cada canal, película o serie se guardaba por su posición en la lista del proveedor.
// Cuando el proveedor añadía o quitaba algo, los favoritos y «Seguir viendo» pasaban a señalar otra
// cosa. Ahora cada uno tiene un id que no cambia (catalogo.ts) y esto pasa lo ya guardado.

import { api, type Media } from './api';
import { leer } from './comun';
import { claves } from './perfil';

const viejo = (id: unknown): id is string => typeof id === 'string' && /^\d+(\/|$)/.test(id);
const raiz = (id: string) => id.split('/')[0];

type Nuevos = Record<string, { id: string; name: string }>;

const listaDe = <T>(k: string): T[] => {
  const l = leer<T[]>(k, []);
  return Array.isArray(l) ? l : [];
};
const mapaDe = (k: string): Record<string, unknown> => {
  const m = leer<Record<string, unknown>>(k, {});
  return m && typeof m === 'object' ? m : {};
};

/** Los ids antiguos que quedan en este aparato, de todos los perfiles. */
function idsViejos(): string[] {
  const ids: string[] = [];
  for (const k of claves('favs').concat(claves('despues'))) ids.push(...listaDe<string>(k));
  for (const k of claves('progress')) ids.push(...Object.keys(mapaDe(k)));
  for (const k of claves('recientes')) ids.push(...listaDe<Media>(k).map((m) => m && m.id));
  for (const k of claves('current')) {
    const m = leer<Media | null>(k, null);
    if (m) ids.push(m.id);
  }
  const raices = ids.filter(viejo).map(raiz);
  return raices.filter((x, i) => raices.indexOf(x) === i);
}

export const hayIdsViejos = () => idsViejos().length > 0;

function aplicar(nuevos: Nuevos) {
  const cambiar = (id: string): string | null => {
    if (!viejo(id)) return id;
    const n = nuevos[raiz(id)];
    return n ? n.id + id.slice(raiz(id).length) : null;
  };
  const medio = (m: Media | null): Media | null => {
    if (!m || !viejo(m.id)) return m;
    const n = nuevos[raiz(m.id)];
    const id = cambiar(m.id);
    // Se guardó también el nombre: si ya no coincide, la lista había cambiado y no se sabe qué era.
    const nombre = (m.name || '').split(' · ')[0];
    if (!n || !id || (nombre && n.name.indexOf(nombre) !== 0)) return null;
    const src = id.indexOf('/') >= 0 ? `/api/series/${id}` : `/api/stream/${id}`;
    return { ...m, id, src };
  };
  const guardar = (k: string, v: unknown) => localStorage.setItem(k, JSON.stringify(v));

  for (const k of claves('favs').concat(claves('despues'))) {
    if (localStorage.getItem(k) !== null) guardar(k, listaDe<string>(k).map(cambiar).filter(Boolean));
  }
  for (const k of claves('progress')) {
    if (localStorage.getItem(k) === null) continue;
    const antes = mapaDe(k);
    const despues: Record<string, unknown> = {};
    for (const id of Object.keys(antes)) {
      const n = cambiar(id);
      if (n) despues[n] = antes[id];
    }
    guardar(k, despues);
  }
  for (const k of claves('recientes')) {
    if (localStorage.getItem(k) !== null) guardar(k, listaDe<Media>(k).map(medio).filter(Boolean));
  }
  for (const k of claves('current')) {
    const m = leer<Media | null>(k, null);
    if (m) guardar(k, medio(m));
  }
}

/** Como mucho se espera esto: si el proveedor no contesta, se vuelve a intentar otro día. */
const ESPERA = 20_000;
const TANDA = 300;

export async function pasarIds(): Promise<void> {
  const ids = idsViejos();
  const pedir = async () => {
    const nuevos: Nuevos = {};
    for (let i = 0; i < ids.length; i += TANDA) {
      const r = await api.ids(ids.slice(i, i + TANDA));
      for (const v of Object.keys(r.ids)) nuevos[v] = r.ids[v];
    }
    return nuevos;
  };
  try {
    const nuevos = await Promise.race([
      pedir(),
      new Promise<null>((ok) => window.setTimeout(() => ok(null), ESPERA)),
    ]);
    if (nuevos) aplicar(nuevos);
  } catch {
    // Sin lista (o sin conexión) no se toca nada: se probará al volver a abrir la app.
  }
}
