import { type ReactNode, useEffect, useRef, useState } from 'react';
import { ajustes, guardarAjustes, type Ajustes as Datos } from './ajustes';
import { getSubLang, getVoice, IDIOMAS, setSubLang, setVoice, t } from './i18n';

/**
 * Ajustes de la app en este aparato: tamaño de letra, voz y subtítulos preferidos y qué hacer al
 * abrirla. Debajo puede ir algo más (la copia de seguridad).
 */
export function AjustesApp({ onClose, children }: { onClose: () => void; children?: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [datos, setDatos] = useState<Datos>(ajustes);
  const [voz, setVoz] = useState(getVoice);
  const [subs, setSubs] = useState(getSubLang);
  const primero = useRef<HTMLSelectElement>(null);

  useEffect(() => {
    dialog.current?.showModal();
    primero.current?.focus();
  }, []);

  const cambiar = (nuevos: Partial<Datos>) => {
    const a = { ...datos, ...nuevos };
    setDatos(a);
    guardarAjustes(a);
  };
  // Si la voz guardada no es de la lista (un código raro de una película), se enseña tal cual.
  const conVoz = IDIOMAS.some((x) => x.id === voz) ? IDIOMAS : IDIOMAS.concat([{ id: voz, name: voz }]);
  const conSubs = !subs || IDIOMAS.some((x) => x.id === subs) ? IDIOMAS : IDIOMAS.concat([{ id: subs, name: subs }]);

  return (
    <dialog ref={dialog} className="users ajustes" onClose={onClose}>
      <h2>{t('Ajustes')}</h2>
      <label>
        {t('Tamaño de letra')}
        <select ref={primero} name="letra" value={datos.letra} onChange={(e) => cambiar({ letra: Number(e.target.value) })}>
          <option value={0}>{t('Normal')}</option>
          <option value={1}>{t('Grande')}</option>
          <option value={2}>{t('Muy grande')}</option>
        </select>
      </label>
      <label>
        {t('Voz de películas y series')}
        <select
          name="voz"
          value={voz}
          onChange={(e) => {
            setVoz(e.target.value);
            setVoice(e.target.value);
          }}
        >
          {conVoz.map((x) => (
            <option key={x.id} value={x.id}>
              {t(x.name)}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t('Subtítulos')}
        <select
          name="subtitulos"
          value={subs}
          onChange={(e) => {
            setSubs(e.target.value);
            setSubLang(e.target.value);
          }}
        >
          <option value="">{t('Sin subtítulos')}</option>
          {conSubs.map((x) => (
            <option key={x.id} value={x.id}>
              {t(x.name)}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t('Al abrir la app')}
        <select
          name="arranque"
          value={datos.arranque}
          onChange={(e) => cambiar({ arranque: e.target.value === 'ultimo' ? 'ultimo' : 'inicio' })}
        >
          <option value="inicio">{t('Enseñar el inicio')}</option>
          <option value="ultimo">{t('Poner el último canal que se vio')}</option>
        </select>
      </label>
      <p className="hint-text ajustes-nota">
        {t('Se guardan en este aparato y valen para todos los perfiles. La voz y los subtítulos se usan cuando la película o el capítulo los trae.')}
      </p>
      {children}
      <button className="ghost close" onClick={() => dialog.current?.close()}>
        {t('Cerrar')}
      </button>
    </dialog>
  );
}
