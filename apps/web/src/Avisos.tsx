import { useEffect, useRef, useState } from 'react';
import { api, type Kind, type Media, type Programme } from './api';
import { ANTELACION, avisos, hayAviso, mandarAvisos, ponerAviso, quitarAviso, useAvisos, type Aviso } from './avisos';
import { deEstaLista } from './comun';
import { hhmm } from './Guide';
import { t } from './i18n';
import { nativo, nativoEsTele } from './nativo';
import { conPremium } from './premium';
import { dialogoAbierto, isBack, isOk } from './tv';

type Canal = { id: string; name: string; logo?: string; kind: Kind };

/** Lo ya emitido de un canal, como algo que se puede ver. */
export const emitidoMedia = (ch: Canal, p: Programme): Media => ({
  id: `${ch.id.replace('~', `@${p.start}~`)}${ch.id.indexOf('~') < 0 ? `@${p.start}` : ''}`,
  name: `${p.title} · ${ch.name}`,
  kind: ch.kind,
  src: `/api/archivo/${ch.id}?desde=${p.start}&hasta=${p.stop}`,
  live: false,
  logo: ch.logo || undefined,
});

/** ¿Se puede ver desde el principio? (Ha empezado y el proveedor guarda lo de ese día.) */
export const seGuarda = (dias: number | undefined, p: Programme) => Boolean(dias) && p.start < Date.now() && p.start > Date.now() - dias! * 86_400_000;

/**
 * Botones de un programa de la guía: si aún no ha empezado, avisar cuando empiece; si ya ha
 * empezado y el proveedor lo guarda, verlo desde el principio.
 */
export function BotonesPrograma({ ch, p, dias, onVerMedia }: { ch: Canal; p: Programme; dias?: number; onVerMedia: (m: Media) => void }) {
  useAvisos();
  const [dicho, setDicho] = useState('');
  if (p.start > Date.now()) {
    const puesto = hayAviso(ch.id, p.start);
    return (
      <>
        <button
          className={puesto ? 'ghost prog-aviso on' : 'prog-aviso'}
          onClick={() => {
            if (puesto) {
              quitarAviso(ch.id, p.start);
              setDicho('');
              return;
            }
            if (!conPremium('avisos')) return;
            ponerAviso(ch, p);
            setDicho(
              nativo && !nativoEsTele()
                ? t('Te avisaremos cuando vaya a empezar, aunque la app esté cerrada.')
                : t('Te avisaremos cuando vaya a empezar si tienes la app abierta.'),
            );
          }}
        >
          {puesto ? t('Quitar el aviso') : t('🔔 Avisarme cuando empiece')}
        </button>
        {dicho && puesto && (
          <p className="notice prog-dicho" role="status">
            {dicho}
          </p>
        )}
      </>
    );
  }
  if (!seGuarda(dias, p)) return null;
  return (
    <button className="prog-emitido" onClick={() => conPremium('emitidos') && onVerMedia(emitidoMedia(ch, p))}>
      {t('▶ Ver desde el principio')}
    </button>
  );
}

/** Cada cuánto se mira si toca avisar (las pruebas no esperan más). */
const MIRAR_MS = 5000;

/**
 * Aviso de que empieza un programa marcado en la guía. Va encima de todo, también del vídeo: con el
 * mando, OK pone el canal y «atrás» lo cierra; lo demás sigue funcionando igual.
 */
