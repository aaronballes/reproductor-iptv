import { useEffect, useRef, useState } from 'react';
import qrcode from 'qrcode-generator';
import { compartir, estadoCompartir, nuevoPin, type EstadoCompartir } from './wifi';
import { t } from './i18n';

/** Código QR como dibujo (SVG), sin imágenes aparte. */
function Qr({ texto }: { texto: string }) {
  const qr = qrcode(0, 'M');
  qr.addData(texto);
  qr.make();
  const n = qr.getModuleCount();
  let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) d += `M${x + 2} ${y + 2}h1v1h-1z`;
  return (
    <svg className="compartir-qr" viewBox={`0 0 ${n + 4} ${n + 4}`} role="img" aria-label={t('Código QR con la dirección')}>
      <rect width={n + 4} height={n + 4} fill="#fff" />
      <path d={d} fill="#000" />
    </svg>
  );
}

/**
 * «Compartir en la wifi» (app de Android): ver la app desde el navegador de otro aparato de la misma
 * red, como una tele que no tiene la app, un móvil o un ordenador.
 */
export function CompartirWifi({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const boton = useRef<HTMLButtonElement>(null);
  const [estado, setEstado] = useState<EstadoCompartir>(estadoCompartir);

  useEffect(() => {
    dialog.current?.showModal();
    boton.current?.focus();
    // Encender tarda un momento y la dirección cambia si el aparato cambia de red.
    const timer = window.setInterval(() => setEstado(estadoCompartir()), 1500);
    return () => window.clearInterval(timer);
  }, []);

  const arrancando = estado.pedido && !estado.activo && !estado.error;
  const enlace = estado.direccion && `${estado.direccion}/entrar?pin=${estado.pin}`;

  return (
    <dialog ref={dialog} className="users compartir" onClose={onClose}>
      <h2>{t('Compartir en la wifi')}</h2>
      <p className="hint-text">
        {t('Abre esta app en el navegador de otro aparato conectado a la misma wifi (una tele, un móvil o un ordenador), sin instalar nada.')}
      </p>
      <button
        ref={boton}
        className={`compartir-boton${estado.activo ? ' encendido' : ''}`}
        aria-pressed={estado.activo || estado.pedido}
        onClick={() => setEstado(compartir(!(estado.activo || estado.pedido)))}
      >
        {estado.activo ? t('Dejar de compartir') : arrancando ? t('Encendiendo…') : t('Compartir en la wifi')}
      </button>
      {estado.error && (
        <p className="error" role="alert">
          {estado.error}
        </p>
      )}
      {estado.activo && !estado.direccion && (
        <p className="error" role="alert">
          {t('Este aparato no está conectado a ninguna red. Conéctalo a la wifi de casa y vuelve aquí.')}
        </p>
      )}
      {estado.activo && estado.direccion && (
        <div className="compartir-datos">
          <div className="compartir-texto">
            <span className="compartir-label">{t('En el navegador del otro aparato, escribe:')}</span>
            <strong className="compartir-direccion">{estado.direccion}</strong>
            <span className="compartir-label">{t('Y cuando lo pida, el PIN:')}</span>
            <strong className="compartir-pin">{estado.pin}</strong>
            <button className="ghost" onClick={() => setEstado(nuevoPin())}>
              {t('Cambiar el PIN')}
            </button>
          </div>
          <div className="compartir-qr-caja">
            <Qr texto={enlace} />
            <span className="compartir-label">{t('Con el móvil: apunta la cámara aquí y entra sin escribir nada.')}</span>
          </div>
        </div>
      )}
      <p className="hint-text compartir-aviso">
        {t('Cada vídeo que se ve, aquí o en otro aparato, usa una conexión de tu cuenta del proveedor. Si tu cuenta solo permite una, no se pueden ver dos cosas a la vez.')}
      </p>
      <p className="hint-text">
        {t('Sigue funcionando aunque cierres la app, mientras este aparato esté encendido y en la wifi. Si se apaga o entra en reposo, la dirección deja de ir hasta que vuelva. Al cambiar el PIN, los aparatos que ya habían entrado tendrán que escribirlo otra vez.')}
      </p>
      <button className="ghost close" onClick={() => dialog.current?.close()}>
        {t('Cerrar')}
      </button>
    </dialog>
  );
}
