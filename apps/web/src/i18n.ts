// Idioma de la interfaz. Los textos se escriben en español en el código y ese mismo texto
// es la clave para buscar la traducción. Si falta una traducción se ve en español.

export type Lang = 'es' | 'en';

export const LANGS: { id: Lang; name: string }[] = [
  { id: 'es', name: 'Español' },
  { id: 'en', name: 'English' },
];

const KEY = 'iptv.lang';

function load(): Lang {
  try {
    const saved = localStorage.getItem(KEY);
    if (LANGS.some((l) => l.id === saved)) return saved as Lang;
  } catch {
    // Sin almacenamiento disponible se usa el español.
  }
  return 'es';
}

let lang: Lang = load();
document.documentElement.lang = lang;

export const getLang = () => lang;

/** Cambia el idioma y lo recuerda en este aparato. */
export function setLang(next: Lang) {
  lang = next;
  document.documentElement.lang = next;
  try {
    localStorage.setItem(KEY, next);
  } catch {
    // No pasa nada: solo se pierde la preferencia.
  }
}

// Las variables van entre llaves: t('Contraseña de {name} cambiada.', { name }).
const EN: Record<string, string> = {
  // Entrada
  'Usuario': 'Username',
  'Contraseña': 'Password',
  'Entrar': 'Sign in',
  'Idioma': 'Language',
  'Voz': 'Audio',
  'Voz {n}': 'Audio {n}',
  'Voz: {name}': 'Audio: {name}',
  'Cambiando la voz…': 'Changing the audio…',
  'Pausa': 'Pause',
  'Seguir': 'Play',
  'Posición': 'Position',
  '◀▶ retroceder o adelantar 10 s · OK pausa · ▼ cambiar voz · ▲ volver a la lista':
    '◀▶ rewind or skip 10 s · OK pause · ▼ change audio · ▲ back to the list',
  'No se ha podido cambiar la voz de este vídeo': "The audio of this video couldn't be changed",
  'Película no encontrada': 'Movie not found',
  'Voz no válida': 'Invalid audio track',
  'Reproductor IPTV': 'IPTV Player',
  'Visto': 'Watched',
  'Sigues donde lo dejaste ({time})': 'Picking up where you left off ({time})',
  'Empezar desde el principio': 'Start from the beginning',
  'Siguiente capítulo en {n} s': 'Next episode in {n} s',
  'Ver ahora': 'Watch now',
  'Cancelar': 'Cancel',
  'OK ver ahora · Atrás cancelar': 'OK watch now · Back cancel',

  // Cabecera
  'Instalar en este aparato como una aplicación más': 'Install on this device as an app',
  'Instalar app': 'Install app',
  'Programación del canal actual': "Current channel's schedule",
  'Guía': 'Guide',
  'Volver a descargar la lista del proveedor': "Download the provider's list again",
  'Actualizar lista': 'Refresh list',
  'Salir del modo tele': 'Exit TV mode',
  'Modo tele': 'TV mode',
  'Usuarios': 'Users',
  'Proveedor': 'Provider',
  'Sesión de {name}': 'Signed in as {name}',
  'Salir': 'Sign out',

  // Secciones y lista
  'Canales': 'Channels',
  'Películas': 'Movies',
  'Series': 'Series',
  'Buscar canal…': 'Search channels…',
  'Buscar película…': 'Search movies…',
  'Buscar serie…': 'Search series…',
  'canales': 'channels',
  'películas': 'movies',
  'series': 'series',
  'Todos': 'All',
  'Todas': 'All',
  '★ Favoritos': '★ Favourites',
  '← Series': '← Series',
  '← Categorías': '← Categories',
  'Resultados': 'Results',
  'Temporada {n}': 'Season {n}',
  'T{s} E{e}': 'S{s} E{e}',
  'Quitar de favoritos': 'Remove from favourites',
  'Añadir a favoritos': 'Add to favourites',
  'El proveedor no tiene capítulos de esta serie.': "The provider has no episodes for this series.",
  'Tu lista no incluye {what}.': "Your list doesn't include {what}.",
  'Aún no tienes favoritos aquí. Márcalos con la estrella.': "You don't have favourites here yet. Mark them with the star.",
  'No hay {what} que coincidan.': 'No {what} match your search.',
  'Ver más ({n})': 'Show more ({n})',
  '▲▼ moverse · OK ver capítulo · Atrás volver a las series': '▲▼ move · OK watch episode · Back to series',
  '▲▼ moverse · OK abrir categoría': '▲▼ move · OK open category',
  '▲▼ moverse · OK ver · ▶ favorito · Atrás categorías': '▲▼ move · OK watch · ▶ favourite · Back to categories',
  '▲▼ moverse · OK ver · ▶ favorito · ◀ pantalla completa': '▲▼ move · OK watch · ▶ favourite · ◀ full screen',

  // Rótulo al ver
  'Ahora': 'Now',
  'Después': 'Next',
  '▲▼ cambiar de canal · OK lista de canales': '▲▼ change channel · OK channel list',
  'En pausa · ': 'Paused · ',
  '◀▶ retroceder o adelantar 10 s · OK pausa · ▲▼ volver a la lista':
    '◀▶ rewind or skip 10 s · OK pause · ▲▼ back to the list',

  // Reproductor
  'Elige un canal para empezar': 'Pick a channel to start',
  'Pulsa OK para reproducir': 'Press OK to play',
  'Pulsa para reproducir': 'Tap to play',
  'Se ha cortado la señal. Volviendo a conectar…': 'The signal dropped. Reconnecting…',
  'No se puede reproducir este canal ahora mismo.': "This channel can't be played right now.",
  'No se puede reproducir este vídeo ahora mismo.': "This video can't be played right now.",
  'Este navegador no admite el formato de este canal.': "This browser doesn't support this channel's format.",

  // Guía
  'Guía · {name}': 'Guide · {name}',
  'Cargando la programación…': 'Loading the schedule…',
  'Este canal no tiene guía de programación.': 'This channel has no programme guide.',
  'No se ha podido cargar la guía. Inténtalo de nuevo en un momento.': "The guide couldn't be loaded. Try again in a moment.",
  'Ahora · ': 'Now · ',
  'Cerrar': 'Close',

  // Usuarios
  'Todavía no hay usuarios. Crea el primero aquí abajo.': 'There are no users yet. Create the first one below.',
  'Cambiar contraseña': 'Change password',
  'Nueva contraseña para {name} (mínimo 8 caracteres)': 'New password for {name} (at least 8 characters)',
  'Contraseña de {name} cambiada.': "{name}'s password changed.",
  'Eliminar': 'Delete',
  '¿Eliminar a {name}? Se cerrará su sesión.': 'Delete {name}? They will be signed out.',
  '{name} eliminado.': '{name} deleted.',
  'Usuario {name} creado.': 'User {name} created.',
  'Nombre de usuario': 'Username',
  'Contraseña (mínimo 8)': 'Password (at least 8)',
  'Añadir usuario': 'Add user',

  // Proveedor
  'Proveedor IPTV': 'IPTV provider',
  'Los datos que te dio tu proveedor. Al guardar se comprueba que funcionan y se carga la lista nueva.':
    'The details your provider gave you. When you save, they are checked and the new list is loaded.',
  'Comprobando los datos con el proveedor…': 'Checking the details with the provider…',
  'Guardado. La lista tiene {n} canales.': 'Saved. The list has {n} channels.',
  'Tipo': 'Type',
  'Servidor, usuario y contraseña (Xtream Codes)': 'Server, username and password (Xtream Codes)',
  'Dirección de una lista M3U': 'M3U list address',
  'Servidor': 'Server',
  'Déjala vacía para no cambiarla': 'Leave it empty to keep it',
  'Dirección de la lista': 'List address',
  'Guardada ({site}…). Déjala vacía para no cambiarla': 'Saved ({site}…). Leave it empty to keep it',
  'Comprobando…': 'Checking…',
  'Guardar': 'Save',

  // Mensajes de error que manda el servidor
  'No autorizado': 'Not authorised',
  'Solo el administrador puede gestionar usuarios': 'Only the administrator can manage users',
  'Solo el administrador puede cambiar los datos del proveedor': "Only the administrator can change the provider's details",
  'Demasiados intentos. Espera unos minutos.': 'Too many attempts. Wait a few minutes.',
  'Usuario o contraseña incorrectos': 'Wrong username or password',
  'Canal no encontrado': 'Channel not found',
  'Serie no encontrada': 'Series not found',
  'No se pudieron cargar los capítulos de esta serie': "This series' episodes couldn't be loaded",
  'Capítulo no encontrado': 'Episode not found',
  'Enlace no válido': 'Invalid link',
  'No encontrado': 'Not found',
  'No se pudo conectar con el proveedor': "Couldn't connect to the provider",
  'La dirección del servidor tiene que empezar por http:// o https://': 'The server address must start with http:// or https://',
  'Falta el usuario del proveedor': "The provider's username is missing",
  'Falta la contraseña del proveedor': "The provider's password is missing",
  'La dirección de la lista tiene que empezar por http:// o https://': 'The list address must start with http:// or https://',
  'Elige el tipo de proveedor: servidor con usuario o lista M3U': 'Choose the provider type: server with username, or M3U list',
  'Alguno de los datos es demasiado largo': 'One of the fields is too long',
  'No se ha podido conectar con el proveedor. Revisa la dirección del servidor y tu conexión.':
    "Couldn't connect to the provider. Check the server address and your connection.",
  'El proveedor no ha aceptado el usuario o la contraseña. Revísalos.':
    "The provider didn't accept the username or password. Check them.",
  'Todavía no hay proveedor configurado. El administrador puede añadirlo en el botón "Proveedor".':
    'No provider is set up yet. The administrator can add one with the "Provider" button.',
  'La dirección no contiene una lista de canales válida. Revísala.': "The address doesn't contain a valid channel list. Check it.",
  'La contraseña debe tener al menos 8 caracteres': 'The password must be at least 8 characters long',
  'La contraseña es demasiado larga': 'The password is too long',
  'El nombre debe tener de 3 a 32 caracteres: letras, números, punto, guion o guion bajo':
    'The name must be 3 to 32 characters: letters, numbers, dot, hyphen or underscore',
  'Ya existe un usuario con ese nombre': 'A user with that name already exists',
  'Ese usuario no existe': "That user doesn't exist",
};

