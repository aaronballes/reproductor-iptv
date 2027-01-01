import { useEffect, useRef, useState } from 'react';
import { direccionLocal } from './cast';
import { t } from './i18n';
import type { Tele } from './mando';
import { nativo } from './nativo';
import { compartir, estadoCompartir, puedeCompartir, type EstadoCompartir } from './wifi';

/** Estado de «Compartir en la wifi» de este aparato, al día (null si no es la app de Android o no hace falta). */
export function useCompartir(cadaMs: number, activo = true): [EstadoCompartir | null, (e: EstadoCompartir) => void] {
  const [estado, setEstado] = useState<EstadoCompartir | null>(() => (activo && puedeCompartir() ? estadoCompartir() : null));
  useEffect(() => {
    if (!activo || !puedeCompartir()) return;
    const timer = window.setInterval(() => {
      const e = estadoCompartir();
      setEstado((antes) => (JSON.stringify(antes) === JSON.stringify(e) ? antes : e));
    }, cadaMs);
    return () => window.clearInterval(timer);
  }, [cadaMs, activo]);
  return [estado, setEstado];
}

/**
 * «Ver en la tele» cuando hay que elegir tele o todavía no hay ninguna abierta. Desde el móvil no
 * se puede abrir el navegador de una tele: se explica cómo hacerlo y, en cuanto entra, se pone solo.
 */
export function VerEnTele({
  que,
  teles,
  compartida,
  onTele,
  onClose,
}: {
  /** Nombre de lo que se va a poner (vacío: solo se elige la tele). */
  que: string;
  /** Teles abiertas ahora, con el nombre con el que se enseñan. */
  teles: Tele[];
  /** Esta página llega por «Compartir en la wifi» desde otro aparato. */
  compartida: boolean;
  onTele: (id: string) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [estado, setEstado] = useCompartir(1500);
  // Se abrió sin ninguna tele: la primera que entre es la que se estaba esperando.
  const [esperando] = useState(teles.length === 0);
  const primera = teles.length ? teles[0].id : '';
  const onTeleRef = useRef(onTele);
  onTeleRef.current = onTele;
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  useEffect(() => {
    if (esperando && primera) onTeleRef.current(primera);
  }, [esperando, primera]);

  const compartiendo = !nativo || Boolean(estado && estado.activo);
  const direccion = nativo ? (estado ? estado.direccion : '') : direccionLocal() ? '' : location.origin;

  const espera = (
    <p className="ver-tele-espera" role="status">
      {que
        ? t('Esperando a la tele… En cuanto entre, se pondrá sola.')
        : t('Esperando a la tele… En cuanto entre, lo que elijas aquí se pondrá allí.')}
    </p>
  );
  const abrir = (
    <>
      <p className="ver-tele-abre">{t('Abre Teleteca IPTV en tu Fire TV o Android TV')}</p>
      <p className="hint-text">{t('Tiene que estar en la misma wifi que este aparato. La tele aparecerá aquí sola.')}</p>
      {espera}
    </>
  );

  return (
    <dialog ref={dialog} className="users ver-tele" onClose={onClose}>
      <h2>{t('Ver en la tele')}</h2>
      {que && <p className="ver-tele-que">{que}</p>}
      {teles.length > 0 ? (
        teles.map((x) => (
          <button key={x.id} className="ver-tele-opcion" onClick={() => onTele(x.id)}>
            {t('📺 Ver en «{tele}»', { tele: x.nombre })}
          </button>
        ))
      ) : !compartiendo ? (
        <>
          {abrir}
          <p className="hint-text ver-tele-otra">{t('Si tu tele no tiene la app, enciende «Compartir en la wifi» y ábrela en su navegador.')}</p>
          <button className="ghost compartir-boton" disabled={Boolean(estado && estado.pedido && !estado.error)} onClick={() => setEstado(compartir(true))}>
            {estado && estado.pedido && !estado.error ? t('Encendiendo…') : t('Compartir en la wifi')}
          </button>
          {estado && estado.error && (
            <p className="error" role="alert">
              {estado.error}
            </p>
          )}
        </>
      ) : nativo && !direccion ? (
        <p className="error" role="alert">
          {t('Este aparato no está conectado a ninguna red. Conéctalo a la wifi de casa y vuelve aquí.')}
        </p>
      ) : (
        <>
          {nativo && abrir}
          <p className={nativo ? 'hint-text ver-tele-otra' : 'hint-text'}>
            {nativo ? t('Si tu tele no tiene la app, abre su navegador y escribe:') : t('No hay ninguna tele abierta todavía. En la tele, abre el navegador (en un Fire TV, Silk) y escribe:')}
          </p>
          <strong className="compartir-direccion">{direccion || t('La dirección de este ordenador en tu red')}</strong>
          {nativo && estado && (
            <p className="ver-tele-pin">
              {t('Y cuando lo pida, el PIN:')} <strong>{estado.pin}</strong>
            </p>
          )}
          {compartida && <p className="hint-text">{t('El PIN está en el aparato que comparte, en «Compartir en la wifi».')}</p>}
          {!nativo && espera}
          <p className="hint-text">{t('Deja la app abierta en la tele y la próxima vez se pondrá al momento. Si ya está abierta y no sale aquí, pulsa «Modo tele» en la tele.')}</p>
        </>
      )}
      <button className="ghost close" onClick={() => dialog.current?.close()}>
        {t('Cancelar')}
      </button>
    </dialog>
  );
}
