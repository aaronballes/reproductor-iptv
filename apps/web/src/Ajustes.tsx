import { type ReactNode, useEffect, useRef, useState } from 'react';
import { ajustes, guardarAjustes, type Ajustes as Datos } from './ajustes';
import { elegirIdioma, getSubLang, getVoice, IDIOMAS, idiomaElegido, setSubLang, setVoice, t } from './i18n';
import { descargar, hacerCopia, leerCopia, nombreCopia, restaurar } from './copia';
import { conPremium } from './premium';
import { AjustesParental } from './Parental';
import { actualizar, alBuscar, buscarActualizacion, copiaNativa, nativo, tienda, versionApp } from './nativo';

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
        {t('Idioma de la app')}
        <select name="idioma" value={idiomaElegido()} onChange={(e) => elegirIdioma(e.target.value as '' | 'es' | 'en')}>
          <option value="">{t('El de este aparato')}</option>
          {/* Cada idioma se llama a sí mismo, para encontrarlo aunque no se entienda el resto. */}
          <option value="es">Español</option>
          <option value="en">English</option>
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
      {!nativo && document.documentElement.classList.contains('tv') && <PruebaMando />}
      {nativo && versionApp() && <VersionApp />}
      <AjustesParental />
      {children}
      {tienda && <Privacidad />}
      <button className="ghost close" onClick={() => dialog.current?.close()}>
        {t('Cerrar')}
      </button>
    </dialog>
  );
}

/** App de Android: qué versión hay instalada y, si no la actualiza una tienda, buscar otra más nueva. */
function VersionApp() {
  const [hay, setHay] = useState('');
  const [texto, setTexto] = useState('');
  useEffect(
    () =>
      alBuscar((a, b) => {
        setHay(a && a.estado === 'disponible' ? a.version : '');
        setTexto(
          b === 'buscando' ? t('Buscando…')
          : b === 'al-dia' ? t('Ya tienes la última versión.')
          : b === 'sin-respuesta' ? t('No se ha podido mirar si hay una versión nueva. Revisa la conexión e inténtalo otra vez.')
          : !a ? ''
          : a.estado === 'disponible' ? t('Hay una versión nueva de la app ({v}).', { v: a.version })
          : a.estado === 'descargando' ? t('Descargando la versión nueva… Cuando termine, el aparato te pedirá confirmar la instalación.')
          : a.mensaje,
        );
      }),
    [],
  );
  return (
    <section className="copia version-app">
      <h3>{t('Versión de la app: {v}', { v: versionApp() })}</h3>
      {!tienda && (
        <div className="copia-botones">
          <button className="buscar-version" onClick={hay ? actualizar : buscarActualizacion}>
            {hay ? t('Actualizar ahora') : t('Buscar versión nueva')}
          </button>
        </div>
      )}
      {texto && <p className="notice" role="status">{texto}</p>}
    </section>
  );
}

/** Las tiendas piden que la política de privacidad se pueda leer dentro de la app. */
function Privacidad() {
  return (
    <section className="privacidad">
      <h3>{t('Privacidad')}</h3>
      <p className="hint-text">
        {t('El enlace con tu proveedor, los perfiles, los favoritos y lo que has visto se guardan solo en este aparato. La app no tiene anuncios ni estadísticas propias y no envía esos datos a su autor: se conecta directamente con el proveedor que tú pongas.')}
      </p>
      <p className="hint-text">
        {t('Política completa: {url}', { url: 'github.com/aaronballes/reproductor-iptv/blob/main/docs/privacidad.md' })}
      </p>
    </section>
  );
}

/**
 * Prueba del mando (modo tele en el navegador): dice si llegan las flechas o si el mando mueve
 * una flecha por la pantalla, que es lo que hace el navegador de las teles Hisense.
 */
function PruebaMando() {
  const [texto, setTexto] = useState(t('Prueba del mando: pulsa una flecha o mueve el puntero.'));
  useEffect(() => {
    let x = -1;
    let y = -1;
    const tecla = (e: KeyboardEvent) =>
      setTexto(t('Prueba del mando: llega la tecla «{k}» ({n}). Esta tele manda las flechas a la app.', { k: e.key || '?', n: e.keyCode }));
    const mover = (e: MouseEvent) => {
      const primera = x < 0;
      const quieta = Math.abs(e.clientX - x) < 2 && Math.abs(e.clientY - y) < 2;
      x = e.clientX;
      y = e.clientY;
      if (!primera && !quieta)
        setTexto(t('Prueba del mando: el mando mueve un puntero. Señala con él y pulsa OK; acércalo al borde de una lista para moverla.'));
    };
    document.addEventListener('keydown', tecla, true);
    document.addEventListener('mousemove', mover);
    return () => {
      document.removeEventListener('keydown', tecla, true);
      document.removeEventListener('mousemove', mover);
    };
  }, []);
  return (
    <p className="hint-text prueba-mando" aria-live="polite">
      {texto}
    </p>
  );
}

