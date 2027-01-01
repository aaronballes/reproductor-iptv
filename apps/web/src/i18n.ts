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
// El español latino va aparte (es-419, como en los códigos de idioma): «es» es el castellano y
// también el español del que no se sabe cuál es.
const LATINO = 'es-419';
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
export const IDIOMAS = [
  { id: 'es', name: 'Español castellano' },
  { id: LATINO, name: 'Español latino' },
].concat(VOICES.slice(1).map(({ id, name }) => ({ id, name })));

// Las mismas reglas están en la app de Android (Idiomas.java): si cambian aquí, también allí.
const ES_LATINO = /latino|latam|hispanoam|iberoam/i;
const ES_LATINO_CODIGO = /^(es[-_](419|mx|ar|co|cl|pe|ve|us|la|pr|uy|ec|bo|cr|cu|do|gt|hn|ni|pa|py|sv)|lat|la|esla)$/i;
// Esto solo cuenta si la pista es en español (o no dice en qué idioma está).
const ES_LATINO_NOMBRE = /latin|\blat\b|m[eé]xi[ck]/i;
const ES_CASTELLANO = /^es[-_]es$|castellano|castilian/i;
const ES_CASTELLANO_NOMBRE = /\bcast?\b|spain|espa[ñn]a|europ/i;

/** De una pista en español: 'latino', 'castellano' o '' si no lo dice. null si no es español. */
function cualEspanol(code: string, name: string): 'latino' | 'castellano' | '' | null {
  if (ES_LATINO_CODIGO.test(code) || ES_LATINO.test(name)) return 'latino';
  if (ES_CASTELLANO.test(code) || ES_CASTELLANO.test(name)) return 'castellano';
  const esp = VOICES[0].re.test(code) || ((!code || code === 'und') && (VOICES[0].re.test(name) || /^(lat|cas)\b/i.test(name)));
  if (!esp) return null;
  if (ES_LATINO_NOMBRE.test(name)) return 'latino';
  return ES_CASTELLANO_NOMBRE.test(name) ? 'castellano' : '';
}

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

/** Idioma de una pista ('es', 'es-419', 'en'…) por su código o su nombre, o su código tal cual si no se conoce. */
export function voiceOf(code = '', name = ''): string {
  const esp = cualEspanol(code, name);
  if (esp !== null) return esp === 'latino' ? LATINO : 'es';
  const v = VOICES.find((x) => x.re.test(code)) || VOICES.find((x) => x.re.test(name));
  return v ? v.id : code.toLowerCase();
}

/** Castellano y latino son los dos español. */
const familia = (id: string) => (id === LATINO ? 'es' : id);

/**
 * Pista que mejor va con un idioma, o -1 si no hay ninguna. Entre castellano y latino: primero la
 * que dice ser la elegida, luego la que solo dice «español» y, si no hay otra, la del otro.
 */
export function mejorPista(pistas: { lang?: string; title?: string }[], idioma: string): number {
  let mejor = -1;
  let puntos = 0;
  pistas.forEach(({ lang = '', title = '' }, i) => {
    let p = 0;
    if (familia(idioma) !== 'es') p = voiceOf(lang, title) === idioma ? 1 : 0;
    else {
      const esp = cualEspanol(lang, title);
      if (esp !== null) p = esp === '' ? 2 : esp === (idioma === LATINO ? 'latino' : 'castellano') ? 3 : 1;
    }
    if (p > puntos) {
      puntos = p;
      mejor = i;
    }
  });
  return mejor;
}

/** Nombre que se enseña de una pista: el que le puso el proveedor o el de su idioma. */
export function voiceLabel(track: { index: number; lang: string; title: string }, fallback = 'Voz {n}'): string {
  const esp = cualEspanol(track.lang, track.title);
  const v = esp !== null ? VOICES[0] : VOICES.find((x) => x.re.test(track.lang)) || VOICES.find((x) => x.re.test(track.title));
  const name = esp === 'latino' ? t('Español latino') : esp === 'castellano' ? t('Español castellano') : v ? t(v.name) : '';
  if (!track.title) return name || track.lang || t(fallback, { n: track.index + 1 });
  // "Castellano", "Latino"… dicen más que "Español"; "AC3 5.1" se añade al idioma.
  if (!v || v.re.test(track.title)) return track.title;
  return `${name} · ${track.title}`;
}

/** Nombre de unos subtítulos: su idioma o el nombre que les puso el proveedor. */
export const subLabel = (s: { index: number; lang: string; title: string }) => voiceLabel({ ...s }, 'Subtítulos {n}');
