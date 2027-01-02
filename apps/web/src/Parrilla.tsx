import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type Category, type Channel, type Media, type Programme } from './api';
import { BotonesPrograma, diaDe, seGuarda } from './Avisos';
import { hayAviso, useAvisos } from './avisos';
import { Clock, Logo, Marca } from './comun';
import { hhmm } from './Guide';
import { t } from './i18n';
import { bloqueada, pedirPin, useParental } from './parental';
import { dialogoAbierto, isBack, keyDir, moveFocus, mueveCursor } from './tv';

const MEDIA_HORA = 30 * 60_000;
const FILAS = 40;
/** Horas que se ven a la vez: en un móvil caben menos. */
const horasVisibles = () => (window.innerWidth < 640 ? 1.5 : 3);
const enPunto = (ms: number) => Math.floor(ms / MEDIA_HORA) * MEDIA_HORA;

interface Elegido {
  ch: Channel;
  p: Programme;
}

/**
 * Guía de todos los canales a la vez: una fila por canal y el tiempo hacia la derecha. OK en lo que
 * echan ahora pone el canal; en lo de después enseña de qué va y deja
 * poner un aviso. Si el proveedor guarda lo ya emitido, se puede ir hacia atrás y verlo.
 */
export function Parrilla({ tv, onVer, onVerMedia, onClose }: { tv: boolean; onVer: (ch: Channel) => void; onVerMedia: (m: Media) => void; onClose: () => void }) {
  useAvisos();
  const [horas] = useState(horasVisibles);
  const [now, setNow] = useState(Date.now);
  const [desde, setDesde] = useState(() => enPunto(Date.now()));
  const [cats, setCats] = useState<Category[]>([]);
  const [cat, setCat] = useState('');
  const [canales, setCanales] = useState<Channel[]>([]);
  const [total, setTotal] = useState(0);
  const [guia, setGuia] = useState<Record<string, Programme[]>>({});
  const [estado, setEstado] = useState<'cargando' | 'lista' | 'sin-guia'>('cargando');
  const [error, setError] = useState('');
  // Lo enfocado con el mando se explica arriba; con el dedo o el ratón, al tocarlo.
  const [foco, setFoco] = useState<Elegido | null>(null);
  const [detalle, setDetalle] = useState<Elegido | null>(null);
  const parental = useParental();
  const vuelta = useRef(0);
  const hasta = desde + horas * 3_600_000;
  // Hasta dónde se puede ir hacia atrás: lo que guarde el canal que más.
  const dias = canales.reduce((n, ch) => Math.max(n, ch.archivo || 0), 0);
  const tope = useCallback(() => enPunto(Date.now() - dias * 86_400_000), [dias]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  const pedirCats = () => void api.categories('live').then((r) => setCats(r.categories), () => {});
  useEffect(pedirCats, []);

  const cargar = useCallback(
    (offset: number) => {
      const n = ++vuelta.current;
      setError('');
      api
        .channels({ section: 'live', category: cat || undefined, offset, limit: FILAS })
        .then((r) => {
          if (n !== vuelta.current) return;
          setTotal(r.total);
          setCanales((antes) => (offset ? antes.concat(r.items) : r.items));
          if (!r.items.length) return setEstado('lista');
          const atras = r.items.reduce((m, ch) => Math.max(m, ch.archivo || 0), 0);
          return api.epg(r.items.map((ch) => ch.id), atras ? 500 : 50, atras ? Date.now() - atras * 86_400_000 : 0).then((g) => {
            if (n !== vuelta.current) return;
            setGuia((antes) => ({ ...antes, ...g.guide }));
            setEstado(g.available ? 'lista' : 'sin-guia');
          });
        })
        .catch((e: Error) => n === vuelta.current && setError(e.message));
    },
    [cat],
  );
  useEffect(() => {
    setEstado('cargando');
    setCanales([]);
    cargar(0);
  }, [cargar, parental]);

  const reintentar = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const a = document.activeElement;
    if (error && (!a || a === document.body)) reintentar.current?.focus();
  }, [error]);

  // Con mando, el foco empieza en lo que echan ahora en el primer canal.
  const enfocado = useRef(false);
  useEffect(() => {
    if (enfocado.current || !canales.length || estado === 'cargando') return;
    enfocado.current = true;
    const el = document.querySelector<HTMLElement>('.pa-prog.ahora') || document.querySelector<HTMLElement>('.pa-canal');
    if (el) el.focus();
  }, [canales, estado]);

  const mover = useCallback(
    (paso: number) => setDesde((d) => Math.max(tope(), d + paso * horas * 3_600_000)),
    [horas, tope],
  );
  // Al pasar de página con el mando, el foco se queda en la misma fila.
  const fila = useRef<{ id: string; fin: boolean } | null>(null);
  useEffect(() => {
    if (!fila.current) return;
    const { id, fin } = fila.current;
    fila.current = null;
    const li = Array.prototype.filter.call(document.querySelectorAll('.pa-fila'), (x: HTMLElement) => x.getAttribute('data-id') === id)[0] as HTMLElement | undefined;
    const progs = li ? li.querySelectorAll<HTMLElement>('.pa-prog') : [];
    const el = progs.length ? progs[fin ? progs.length - 1 : 0] : li && li.querySelector<HTMLElement>('.pa-canal');
    if (el) el.focus();
  }, [desde]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const dialog = dialogoAbierto();
      if (!dialog && isBack(e)) {
        e.preventDefault();
        onClose();
        return;
      }
      const dir = keyDir(e);
      if (!dir || mueveCursor(e, dir)) return;
      e.preventDefault();
      const activo = document.activeElement as HTMLElement | null;
      const li = !dialog && activo && activo.closest ? activo.closest('.pa-fila') : null;
      const enCanal = Boolean(activo && activo.classList.contains('pa-canal'));
      // En la primera columna, ◀ vuelve a las horas de antes; en la última, ▶ enseña las siguientes.
      if (li && dir === 'left' && enCanal) {
        if (desde > tope()) {
          fila.current = { id: li.getAttribute('data-id') || '', fin: true };
          mover(-1);
        }
        return;
      }
      if (!moveFocus(dir, dialog || document) && li && dir === 'right') {
        fila.current = { id: li.getAttribute('data-id') || '', fin: false };
        mover(1);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose, desde, mover, tope]);

  const marcas: number[] = [];
  for (let h = desde; h < hasta; h += MEDIA_HORA) marcas.push(h);
  const pct = (ms: number) => ((Math.min(hasta, Math.max(desde, ms)) - desde) / (hasta - desde)) * 100;

  return (
    <div className="home parrilla">
      <header>
        <button className="ghost home-btn" title={t('Volver al inicio')} onClick={onClose}>
          {t('← Inicio')}
        </button>
        <span className="brand">
          <Marca />
          <strong>{t('Guía de programación')}</strong>
        </span>
        <span className="now" />
        <Clock />
      </header>
      <div className="pa-barra">
        <select
          aria-label={t('Categoría')}
          value={cat}
          onChange={(e) => {
            const c = e.target.value;
            if (!bloqueada('live', c)) setCat(c);
            else void pedirPin().then((ok) => ok && setCat(c));
          }}
        >
          <option value="">{t('Todos los canales')}</option>
          {cats.map((c) => (
            <option key={c.name} value={c.name}>
              {bloqueada('live', c.name) ? `🔒 ${c.name}` : c.name}
            </option>
          ))}
        </select>
        <span className="pa-dia">{diaDe(desde)}</span>
        <button className="ghost pa-antes" disabled={desde <= tope()} onClick={() => mover(-1)}>
          {t('◀ Antes')}
        </button>
        <button className="ghost pa-despues" onClick={() => mover(1)}>
          {t('Después ▶')}
        </button>
      </div>
      {tv && (
        <p className="pa-info" aria-live="polite">
          {foco ? (
            <>
              <strong>{foco.p.title}</strong> {hhmm(foco.p.start)}–{hhmm(foco.p.stop)} · {foco.ch.name}
              {foco.p.desc && <span>{foco.p.desc}</span>}
            </>
          ) : (
            t('◀▶ horas · ▲▼ canales · OK ver · Atrás volver al inicio')
          )}
        </p>
      )}
      {error && (
        <div className="error-lista" role="alert">
          <p className="error">{error}</p>
          <button ref={reintentar} className="reintentar" 
            onClick={() => {
              if (!cats.length) pedirCats();
              cargar(canales.length);
            }}
          >
            {t('Reintentar')}
          </button>
        </div>
      )}
      {estado === 'sin-guia' && <p className="empty">{t('Tu proveedor no da guía de programación. Puedes elegir un canal igualmente.')}</p>}
      {estado === 'cargando' && !error && <p className="empty">{t('Cargando la programación…')}</p>}
      {canales.length > 0 && (
        <div className="pa-tabla">
          <div className="pa-horas" aria-hidden="true">
            {marcas.map((h) => (
              <span key={h} style={{ left: `${pct(h)}%` }}>
                {hhmm(h)}
              </span>
            ))}
          </div>
          <ul>
            {canales.map((ch) => {
              const progs = (guia[ch.id] || []).filter((p) => p.stop > desde && p.start < hasta && (p.stop > now || seGuarda(ch.archivo, p)));
              return (
                <li key={ch.id} className="pa-fila" data-id={ch.id}>
                  <button className="pa-canal" title={t('Ver {name}', { name: ch.name })} onFocus={() => setFoco(null)} onClick={() => onVer(ch)}>
                    <Logo name={ch.name} logo={ch.logo} />
                    <span className="name">{ch.name}</span>
                  </button>
                  <div className="pa-pista">
                    {progs.map((p) => {
                      const ahora = p.start <= now && p.stop > now;
                      return (
                        <button
                          key={p.start}
                          className={`pa-prog${ahora ? ' ahora' : ''}${p.stop <= now ? ' emitido' : ''}`}
                          style={{ left: `${pct(p.start)}%`, width: `${pct(p.stop) - pct(p.start)}%` }}
                          onFocus={() => setFoco({ ch, p })}
                          onClick={() => (ahora ? onVer(ch) : setDetalle({ ch, p }))}
                        >
                          {p.start > now && hayAviso(ch.id, p.start) ? '🔔 ' : ''}
                          {p.title}
                        </button>
                      );
                    })}
                    {estado === 'lista' && !progs.length && <span className="pa-nada">{t('Sin información')}</span>}
                    {now > desde && now < hasta && <span className="pa-linea" style={{ left: `${pct(now)}%` }} />}
                  </div>
                </li>
              );
            })}
          </ul>
          {canales.length < total && (
            <button className="more" onClick={() => cargar(canales.length)}>
              {t('Ver más canales ({n})', { n: total - canales.length })}
            </button>
          )}
        </div>
      )}
      {detalle && <Detalle {...detalle} onVer={onVer} onVerMedia={onVerMedia} onClose={() => setDetalle(null)} />}
    </div>
  );
}

function Detalle({ ch, p, onVer, onVerMedia, onClose }: Elegido & { onVer: (ch: Channel) => void; onVerMedia: (m: Media) => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  // El foco vuelve a donde estaba al cerrar.
  const antes = useRef(document.activeElement as HTMLElement | null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="users pa-detalle"
      onClose={() => {
        onClose();
        if (antes.current) antes.current.focus();
      }}
    >
      <h2>{p.title}</h2>
      <p className="hint-text">
        {diaDe(p.start)} · {hhmm(p.start)}–{hhmm(p.stop)} · {ch.name}
      </p>
      {p.desc && <p>{p.desc}</p>}
      <BotonesPrograma ch={ch} p={p} dias={ch.archivo} onVerMedia={onVerMedia} />
      <button className="ghost pa-ver" onClick={() => onVer(ch)}>
        {t('Ver el canal ahora')}
      </button>
      <button className="ghost close" onClick={() => dialog.current?.close()}>
        {t('Cerrar')}
      </button>
    </dialog>
  );
}
