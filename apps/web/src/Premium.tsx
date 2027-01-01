import { useEffect, useRef, useState } from 'react';
import { t } from './i18n';
import { activoPremium, alPedirPremium, comprarPremium, diasPrueba, puedeRestaurar, restaurarPremium, usePremium, type Motivo } from './premium';

const MOTIVOS: Record<Exclude<Motivo, ''>, string> = {
  perfiles: 'Tener varios perfiles es una función Premium.',
  tele: 'Ver en la tele es una función Premium.',
  guia: 'La guía de programación completa es una función Premium.',
  mini: 'El mini reproductor es una función Premium.',
  despues: 'Guardar para ver más tarde es una función Premium.',
  listas: 'Guardar varias listas es una función Premium.',
  parental: 'El control parental es una función Premium.',
  avisos: 'Los avisos de programas son una función Premium.',
  emitidos: 'Ver programas ya emitidos es una función Premium.',
  copia: 'La copia de seguridad es una función Premium.',
};

const EN_LA_TELE = 'Ver en la tele: Chromecast, mandar el vídeo desde el móvil y compartir en la wifi';
const MINI = 'Mini reproductor, ver más tarde y copia de seguridad';
const VENTAJAS = [
  'Varias listas guardadas, para cambiar de una a otra',
  'Varios perfiles, cada uno con sus favoritos y lo que ha visto',
  EN_LA_TELE,
  'Guía de programación completa, con todos los canales a la vez',
  'Avisos de tus programas y ver los ya emitidos, si tu proveedor los guarda',
  'Control parental con PIN',
  MINI,
];

/** Ventana de Premium (solo en las versiones de Google Play y Amazon): qué da, cuánto cuesta y comprarlo. */
export function PremiumDialogo() {
  const [motivo, setMotivo] = useState<Motivo | null>(null);
  useEffect(() => alPedirPremium(setMotivo), []);
  return motivo === null ? null : <Ventana motivo={motivo} onClose={() => setMotivo(null)} />;
}

function Ventana({ motivo, onClose }: { motivo: Motivo; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const primero = useRef<HTMLButtonElement>(null);
  const cerrar = useRef<HTMLButtonElement>(null);
  const premium = usePremium();
  const comprado = Boolean(premium && premium.comprado);
  // Solo lo que ha pasado desde que se abrió la ventana: un error de ayer ya no viene a cuento.
  const [tocado, setTocado] = useState(false);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  useEffect(() => {
    // Al comprar desaparece el botón: el foco no se puede perder en la tele.
    (comprado ? cerrar : primero).current?.focus();
  }, [comprado]);

  const mensajes = useRef<HTMLDivElement>(null);
  const mensaje = premium ? `${premium.pendiente}${premium.aviso}${premium.error}` : '';
  useEffect(() => {
    // En el móvil puede quedar fuera de la vista.
    if (tocado && mensajes.current) mensajes.current.scrollIntoView({ block: 'nearest' });
  }, [mensaje, tocado]);

  if (!premium) return null;
  const enPrueba = !comprado && activoPremium(premium);
  const dias = diasPrueba(premium);
  const amazon = premium.tienda === 'amazon';
  const ocupado = premium.ocupado;
  const pedir = (que: () => void) => () => {
    if (ocupado) return;
    setTocado(true);
    que();
  };
  return (
    <dialog ref={dialog} className="users premium" onClose={onClose}>
      <h2>{t('Premium')}</h2>
      {motivo && !comprado && !enPrueba && <p className="premium-motivo">{t(MOTIVOS[motivo])}</p>}
      {comprado ? (
        <p className="notice">
          {amazon
            ? t('Ya tienes Premium. ¡Gracias! Vale en todos los aparatos con tu cuenta de Amazon.')
            : t('Ya tienes Premium. ¡Gracias! Vale en todos los aparatos con tu cuenta de Google.')}
        </p>
      ) : enPrueba ? (
        <p className="hint-text premium-prueba">
          {dias === 1
            ? t('Lo estás probando gratis: queda 1 día. Al acabar no se cobra nada.')
            : t('Lo estás probando gratis: quedan {n} días. Al acabar no se cobra nada.', { n: dias })}
        </p>
      ) : (
        <p className="hint-text premium-prueba">
          {t('Los 7 días de prueba han terminado. Puedes seguir viendo tus canales, películas y series gratis.')}{' '}
          {t('Lo que tenías guardado no se ha borrado.')}
        </p>
      )}
      <ul className="premium-ventajas">
        {VENTAJAS.map((v) => (
          <li key={v}>
            {/* En los Fire TV no hay Chromecast ni mini reproductor: no se puede vender. */}
            {amazon && v === EN_LA_TELE
              ? t('Ver en la tele: mandar el vídeo desde el móvil y compartir en la wifi')
              : t(amazon && v === MINI ? 'Ver más tarde y copia de seguridad' : v)}
          </li>
        ))}
      </ul>
      {/* Encima del botón: es lo que hay que leer antes de volver a pulsar. */}
      <div ref={mensajes} className="premium-mensajes">
        {premium.pendiente && !comprado && (
          <p className="notice">
            {amazon
              ? t('Falta que un adulto apruebe la compra en Amazon. Premium se activará solo en cuanto lo haga.')
              : t('Google está confirmando tu pago. Premium se activará solo en cuanto termine.')}
          </p>
        )}
        {tocado && premium.aviso && !comprado && (
          <p className="premium-aviso" role="status">
            {premium.aviso}
          </p>
        )}
        {tocado && premium.error && !comprado && (
          <p className="error" role="alert">
            {premium.error}
          </p>
        )}
      </div>
      {!comprado && (
        <>
          {/* aria-disabled y no disabled: apagado de verdad perdería el foco del mando. */}
          <button ref={primero} className="premium-comprar" aria-disabled={Boolean(ocupado)} onClick={pedir(comprarPremium)}>
            {ocupado === 'comprar'
              ? t('Abriendo el pago…')
              : premium.precio
                ? t('Comprar por {precio}', { precio: premium.precio })
                : t(amazon ? 'Comprar en Amazon' : 'Comprar en Google Play')}
          </button>
          <p className="hint-text premium-nota">
            {t('Un solo pago, sin suscripción. Premium es para el reproductor: no incluye canales ni listas.')}{' '}
            {amazon
              ? t('La compra queda en tu cuenta de Amazon y vuelve sola en tus otros aparatos con esa cuenta. No pasa a la versión de otra tienda.')
              : t('La compra queda en tu cuenta de Google y vuelve sola en tus otros aparatos con esa cuenta. No pasa a la versión de otra tienda.')}{' '}
            {!premium.precio && t('Verás el precio antes de pagar.')}
          </p>
        </>
      )}
      <div className="premium-pie">
        {!comprado && puedeRestaurar() && (
          <button className="ghost premium-restaurar" aria-disabled={Boolean(ocupado)} onClick={pedir(restaurarPremium)}>
            {ocupado === 'restaurar' ? t('Mirando tu cuenta…') : t('Ya lo he comprado')}
          </button>
        )}
        <button ref={cerrar} className="ghost close" onClick={() => dialog.current?.close()}>
          {t('Cerrar')}
        </button>
      </div>
    </dialog>
  );
}
