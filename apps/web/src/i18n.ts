// Textos de la interfaz (siempre en español), voz (idioma del audio) y subtítulos de películas y series.

/** Texto con variables entre llaves: t('Contraseña de {name} cambiada.', { name }). */
export function t(text: string, vars?: Record<string, string | number>): string {
  let s = text;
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

/** Idioma de voz preferido en este aparato: el último elegido o, si no, español. */
export function getVoice(): string {
  try {
    return localStorage.getItem(VOICE_KEY) || 'es';
  } catch {
    return 'es';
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
  const name = v ? v.name : '';
  if (!track.title) return name || track.lang || t(fallback, { n: track.index + 1 });
  // "Castellano", "Latino"… dicen más que "Español"; "AC3 5.1" se añade al idioma.
  if (!v || v.re.test(track.title)) return track.title;
  return `${name} · ${track.title}`;
}