/** Copia de seguridad: guardar en un archivo lo de este aparato y recuperarlo en otro. */
export function CopiaSeguridad() {
  const [msg, setMsg] = useState<{ texto: string; error?: boolean } | null>(null);
  // En la app: no hay copia en Descargas y se deja elegir el archivo a mano.
  const [elegir, setElegir] = useState(false);
  const archivo = useRef<HTMLInputElement>(null);

  const guardar = () => {
    if (!conPremium('copia')) return;
    const { texto, conEnlace } = hacerCopia();
    const nombre = nombreCopia();
    const aviso = conEnlace
      ? ` ${t('Lleva tu usuario y contraseña del proveedor: guárdala solo en tus aparatos y no la compartas ni la subas a internet.')}`
      : '';
    if (nativo) {
      const c = copiaNativa();
      if (!c) {
        setMsg({ texto: t('Esta versión de la app no puede guardar copias. Actualízala desde el inicio y vuelve a intentarlo.'), error: true });
        return;
      }
      const r = c.guardar(nombre, texto);
      if (r.error || !r.donde) setMsg({ texto: r.error || t('No se ha podido guardar la copia.'), error: true });
      else setMsg({ texto: t('Copia guardada en {donde}.', { donde: r.donde }) + aviso });
      return;
    }
    descargar(nombre, texto);
    setMsg({ texto: t('Copia descargada ({nombre}). En el otro aparato, ábrela con «Recuperar copia».', { nombre }) + aviso });
  };

  const aplicar = (texto: string) => {
    try {
      const enlace = restaurar(leerCopia(texto));
      setMsg({
        texto: enlace
          ? t('Copia recuperada, también el enlace con el proveedor. La app se vuelve a abrir…')
          : t('Copia recuperada. La app se vuelve a abrir…'),
      });
      window.setTimeout(() => location.reload(), 1500);
    } catch (err) {
      setMsg({ texto: (err as Error).message, error: true });
    }
  };

  const recuperar = () => {
    const c = nativo ? copiaNativa() : null;
    if (c && !elegir) {
      // La app busca la última copia en la carpeta Descargas de este aparato.
      const r = c.leer();
      if (r.texto) return aplicar(r.texto);
      if (r.error && r.error !== 'no-encontrada') return setMsg({ texto: r.error, error: true });
      setMsg({
        texto: t('No hay ninguna copia en la carpeta Descargas de este aparato. Copia ahí el archivo o elígelo a mano.'),
        error: true,
      });
      setElegir(true);
      return;
    }
    archivo.current?.click();
  };

  return (
    <section className="copia">
      <h3>{t('Copia de seguridad')}</h3>
      <p className="hint-text">
        {nativo
          ? t('Guarda en un archivo el enlace con tu proveedor, los perfiles, los favoritos, lo que has visto y estos ajustes, para pasarlos a otro aparato.')
          : t('Guarda en un archivo los perfiles, los favoritos, lo que has visto y estos ajustes, para pasarlos a otro aparato. El enlace con el proveedor no hace falta: lo guarda el servidor de la app.')}
      </p>
      {nativo && (
        <p className="hint-text copia-aviso">
          {t('El archivo lleva tu usuario y contraseña del proveedor: no lo compartas ni lo subas a internet.')}
        </p>
      )}
      <div className="copia-botones">
        <button className="copia-guardar" onClick={guardar}>
          {t('Guardar copia')}
        </button>
        <button className="copia-recuperar" onClick={recuperar}>
          {elegir ? t('Elegir archivo…') : t('Recuperar copia')}
        </button>
      </div>
      <p className="hint-text copia-nota">
        {t('Al recuperar una copia, lo de este aparato se cambia por lo de la copia.')}
      </p>
      <input
        ref={archivo}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={(e) => {
          const f = e.target.files && e.target.files[0];
          e.target.value = '';
          if (!f) return;
          const r = new FileReader();
          r.onload = () => aplicar(String(r.result || ''));
          r.onerror = () => setMsg({ texto: t('No se ha podido leer el archivo. Vuelve a intentarlo.'), error: true });
          r.readAsText(f);
        }}
      />
      {msg && <p className={msg.error ? 'error' : 'notice'}>{msg.texto}</p>}
    </section>
  );
}