// Mensajes del servidor que llevan datos dentro.
const EN_PATTERNS: [RegExp, string][] = [
  [/^El proveedor respondió (\d+) al pedir la guía$/, 'The provider answered $1 when asked for the guide'],
  [/^El proveedor respondió (\d+)$/, 'The provider answered $1'],
  [
    /^El proveedor ha respondido con un error \((\d+)\)\. Revisa los datos o inténtalo más tarde\.$/,
    'The provider answered with an error ($1). Check the details or try again later.',
  ],
  [/^Error (\d+)$/, 'Error $1'],
];

/** Texto en el idioma elegido. */
export function t(es: string, vars?: Record<string, string | number>): string {
  let s = lang === 'es' ? es : (EN[es] ?? es);
  if (vars) for (const k in vars) s = s.split(`{${k}}`).join(String(vars[k]));
  return s;
}

/** Traduce un mensaje de error del servidor, que siempre llega en español. */
export function serverText(es: string): string {
  if (lang === 'es') return es;
  if (EN[es]) return EN[es];
  const saved = /^No se han guardado los cambios: (.*)$/.exec(es);
  if (saved) return `The changes weren't saved: ${serverText(saved[1])}`;
  for (const [re, en] of EN_PATTERNS) if (re.test(es)) return es.replace(re, en);
  return es;
}