export function AvisoPrograma({ onVer }: { onVer: (m: Media) => void }) {
  const [toca, setToca] = useState<{ a: Aviso; media: Media } | null>(null);
  const boton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    mandarAvisos();
    let parado = false;
    const mirar = () => {
      // En la app, con el vídeo a pantalla completa o en segundo plano avisa Android.
      // Con una ventana abierta (la guía, los ajustes) el aviso no se vería: se espera a que se cierre.
      if (document.hidden || dialogoAbierto()) return;
      const a = avisos().filter((x) => x.start - ANTELACION <= Date.now() && deEstaLista(x.id))[0];
      if (!a) return;
      quitarAviso(a.id, a.start);
      void buscarCanal(a.id).then((media) => !parado && media && setToca({ a, media }));
    };
    const timer = window.setInterval(mirar, MIRAR_MS);
    mirar();
    return () => {
      parado = true;
      window.clearInterval(timer);
    };
  }, []);

  const ver = (media: Media) => {
    setToca(null);
    onVer(media);
  };
  useEffect(() => {
    if (!toca) return;
    const antes = document.activeElement as HTMLElement | null;
    const enTele = document.documentElement.classList.contains('tv');
    if (enTele) boton.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (!enTele || (!isOk(e) && !isBack(e))) return;
      const en = document.activeElement;
      // Si se ha ido con las flechas a otra cosa, OK es para esa cosa.
      if (isOk(e) && en && en !== document.body && !en.closest('.aviso-programa')) return;
      e.preventDefault();
      e.stopPropagation();
      if (isOk(e) && !(en && en.classList.contains('aviso-cerrar'))) ver(toca.media);
      else setToca(null);
    };
    window.addEventListener('keydown', onKey, true);
    // Si nadie le hace caso, se quita solo cuando ya lleva un rato empezado.
    const timer = window.setTimeout(() => setToca(null), 3 * 60_000);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.clearTimeout(timer);
      if (enTele && antes && document.body.contains(antes)) antes.focus();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toca]);

  if (!toca) return null;
  const { a, media } = toca;
  const vars = { hora: hhmm(a.start), canal: a.canal };
  return (
    <div className="aviso-programa" role="alert">
      <span className="aviso-texto">
        <strong>{a.titulo}</strong>
        <span>{Date.now() < a.start ? t('Empieza a las {hora} en {canal}', vars) : t('Ha empezado a las {hora} en {canal}', vars)}</span>
      </span>
      <button ref={boton} className="aviso-ver" onClick={() => ver(media)}>
        {t('Ver ahora')}
      </button>
      <button className="ghost aviso-cerrar" onClick={() => setToca(null)}>
        {t('Cerrar')}
      </button>
    </div>
  );
}

/** El canal, si sigue en la lista y no está bloqueado con el control parental. */
export const buscarCanal = (id: string): Promise<Media | null> =>
  api.channels({ section: 'live', ids: [id], limit: 1 }).then(
    ({ items: [ch] }) => (ch ? { id: ch.id, name: ch.name, kind: ch.kind, src: `/api/stream/${ch.id}`, live: true, logo: ch.logo || undefined } : null),
    () => null,
  );

/** Fila del inicio con los programas marcados: al elegir uno se puede quitar. */
export function FilaAvisos() {
  const lista = useAvisos().filter((a) => deEstaLista(a.id));
  const [quitar, setQuitar] = useState(0);
  if (!lista.length) return null;
  return (
    <section className="home-row home-avisos">
      <h2>{t('Próximos avisos')}</h2>
      <div className="home-row-items">
        {lista.map((a) => (
          <button
            key={a.id + a.start}
            className="home-card"
            onClick={() => (quitar === a.start ? quitarAviso(a.id, a.start) : setQuitar(a.start))}
          >
            <span className="home-card-name">{a.titulo}</span>
            <span className="home-card-sub">{quitar === a.start ? t('Pulsa otra vez para quitar el aviso') : `${diaDe(a.start)} ${hhmm(a.start)} · ${a.canal}`}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

/** «Hoy», «Ayer» o el día de la semana. */
export const diaDe = (ms: number) => {
  const d = new Date(ms);
  const ayer = new Date();
  if (d.toDateString() === ayer.toDateString()) return t('Hoy');
  ayer.setDate(ayer.getDate() - 1);
  return d.toDateString() === ayer.toDateString() ? t('Ayer') : t(DIAS[d.getDay()]);
};
