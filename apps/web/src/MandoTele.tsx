import { useEffect, useRef, useState } from 'react';
import type { Media } from './api';
import { t } from './i18n';
import type { Accion, EstadoTele } from './mando';

const reloj = (s: number) => {
  const dos = (n: number) => (n < 10 ? `0${n}` : String(n));
  const h = Math.floor(s / 3600);
  const m = Math.floor(s / 60) % 60;
  return `${h ? `${h}:${dos(m)}` : m}:${dos(Math.floor(s % 60))}`;
};

/** El móvil como mando de la tele: lo que está puesto, por dónde va y los botones para manejarlo. */
export function MandoTele({
  tele,
  media,
  estado,
  parada,
  permiso,
  trayendo,
  onAccion,
  onCanal,
  onPoner,
  onAqui,
}: {
  tele: string;
  /** Lo último que se ha mandado (o lo que está puesto). */
  media: Media | null;
  /** Lo que cuenta la tele, o null si no hay nada puesto o todavía no ha contestado. */
  estado: EstadoTele | null;
  /** La tele está encendida pero ha dejado de ver lo que se le mandó. */
  parada: boolean;
  /** La tele está preguntando si deja mandar («pedido») o ha dicho que no («no»). */
  permiso?: string;
  /** Se está pasando el vídeo de la tele a este aparato. */
  trayendo: boolean;
  onAccion: (accion: Accion, valor?: number) => void;
  /** Canal anterior (-1) o siguiente (1) de la lista, si se puede. */
  onCanal?: (paso: number) => void;
  /** Vuelve a poner en la tele lo último. */
  onPoner: () => void;
  onAqui: () => void;
}) {
  // Entre una noticia y otra de la tele se cuenta aquí, y lo que se toca se enseña ya sin esperarla.
  const [base, setBase] = useState({ t: 0, pausa: false, en: 0 });
  const [, setTick] = useState(0);
  // Recién tocado un botón, lo que llega puede ser de antes de que la tele obedeciera: se espera un poco.
  const tocado = useRef({ id: '', en: 0 });
  const tocar = () => {
    tocado.current = { id: estado ? estado.media.id : '', en: Date.now() };
  };
  useEffect(() => {
    if (!estado) return;
    const en = Date.now();
    const poner = () => setBase({ t: estado.t, pausa: estado.pausa, en });
    const falta = tocado.current.id === estado.media.id ? tocado.current.en + 2500 - en : 0;
    if (falta <= 0) {
      poner();
      return;
    }
    const timer = setTimeout(poner, falta);
    return () => clearTimeout(timer);
  }, [estado]);
  const vod = Boolean(estado && !estado.media.live);
  useEffect(() => {
    if (!vod || base.pausa) return;
    const timer = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [vod, base.pausa]);
  const d = estado ? estado.d : 0;
  const dentro = (s: number) => Math.max(0, d > 0 ? Math.min(s, d) : s);
  const ahora = () => dentro(base.t + (base.pausa ? 0 : (Date.now() - base.en) / 1000));
  // La barra se manda al soltarla, no en cada punto por el que pasa.
  const [arrastre, setArrastre] = useState<number | null>(null);
  const envio = useRef(0);
  useEffect(() => () => window.clearTimeout(envio.current), []);
  const irA = (s: number) => {
    setArrastre(s);
    window.clearTimeout(envio.current);
    envio.current = window.setTimeout(() => {
      setArrastre(null);
      setBase({ ...base, t: s, en: Date.now() });
      tocar();
      onAccion('ir', s);
    }, 400);
  };
  const saltar = (s: number) => {
    setBase({ ...base, t: dentro(ahora() + s), en: Date.now() });
    tocar();
    onAccion('saltar', s);
  };
  const pausar = () => {
    setBase({ t: ahora(), pausa: !base.pausa, en: Date.now() });
    tocar();
    onAccion(base.pausa ? 'seguir' : 'pausa');
  };
  const pos = arrastre === null ? ahora() : arrastre;

  return (
    <>
      <span className="nativo-label">
        {permiso ? t('Falta el permiso de «{tele}»', { tele }) : parada ? t('En «{tele}» no hay nada puesto', { tele }) : t('Se está viendo en «{tele}»', { tele })}
      </span>
      <strong className="nativo-name">{media ? media.name : t('Elige algo en la lista')}</strong>
      {vod && d > 0 && (
        <div className="mando-barra">
          <span>{reloj(pos)}</span>
          <input type="range" aria-label={t('Posición')} min={0} max={d} value={Math.floor(pos)} onChange={(e) => irA(Number(e.target.value))} />
          <span>{reloj(d)}</span>
        </div>
      )}
      {estado && (
        <div className="mando-botones">
          {vod ? (
            <button className="ghost mando-atras" aria-label={t('Atrás 10 segundos')} onClick={() => saltar(-10)}>
              −10 s
            </button>
          ) : (
            onCanal && (
              <button className="ghost mando-canal-menos" onClick={() => onCanal(-1)}>
                {t('Canal −')}
              </button>
            )
          )}
          <button className="mando-pausa" onClick={pausar}>
            {base.pausa ? t('▶ Seguir') : t('❚❚ Pausa')}
          </button>
          {vod ? (
            <button className="ghost mando-adelante" aria-label={t('Adelante 10 segundos')} onClick={() => saltar(10)}>
              +10 s
            </button>
          ) : (
            onCanal && (
              <button className="ghost mando-canal-mas" onClick={() => onCanal(1)}>
                {t('Canal +')}
              </button>
            )
          )}
        </div>
      )}
      {!estado && (
        <p className="nativo-hint" role="status">
          {permiso === 'pedido'
            ? t('Mira la tele y elige «Permitir» con el mando. Solo lo pregunta la primera vez.')
            : permiso
              ? t('La tele no ha dado permiso. Espera un momento, vuelve a tocar lo que quieras ver y elige «Permitir» en la tele.')
              : t('Lo que elijas en la lista se pondrá en la tele.')}
        </p>
      )}
      <div className="en-tele-botones">
        {parada && media && (
          <button className="mando-poner" onClick={onPoner}>
            {t('▶ Ponerlo otra vez')}
          </button>
        )}
        {estado && (
          <button className="ghost mando-parar" onClick={() => onAccion('parar')}>
            {t('Parar la tele')}
          </button>
        )}
        <button className="ghost mando-aqui" disabled={trayendo} onClick={onAqui}>
          {trayendo ? t('Parando la tele…') : t('Verlo aquí')}
        </button>
      </div>
    </>
  );
}
