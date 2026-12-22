import { api, type Media, type Section } from './api';
import { hayOcultas } from './parental';

/** De lo ya visto, lo que se puede enseñar ahora: fuera lo de categorías con control parental. */
export async function visibles(lista: Media[]): Promise<Media[]> {
  if (!hayOcultas() || !lista.length) return lista;
  // Lo ya emitido de un canal (id@hora) se mira como el canal.
  const raiz = (m: Media) => m.id.split('/')[0].replace(/@\d+/, '');
  const ids = lista.map(raiz);
  const vistos = await Promise.all(
    (['live', 'movie', 'series'] as Section[]).map((section) =>
      api.channels({ section, ids, limit: 100 }).then((r) => r.items.map((ch) => ch.id), () => [] as string[]),
    ),
  );
  const buenos = ([] as string[]).concat(...vistos);
  return lista.filter((m) => buenos.indexOf(raiz(m)) >= 0);
}
