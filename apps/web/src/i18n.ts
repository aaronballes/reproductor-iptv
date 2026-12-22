// Idioma de la interfaz (español o inglés), voz (idioma del audio) y subtítulos de películas y series.

import { EN, EN_ERRORES } from './en';

const APP_KEY = 'iptv.idioma';

/** Idioma elegido en Ajustes, o '' si es el del aparato. */
export function idiomaElegido(): '' | 'es' | 'en' {
  try {
    const v = localStorage.getItem(APP_KEY);
    return v === 'es' || v === 'en' ? v : '';
  } catch {
    return '';
  }
}

/** Con el del aparato: español si está en español (o en catalán, gallego o euskera); si no, inglés. */
function idiomaDelAparato(): 'es' | 'en' {
  const l = typeof navigator === 'undefined' ? '' : navigator.language || '';
  return !l || /^(es|ca|gl|eu)\b/i.test(l) ? 'es' : 'en';
}

const idioma: 'es' | 'en' = idiomaElegido() || idiomaDelAparato();
const ingles = idioma === 'en';
if (typeof document !== 'undefined') document.documentElement.lang = idioma;

/** Idioma en el que está la app ahora mismo. */
export const idiomaApp = () => idioma;

/** Cambia el idioma de la app: se vuelve a abrir para que salga todo en él. */
export function elegirIdioma(id: '' | 'es' | 'en') {
  try {
    if (id) localStorage.setItem(APP_KEY, id);
    else localStorage.removeItem(APP_KEY);
  } catch {
    return;
  }
  location.reload();
}

/** Para fechas y números. */
export const region = ingles ? 'en-GB' : 'es-ES';
/** Un número con un decimal, como se escribe en el idioma de la app. */
export const decimal = (n: number) => (ingles ? String(n) : String(n).replace('.', ','));

/** Traduce un mensaje de error: el servidor los da siempre en español. */
export function tError(m: string): string {
  if (!ingles || !m) return m;
  const uno = (s: string) => {
    if (EN[s] || EN_ERRORES[s]) return EN[s] || EN_ERRORES[s];
    const n = (s.match(/\d+/) || [''])[0];
    const con = n && EN_ERRORES[s.replace(n, '{n}')];
    return con ? con.replace('{n}', n) : '';
  };
  // «No se han guardado los cambios: Falta el usuario del proveedor».
  const corte = m.indexOf(': ');
  return uno(m) || (corte > 0 && uno(m.slice(0, corte)) ? `${uno(m.slice(0, corte))}: ${uno(m.slice(corte + 2)) || m.slice(corte + 2)}` : m);
}

/** Texto con variables entre llaves: t('Contraseña de {name} cambiada.', { name }). */
export function t(text: string, vars?: Record<string, string | number>): string {
  let s = (ingles && EN[text]) || text;
  if (vars) for (const k in vars) s = s.split(`{${k}}`).join(String(vars[k]));
  return s;
}

// ---- Voz (idioma del audio) de películas, series y canales ----

// Cómo marcan los proveedores cada idioma en las pistas de audio (código o nombre).
const VOICES: { id: string; name: string; re: RegExp }[] = [
  { id: 'es', name: 'Español', re: /^(es|spa|esp)\b|spanish|español|espanol|castellano|latino/i },
  { id: 'en', name: 'Inglés', re: /^(en|eng)\b|english|inglés|ingles/i },
  { id: 'fr', name: 'Francés', re: /^(fr|fra|fre)\b|french|français|frances|francés/i },
  { id: 'it', name: 'Italiano', re: /^(it|ita)\b|italian/i },
  { id: 'de', name: 'Alemán', re: /^(de|deu|ger)\b|german|deutsch|alemán|aleman/i },
  { id: 'pt', name: 'Portugués', re: /^(pt|por)\b|portugu/i },
  { id: 'ca', name: 'Catalán', re: /^(ca|cat)\b|catal/i },
  { id: 'ja', name: 'Japonés', re: /^(ja|jpn)\b|japan|japon/i },
];

/** Idiomas que se pueden elegir como voz o subtítulos preferidos (en Ajustes). */
export const IDIOMAS = VOICES.map(({ id, name }) => ({ id, name }));

const VOICE_KEY = 'iptv.voz';

/** Idioma de voz preferido en este aparato: el último elegido o, si no, el de la app. */
export function getVoice(): string {
  try {
    return localStorage.getItem(VOICE_KEY) || idioma;
  } catch {
    return idioma;
  }
}

export function setVoice(id: string) {
  try {
    localStorage.setItem(VOICE_KEY, id);
  } catch {
    // No pasa nada: solo se pierde la preferencia.
  }
}

// Subtítulos: '' es sin subtítulos (lo de por defecto) o el idioma de los últimos elegidos.
const SUB_KEY = 'iptv.subtitulos';

export function getSubLang(): string {
  try {
    return localStorage.getItem(SUB_KEY) || '';
  } catch {
    return '';
  }
}

export function setSubLang(id: string) {
  try {
    localStorage.setItem(SUB_KEY, id);
  } catch {
    // No pasa nada: solo se pierde la preferencia.
  }
}

/** Idioma de una pista ('es', 'en'…) por su código o su nombre, o su código tal cual si no se conoce. */
export function voiceOf(code?: string, name?: string): string {
  const v = VOICES.find((x) => x.re.test(code || '') || x.re.test(name || ''));
  return v ? v.id : (code || '').toLowerCase();
}

/** Si una pista está en el idioma de voz preferido. */
export const trackMatches = (code?: string, name?: string) => {
  const want = getVoice();
  return Boolean(want) && voiceOf(code, name) === want;
};

/** Nombre que se enseña de una pista: el que le puso el proveedor o el de su idioma. */
export function voiceLabel(track: { index: number; lang: string; title: string }, fallback = 'Voz {n}'): string {
  const v = VOICES.find((x) => x.re.test(track.lang) || x.re.test(track.title));
  const name = v ? t(v.name) : '';
  if (!track.title) return name || track.lang || t(fallback, { n: track.index + 1 });
  // "Castellano", "Latino"… dicen más que "Español"; "AC3 5.1" se añade al idioma.
  if (!v || v.re.test(track.title)) return track.title;
  return `${name} · ${track.title}`;
}
