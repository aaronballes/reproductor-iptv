import { useContext, useEffect, useRef, useState } from 'react';
import type { Media } from './api';
import { EnvioCtx, type Envio, type Pedir } from './envio';
import { t } from './i18n';
import { MandoTele } from './MandoTele';

/** «Ver en la tele», siempre en el mismo sitio. Con una tele conectada dice cuál es. */
export function BotonVerTele({ className = 'ghost' }: { className?: string }) {
  const envio = useContext(EnvioCtx);
  if (!envio || !envio.puede || envio.destino) return null;
  return (
    <button className={`${className} ver-tele-btn`} title={t('Elegir aquí y que lo ponga la tele')} onClick={() => envio.pedir({ que: '' })}>
      {t('📺 Ver en la tele')}
    </button>
  );
}

/** Botón de la tele en un canal o un capítulo de la lista. */
export function BotonTele({ que, pedir }: { que: string; pedir: () => Pedir }) {
  const envio = useContext(EnvioCtx)!;
  return (
    <button className="a-tele" title={t('Ver en la tele')} aria-label={t('Ver «{que}» en la tele', { que })} onClick={() => envio.pedir(pedir())}>
      📺
    </button>
  );
}

/** Qué está pasando en la tele, en pocas palabras. */
export function resumen(e: Envio): string {
  const tele = e.destino ? e.destino.nombre : '';
  if (e.fase === 'permiso') return t('Falta el permiso de «{tele}»', { tele });
  if (e.fase === 'negado') return t('«{tele}» no ha dado permiso', { tele });
  if (e.fase === 'abriendo') return t('Abriendo en «{tele}»…', { tele });
  if (e.fase === 'viendo') return e.estado && e.estado.pausa ? t('En pausa en «{tele}»', { tele }) : t('Se está viendo en «{tele}»', { tele });
  if (e.fase === 'fallo') return t('No se ha podido poner en «{tele}»', { tele });
  if (e.fase === 'parada') return t('Ya no se ve en «{tele}»', { tele });
  if (e.fase === 'perdida') return t('Se ha perdido «{tele}»', { tele });
  return t('Conectado a «{tele}»', { tele });
}

const ayuda = (e: Envio) =>
  e.fase === 'permiso'
    ? t('Mira la tele y elige «Permitir» con el mando. Solo lo pregunta la primera vez.')
    : e.fase === 'negado'
      ? t('Vuelve a tocar lo que quieras ver y elige «Permitir» en la tele.')
      : e.aviso;

/**
 * Barra de abajo mientras hay una tele conectada, en todas las pantallas: qué se ve en ella, pausa y,
 * al tocarla, el mando entero.
 */
export function BarraTele({ onAqui }: { onAqui: (m: Media) => void }) {
  const envio = useContext(EnvioCtx)!;
  const { destino, media, estado, fase } = envio;
  const [abierto, setAbierto] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const hay = Boolean(destino);
  useEffect(() => {
    if (abierto && hay) dialog.current?.showModal();
    if (!hay) setAbierto(false);
  }, [abierto, hay]);
  useEffect(() => {
    document.documentElement.classList.toggle('con-tele', hay);
    return () => document.documentElement.classList.remove('con-tele');
  }, [hay]);
  if (!destino) return null;
  const texto = ayuda(envio);
  const mal = fase === 'fallo' || fase === 'perdida' || fase === 'negado';
  return (
    <>
      <div className={`barra-tele ${fase}`} role="region" aria-label={t('Viendo en otra tele')}>
        <button className="barra-tele-abrir" aria-label={t('Abrir el mando de la tele')} onClick={() => setAbierto(true)}>
          <span className="barra-tele-icono" aria-hidden="true">
            📺
          </span>
          <span className="barra-tele-textos" role="status">
            <span className="barra-tele-fase">{resumen(envio)}</span>
            <strong>{media ? media.name : t('Toca lo que quieras ver')}</strong>
            {texto && <span className={mal ? 'barra-tele-ayuda error' : 'barra-tele-ayuda'}>{texto}</span>}
          </span>
        </button>
        {estado && fase === 'viendo' ? (
          <button className="barra-tele-boton" aria-label={estado.pausa ? t('Seguir') : t('Pausa')} onClick={() => envio.accion(estado.pausa ? 'seguir' : 'pausa')}>
            {estado.pausa ? '▶' : '❚❚'}
          </button>
        ) : fase === 'parada' && media ? (
          <button className="barra-tele-boton" aria-label={t('▶ Ponerlo otra vez')} onClick={() => envio.poner(media)}>
            ▶
          </button>
        ) : fase === 'lista' || fase === 'perdida' ? (
          <button className="barra-tele-boton" aria-label={t('Dejar de mandar a la tele')} onClick={() => void envio.parar()}>
            ✕
          </button>
        ) : null}
      </div>
      {abierto && (
        <dialog ref={dialog} className="users mando-tele" onClose={() => setAbierto(false)} onClick={(e) => e.target === dialog.current && dialog.current.close()}>
          <MandoTele
            titulo={resumen(envio)}
            ayuda={texto}
            mal={mal}
            media={media}
            estado={estado}
            onAccion={envio.accion}
            onCanal={envio.canal}
            onPoner={fase === 'parada' || mal ? () => media && envio.poner(media) : undefined}
            onAqui={() => {
              dialog.current?.close();
              void envio.parar().then((m) => m && onAqui(m));
            }}
            onParar={() => {
              dialog.current?.close();
              void envio.parar();
            }}
          />
          <button className="ghost close" onClick={() => dialog.current?.close()}>
            {t('Cerrar')}
          </button>
        </dialog>
      )}
    </>
  );
}