// ---- Voz (idioma del audio) de películas, series y canales ----

// Cómo marcan los proveedores cada idioma en las pistas de audio (código o nombre).
const VOICES: { id: string; es: string; en: string; re: RegExp }[] = [
  { id: 'es', es: 'Español', en: 'Spanish', re: /^(es|spa|esp)\b|spanish|español|espanol|castellano|latino/i },
  { id: 'en', es: 'Inglés', en: 'English', re: /^(en|eng)\b|english|inglés|ingles/i },
  { id: 'fr', es: 'Francés', en: 'French', re: /^(fr|fra|fre)\b|french|français|frances|francés/i },
  { id: 'it', es: 'Italiano', en: 'Italian', re: /^(it|ita)\b|italian/i },
  { id: 'de', es: 'Alemán', en: 'German', re: /^(de|deu|ger)\b|german|deutsch|alemán|aleman/i },
  { id: 'pt', es: 'Portugués', en: 'Portuguese', re: /^(pt|por)\b|portugu/i },
  { id: 'ca', es: 'Catalán', en: 'Catalan', re: /^(ca|cat)\b|catal/i },
  { id: 'ja', es: 'Japonés', en: 'Japanese', re: /^(ja|jpn)\b|japan|japon/i },
];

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
export function voiceLabel(track: { index: number; lang: string; title: string }): string {
  const v = VOICES.find((x) => x.re.test(track.lang) || x.re.test(track.title));
  const name = v ? v[lang] : '';
  if (!track.title) return name || track.lang || t('Voz {n}', { n: track.index + 1 });
  // "Castellano", "Latino"… dicen más que "Español"; "AC3 5.1" se añade al idioma.
  if (!v || v.re.test(track.title)) return track.title;
  return `${name} · ${track.title}`;
}
