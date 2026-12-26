import { useEffect, useRef } from 'react';
import { t } from './i18n';

export interface OpcionCategoria {
  value: string;
  name: string;
  /** Cuántas hay, o -1 si no se dice. */
  count: number;
  cerrada: boolean;
}

/**
 * Ventana para cambiar de categoría sin salir de la lista de películas o de series. No es un
 * desplegable del navegador porque ahí los nombres largos salen cortados.
 */
export function FiltroCategoria({
  opciones,
  actual,
  onElegir,
  onClose,
}: {
  opciones: OpcionCategoria[];
  actual: string;
  onElegir: (value: string) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const elegida = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
    // Se empieza en la que se está viendo.
    elegida.current?.focus();
  }, []);

  return (
    <dialog
      ref={dialog}
      className="users filtro-cats"
      onClose={onClose}
      onClick={(e) => e.target === dialog.current && dialog.current.close()}
    >
      <h2>{t('Elige una categoría')}</h2>
      <ul>
        {opciones.map((o) => (
          <li key={o.value}>
            <button
              ref={o.value === actual ? elegida : undefined}
              className={o.value === actual ? 'filtro-op on' : 'filtro-op'}
              aria-pressed={o.value === actual}
              onClick={() => {
                // Primero se cierra: puede que haya que pedir el PIN del control parental.
                dialog.current?.close();
                onElegir(o.value);
              }}
            >
              <span className="name">{o.cerrada ? `🔒 ${o.name}` : o.name}</span>
              {o.count >= 0 && <span className="count">{o.count}</span>}
            </button>
          </li>
        ))}
      </ul>
      <button className="ghost close" onClick={() => dialog.current?.close()}>
        {t('Cerrar')}
      </button>
    </dialog>
  );
}
