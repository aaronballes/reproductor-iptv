import { useEffect, useRef, useState } from 'react';
import { api, Unauthorized, type Media, type Programme } from './api';
import { BotonesPrograma, diaDe, seGuarda } from './Avisos';
import { t } from './i18n';

const pad = (n: number) => (n < 10 ? `0${n}` : String(n));

/** Hora local en formato 21:30 (sin toLocaleTimeString, que varía en las teles antiguas). */
export const hhmm = (t: number) => {
  const d = new Date(t);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** Programa que se emite ahora y el siguiente, según la hora indicada. */
export function onAir(list: Programme[] | undefined, now: number) {
  const rest = (list ?? []).filter((p) => p.stop > now);
  const live = rest[0] && rest[0].start <= now ? rest[0] : undefined;
  return { live, next: live ? rest[1] : rest[0] };
}

export const progress = (p: Programme, now: number) =>
  Math.max(0, Math.min(100, ((now - p.start) / (p.stop - p.start)) * 100));

/** Programación del canal que se está viendo. */
export function Guide({
  channel,
  onVerMedia,
  onClose,
  onExpired,
}: {
  channel: Media;
  /** Ver un programa ya emitido. */
  onVerMedia: (m: Media) => void;
  onClose: () => void;
  onExpired: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [list, setList] = useState<Programme[] | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<number | null>(null);
  // Días que guarda el proveedor lo ya emitido de este canal (0: nada) y si se está viendo esa lista.
  const [dias, setDias] = useState(0);
  const [pasados, setPasados] = useState(false);

  useEffect(() => {
    dialog.current?.showModal();
    api
      .channels({ section: 'live', ids: [channel.id], limit: 1 })
      .then(({ items: [ch] }) => {
        const n = (ch && ch.archivo) || 0;
        setDias(n);
        return api.epg([channel.id], 500, n ? Date.now() - n * 86_400_000 : 0);
      })
      .then((r) => setList(r.guide[channel.id] ?? []))
      .catch((err) => {
        if (err instanceof Unauthorized) onExpired();
        else setError(t('No se ha podido cargar la guía. Inténtalo de nuevo en un momento.'));
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const now = Date.now();
  // Lo que se está emitiendo y lo siguiente o, al revés (lo último primero), lo que ya ha terminado.
  const vistos = (list || []).filter((p) => p.stop <= now && seGuarda(dias, p)).reverse();
  const filas = pasados ? vistos : (list || []).filter((p) => p.stop > now).slice(0, 30);
  return (
    <dialog ref={dialog} className="users guide" onClose={onClose}>
      <h2>{t('Guía · {name}', { name: channel.name })}</h2>
      {!list && !error && <p className="empty">{t('Cargando la programación…')}</p>}
      {list && list.length === 0 && (
        <p className="empty">{t('Este canal no tiene guía de programación.')}</p>
      )}
      {error && <p className="error">{error}</p>}
      {vistos.length > 0 && (
        <button
          className="guide-pasados"
          onClick={() => {
            setPasados(!pasados);
            setOpen(null);
          }}
        >
          {pasados ? t('Lo de ahora y lo siguiente') : t('↺ Ver lo ya emitido')}
        </button>
      )}
      {filas.length > 0 && (
        <ul>
          {filas.map((p) => (
            <li key={p.start}>
              <button
                className={`prog-row${p.start <= now && !pasados ? ' live' : ''}${open === p.start ? ' open' : ''}`}
                onClick={() => setOpen(open === p.start ? null : p.start)}
              >
                <span className="time">
                  {pasados && `${diaDe(p.start)} · `}
                  {hhmm(p.start)}–{hhmm(p.stop)}
                </span>
                <span className="title">
                  {p.start <= now && !pasados && <em>{t('Ahora · ')}</em>}
                  {p.title}
                </span>
                {p.desc && <span className="desc">{p.desc}</span>}
              </button>
              {open === p.start && <BotonesPrograma ch={channel} p={p} dias={dias} onVerMedia={onVerMedia} />}
            </li>
          ))}
        </ul>
      )}
      <button className="ghost close" onClick={() => dialog.current?.close()}>
        {t('Cerrar')}
      </button>
    </dialog>
  );
}
