# Teleteca IPTV

Web para ver los canales de una fuente IPTV (lista M3U o Xtream Codes) desde el navegador,
con cuentas de usuario. El planteamiento y las fases están en `README.md`.

## Estructura

- `apps/server` — Node + Fastify + TypeScript.
  - `source.ts` carga y cachea la lista, y guarda el proveedor elegido desde la app (`data/fuente.json`) · `epg.ts` guía XMLTV · `proxy.ts` proxy de vídeo y reescritura de HLS
  - `users.ts` cuentas y sesiones · `index.ts` rutas de la API · `config.ts` variables de entorno
- `apps/web` — React + Vite + TypeScript. `App.tsx` pantalla principal, `Player.tsx` vídeo, `Guide.tsx` guía,
  `Home.tsx` inicio (TV en directo, Series, Películas, Enlace) y contraseña de administrador, `Source.tsx` datos del proveedor, `tv.ts` modo tele y mando, `api.ts` llamadas al servidor.
  `envio.ts` y `BarraTele.tsx` el móvil conectado a una tele (viven en `App`, por encima de las pantallas), `Parrilla.tsx` guía de todos los canales, `Parental.tsx` y `parental.ts` control parental, `migrar.ts` ids antiguos.
  - Los ids de canales, películas y series no dependen de su posición (`ponerIds` de `catalogo.ts`): de ellos
    cuelgan los favoritos y lo visto. Con varias listas (`listas.ts`) llevan detrás `~lista`.
- `apps/android` — app para Fire TV y Android (la web dentro de un WebView + ExoPlayer, sin servidor).
  `ServidorWifi.java` es «Compartir en la wifi» (servidor web en la red de casa); solo usa Java
  normal y `npm test` lo prueba sin Android con `pruebas/PruebaWifi.java` si hay `javac`.
  `TeleCercana.java` (tele) y `BuscarTeles.java` (móvil) mandan de app a app por la wifi, sin servidor;
  también en Java normal, y `Cercanas.java` los une con Android.
  `Pantallita.java` es el canal en pequeño junto a la lista (solo tele): comparte el reproductor con
  `PlayerActivity.java` para no abrir otra conexión con el proveedor al pasar a pantalla completa y volver.
  `Reconexion.java` decide cuándo se reconecta un canal (Java normal, `pruebas/PruebaReconexion.java`).
  El APK solo se compila en GitHub Actions. Sale en tres versiones: `src/descarga` (Downloader, con
  actualizador y todo desbloqueado), `src/play` (Google Play) y `src/amazon` (tienda de Amazon); las dos
  últimas, con Premium y sin actualizador (`src/tienda`).
  Lo que se bloquea sin Premium pasa por `conPremium()` de `apps/web/src/premium.ts`. Guías en `docs/google-play.md` y `docs/amazon.md`.
- `pruebas/` — proveedor IPTV falso y prueba de navegador. `servidor.mjs` prueba listas, guía y conexiones sin navegador;
  `teles-antiguas.cjs` mira lo compilado; `premium.sh` y `premium.cjs`, los cobros contra tiendas de mentira;
  `emuladores/` pasa la app de verdad por emuladores de tele y móvil (`emuladores/LEEME.md`).
- `raspberry/` — instalador, servicio systemd y actualización para la Raspberry Pi con Tailscale Funnel
  (guía en `docs/raspberry-tailscale.md`).

## Comandos

- `npm run dev` — desarrollo (interfaz en 5173, servidor en 3000).
- `npm run build` — compila todo (incluye comprobación de tipos).
- `npm test` — compila, arranca el proveedor falso y pasa la prueba de navegador.
  Necesita `ffmpeg` y Playwright con Chromium.

## Reglas del proyecto

1. **Las credenciales del proveedor no salen del servidor.** Ni en el repositorio, ni en
   respuestas de la API, ni en URLs que vea el navegador (para eso `proxy.ts` las cifra).
   Solo viven en `.env`.
2. **Nunca se prueba contra un proveedor real.** Se usa `pruebas/proveedor-falso.mjs`.
3. **Ver no pide sesión; administrar sí.** Desde 2026-12 la app abre en el inicio sin login
   (lo pidió el dueño). Las rutas `/api/users` y `/api/settings` exigen sesión de administrador
   (`onRequest` de `index.ts`); cualquier ruta que cambie datos del proveedor o cuentas debe ir
   bajo esos prefijos. Las URLs del proveedor siguen sin salir del servidor.
4. **Un cambio no está hecho hasta que `npm test` pasa.** Si añades una función visible,
   añade su comprobación en `pruebas/e2e.cjs` o en `pruebas/mejoras.cjs` (van a la vez, cada una con su proveedor falso).
5. Interfaz, mensajes de error, comentarios y commits en **español**. Los mensajes que ve el
   usuario dicen qué ha pasado y qué puede hacer, sin jerga técnica.
6. **Tiene que funcionar en teles antiguas** (Chrome 53). En `styles.css` no se usa grid,
   `gap`, `min()`, `aspect-ratio` ni `:focus-within`; los tamaños van en `rem` para que el
   modo tele escale. Todo control nuevo debe alcanzarse con las flechas (`tv.ts` mueve el
   foco por posición en pantalla entre `button`, `input` y `select`) y verse bien enfocado.
7. Sin dependencias nuevas si se resuelve en pocas líneas con lo que ya hay.

## Equipo (`.claude/agents/`)

| Agente | Para qué |
|---|---|
| `arquitecto` | Diseñar una función antes de escribirla: qué archivos toca, qué riesgos tiene. No edita. |
| `backend` | API, cuentas, carga de listas, datos, Docker. |
| `frontend` | Interfaz React, estilos, accesibilidad, móvil y tele, PWA. |
| `video` | Reproducción y streaming: HLS, MPEG-TS, proxy, códecs, ffmpeg, guía de programación. |
| `seguridad` | Revisar un cambio antes de darlo por bueno. No edita. |
| `probador` | Pasar las pruebas, ampliar `pruebas/e2e.cjs` y reproducir fallos. |

Flujo habitual para una función nueva: `arquitecto` → `backend` / `frontend` / `video` →
`seguridad` y `probador`. Para un arreglo pequeño basta con el especialista y el `probador`.
