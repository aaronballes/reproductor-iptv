// Prueba de extremo a extremo en un navegador real. La lanza pruebas/probar.sh.
const { chromium } = require('playwright');
const http = require('node:http');
const { spawn } = require('node:child_process');
const XTREAM = 'http://127.0.0.1:3100';
const M3U = 'http://127.0.0.1:3101';
/** Botón «Dormir»: desactivado de momento. Debe coincidir con CON_DORMIR de apps/web/src/App.tsx. */
const DORMIR = false;

const checks = [];
const check = (name, ok) => { checks.push(ok); console.log(`${ok ? '✔' : '✘'} ${name}`); };

(async () => {
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--no-proxy-server'] });
  // Los aparatos de la prueba están en español (la app sale en el idioma del aparato; el inglés, en mejoras.cjs).
  const contexto = browser.newContext.bind(browser);
  browser.newContext = (opts) => contexto({ locale: 'es-ES', ...opts });
  const errors = [];
  // opts.serviceWorkers = 'block' cuando la prueba cambia peticiones con page.route: Playwright
  // no ve las que pasan por el service worker de la app instalable.
  const open = async (url, viewport = { width: 1280, height: 720 }, opts = {}) => {
    const page = await (await browser.newContext({ viewport, ...opts })).newPage();
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(url);
    return page;
  };
  // Al abrir la app se ve el inicio; desde ahí se entra en una sección.
  const entrar = async (page, seccion = 'TV en directo') => {
    await page.click(`.home-tile >> text=${seccion}`);
    if (seccion === 'TV en directo') await page.waitForSelector('.channels li');
  };
  const enlaceAdmin = async (page, pass) => {
    await page.fill('dialog input[type=password]', pass);
    await page.click('dialog button[type=submit]');
  };
  const plays = (page) =>
    page.waitForFunction(() => {
      const v = document.querySelector('video');
      return v && v.currentTime > 1 && v.videoWidth > 0;
    }, null, { timeout: 15000 }).then(() => true, () => false);

  // Vídeos que el navegador no puede abrir o que no llegan. Tarda medio minuto: va a la vez que lo
  // demás y se mira al final. El proveedor no se entera: las peticiones del vídeo se cambian aquí.
  const dificiles = (async () => {
    const dolby = http.createServer((req, res) => {
      res.setHeader('content-type', 'video/mp2t');
      const ff = spawn('ffmpeg', ['-loglevel', 'error', '-re', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=25', '-f', 'lavfi', '-i', 'sine',
        '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-g', '25', '-c:a', 'ac3', '-f', 'mpegts', 'pipe:1'], { stdio: ['ignore', 'pipe', 'ignore'] });
      ff.stdout.pipe(res);
      res.on('close', () => ff.kill('SIGKILL'));
    });
    await new Promise((ok) => dolby.listen(0, '127.0.0.1', ok));
    const ver = async (responder) => {
      const page = await open(XTREAM, undefined, { serviceWorkers: 'block' });
      const pedidos = [];
      await page.route('**/api/stream/**', (r) => { pedidos.push(r.request().url()); return responder(r); });
      await entrar(page);
      await page.click('.channels li >> text=Canal Uno HD');
      return { page, pedidos };
    };
    const dice = (page, texto, timeout) => page.waitForSelector(`.player >> text=${texto}`, { timeout }).then(() => true, () => false);
    await Promise.all([
      (async () => {
        const { page } = await ver(() => {});
        check('canal que se conecta pero no manda nada: se dice, en vez de quedarse en negro', await dice(page, 'No se puede reproducir este canal', 60000));
        await page.close();
      })(),
      (async () => {
        const { page, pedidos } = await ver((r) => (/f=hls/.test(r.request().url())
          ? r.fulfill({ contentType: 'application/vnd.apple.mpegurl', body: '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=800000,CODECS="hvc1.1.6.L93.B0,mp4a.40.2"\nhevc.m3u8\n' })
          : r.fulfill({ status: 502, body: '' })));
        const dicho = await dice(page, 'no puede con el formato', 30000);
        const antes = pedidos.length;
        await page.waitForTimeout(8000);
        check('canal en un formato que el navegador no admite: se dice y no se vuelve a pedir sin parar', dicho && pedidos.length === antes);
        await page.close();
      })(),
      (async () => {
        const { page, pedidos } = await ver((r) => r.continue({ url: `http://127.0.0.1:${dolby.address().port}/` }));
        const dicho = await dice(page, 'no puede con el sonido', 30000);
        const seVe = await plays(page);
        await page.waitForTimeout(12000);
        check('canal con sonido Dolby: se ve la imagen sin cortes y se dice por qué no se oye (unos segundos)',
          dicho && seVe && pedidos.length === 1 && !(await page.isVisible('.sin-sonido')) && await page.evaluate(() => document.querySelector('video').currentTime > 10));
        await page.close();
      })(),
      (async () => {
        const page = await open(XTREAM, undefined, { serviceWorkers: 'block' });
        let pedida;
        const preguntado = new Promise((ok) => { pedida = ok; });
        await page.route('**/api/conexiones', (r) => pedida(r));
        await entrar(page);
        await page.click('.channels li >> text=Canal Roto');
        const pregunta = await preguntado;
        await page.evaluate(() => {
          window.ocupado = false;
          new MutationObserver(() => { if (document.querySelector('.player-msg.busy')) window.ocupado = true; }).observe(document.body, { childList: true, subtree: true });
        });
        await page.click('.channels li >> text=Canal Dos');
        await page.waitForTimeout(300);
        await pregunta.fulfill({ json: { full: true, active: 1, max: 1 } });
        const seVe = await plays(page);
        check('lo que contesta tarde un canal que falló no sale en el siguiente', seVe && !(await page.evaluate(() => window.ocupado)));
        await page.close();
      })(),
    ]);
    dolby.close();
  })();
  dificiles.catch(() => {});

  const admin = await open(XTREAM);
  await admin.waitForSelector('.home-tile');
  check('inicio: al abrir se ven TV en directo, Series, Películas y Enlace, sin pedir usuario ni contraseña',
    (await admin.locator('.home-tile .home-label').allTextContents()).join('|') === 'TV en directo|Series|Películas|Enlace'
    && (await admin.locator('input[type=password]').count()) === 0);
  check('marca: la cabecera enseña el nombre y el icono de Teleteca IPTV, y la pestaña también lo dice',
    (await admin.title()) === 'Teleteca IPTV' &&
      (await admin.waitForFunction(() => {
        const imagenes = [...document.querySelectorAll('header .brand img')];
        return imagenes.length === 2 && imagenes[1].alt === 'Teleteca IPTV' && imagenes.every((i) => i.complete && i.naturalWidth > 0);
      }).then(() => true, () => false)));
  check('novedades: el inicio enseña las películas y series que acaba de añadir el proveedor, con la fecha',
    await admin.waitForFunction(() => {
      const fila = (n) => [...document.querySelectorAll('.home-novedades')].find((r) => r.querySelector('h2').textContent === n);
      const p = fila('Películas nuevas');
      const s = fila('Series nuevas');
      return p && s && /Película de Prueba/.test(p.textContent) && /Añadida el 5 dic/.test(p.textContent) && /Serie de Prueba/.test(s.textContent);
    }, null, { timeout: 5000 }).then(() => true, () => false));
  await admin.click('.home-novedades .home-card >> text=Serie de Prueba');
  await admin.click('dialog.ficha .ficha-ver');
  check('novedades: al elegir una serie nueva se abren sus capítulos',
    await admin.waitForSelector('.series-head >> text=Serie de Prueba', { timeout: 5000 }).then(() => true, () => false));
  await admin.click('header >> text=← Inicio');
  await admin.click('.mini-bar >> text=Cerrar', { timeout: 1000 }).catch(() => {});
  await admin.click('.home-tile >> text=Enlace');
  await admin.waitForSelector('dialog input[type=password]');
  check('enlace: pide la contraseña de administrador antes de enseñar los datos del proveedor',
    (await admin.locator('dialog input[name=host]').count()) === 0);
  await enlaceAdmin(admin, 'incorrecta');
  check('enlace: rechaza una contraseña incorrecta', await admin.waitForSelector('dialog .error').then(() => true, () => false));
  await enlaceAdmin(admin, 'adminadmin');
  check('enlace: con la contraseña buena se ven los datos del proveedor',
    await admin.waitForFunction(() => document.querySelector('dialog input[name=host]')?.value === 'http://127.0.0.1:4010', null, { timeout: 5000 }).then(() => true, () => false));
  await admin.click('dialog >> text=Cerrar');
  await entrar(admin);
  check('inicio: TV en directo abre los 3 canales', (await admin.locator('.channels li').count()) === 3);
  const progOf = (page, name) => page.locator('.channels li', { hasText: name }).locator('.prog-title').textContent({ timeout: 10000 }).catch(() => '');
  check('guía: la lista muestra el programa de ahora (Xtream)', /Gran Premio/.test(await progOf(admin, 'Canal Uno HD')));
  check('guía: encuentra por el nombre los canales sin identificador de guía', /Debate & actualidad/.test(await progOf(admin, 'Canal Dos')));
  check('guía: un canal sin guía no muestra programa', (await admin.locator('.channels li', { hasText: 'Canal Roto' }).locator('.prog').count()) === 0);
  await admin.click('text=Canal Uno HD');
  check('reproduce el directo de Xtream en MPEG-TS, una sola conexión continua', await plays(admin)
    && (await (await admin.request.get(`${XTREAM}/api/channels?ids=1`)).json()).items[0].kind === 'mpegts');
  check('guía: la cabecera muestra el programa del canal actual', /Gran Premio/.test(await admin.textContent('header .now')));
  await admin.click('header >> text=Guía');
  await admin.waitForSelector('dialog.guide .prog-row');
  const rows = await admin.locator('dialog.guide .prog-row .title').allTextContents();
  check('guía: la programación del canal muestra lo de ahora y lo siguiente, no lo ya emitido', rows.length === 2 && /Gran Premio/.test(rows[0]) && /Tertulia deportiva/.test(rows[1]));
  const horas = await admin.locator('dialog.guide .prog-row .time').allTextContents();
  check('guía: las horas de otra zona horaria se convierten bien', horas[0].split('–')[1] === horas[1].split('–')[0]);
  await admin.click('dialog.guide >> text=Cerrar');
  const anon = await (await browser.newContext()).request.get(`${XTREAM}/api/epg?ids=1`);
  check('guía: se consulta sin tener que entrar con usuario', anon.status() === 200);
  const epgJson = await (await admin.request.get(`${XTREAM}/api/epg?ids=1,2,3`)).text();
  check('guía: la respuesta no lleva la dirección ni las credenciales del proveedor', !/127\.0\.0\.1|xmltv|password/.test(epgJson));
  const pideHls = admin.waitForRequest((r) => /\/api\/stream\/c999\?f=hls$/.test(r.url()), { timeout: 15000 }).then(() => true, () => false);
  await admin.click('text=Canal Roto');
  check('avisa cuando un canal falla', await admin.waitForSelector('.player-msg.error').then(() => true, () => false));
  check('cuenta en uso: un canal que falla sin más no dice que la cuenta esté en uso', (await admin.locator('.player-msg.busy').count()) === 0);
  check('reintento: antes de rendirse prueba el canal de otra forma (HLS en vez de MPEG-TS)', await pideHls);
  check('reintento: dice que lo volverá a intentar sola y deja reintentar ya',
    /Se volverá a intentar sola/.test(await admin.textContent('.player-msg.error'))
    && (await admin.locator('.player-msg.error button', { hasText: 'Reintentar ahora' }).count()) === 1);

  // El canal roto tiene una copia en otra calidad («Canal Roto FHD») que sí funciona.
  await fetch('http://127.0.0.1:4010/alternativa?si=1');
  await admin.request.post(`${XTREAM}/api/refresh`);
  await admin.click('text=Canal Dos');
  await plays(admin);
  await admin.click('text=Canal Roto');
  const cambio = await admin.waitForSelector('.cambio-note', { timeout: 20000 }).then((e) => e.textContent(), () => '');
  check('reintento: si un canal no va, pone solo el mismo canal en otra calidad y lo avisa',
    /«Canal Roto» no funciona/.test(cambio) && /«Canal Roto FHD»/.test(cambio) && (await plays(admin))
    && /Canal Roto FHD/.test(await admin.textContent('header .now')));
  await fetch('http://127.0.0.1:4010/alternativa?si=0');
  await admin.request.post(`${XTREAM}/api/refresh`);

  // La cuenta del proveedor se está usando en otra casa (sin conexiones libres).
  const ocupar = (si) => fetch(`http://127.0.0.1:4010/ocupada?si=${si ? 1 : 0}`);
  await ocupar(true);
  await admin.click('text=Canal Uno HD');
  const aviso = await admin.waitForSelector('.player-msg.busy', { timeout: 15000 }).then((e) => e.textContent(), () => '');
  check('cuenta en uso: lo dice claro, con cuántos aparatos permite y qué hacer',
    /ya se está usando en otro aparato/.test(aviso) && /solo permite 1 a la vez/.test(aviso) && /Cierra la app en el otro aparato/.test(aviso));
  const conexiones = await (await admin.request.get(`${XTREAM}/api/conexiones`)).text();
  check('cuenta en uso: la consulta solo da números, sin dirección ni credenciales',
    /"full":true/.test(conexiones) && !/4010|password|"u"/.test(conexiones));
  await ocupar(false);
  await admin.click('text=Canal Dos');
  check('cuenta en uso: al quedar libre el canal se ve y el aviso desaparece',
    (await plays(admin)) && (await admin.locator('.player-msg.busy').count()) === 0);
  // Canal anterior: como el botón de la tele, salta entre los dos últimos canales.
  const tituloAnterior = await admin.getAttribute('header .anterior-btn', 'title').catch(() => '');
  await admin.click('header .anterior-btn');
  const enAnterior = await admin.waitForFunction(() => /Canal Uno HD/.test(document.querySelector('header .now').textContent), null, { timeout: 5000 }).then(() => true, () => false);
  await plays(admin);
  await admin.keyboard.press('Backspace');
  check('canal anterior: el botón salta al canal de antes y Retroceso vuelve, como en la tele',
    /Canal Uno HD/.test(tituloAnterior) && enAnterior
    && await admin.waitForFunction(() => /Canal Dos/.test(document.querySelector('header .now').textContent), null, { timeout: 5000 }).then(() => true, () => false)
    && (await plays(admin)));
  // Mini reproductor: fuera de la lista el canal sigue en pequeño.
  let abiertos = 0;
  const cuentaStream = (r) => /\/api\/stream\//.test(r.url()) && abiertos++;
  admin.on('request', cuentaStream);
  await admin.click('header >> text=← Inicio');
  await admin.waitForSelector('.home-tile');
  const tMini = await admin.evaluate(() => document.querySelector('video').currentTime);
  await admin.waitForTimeout(1500);
  check('mini reproductor: al volver al inicio el canal sigue viéndose en pequeño, en una esquina',
    (await admin.locator('.app.mini .mini-bar').isVisible())
    && (await admin.evaluate(() => document.querySelector('video').currentTime)) > tMini
    && /Canal Dos/.test(await admin.textContent('.mini-bar .mini-name')));
  await admin.click('.home-volver');
  await admin.waitForSelector('.channels li');
  await admin.click('header >> text=← Inicio');
  await admin.click('.mini-bar >> text=Ver en grande');
  await admin.waitForSelector('.app:not(.mini) .channels li');
  await admin.waitForTimeout(500);
  check('mini reproductor: «Ver en grande» o «Volver a» vuelven a la lista sin cortar el vídeo',
    abiertos === 0 && (await admin.evaluate(() => document.querySelector('video').currentTime)) > tMini);
  admin.off('request', cuentaStream);
  await admin.click('header >> text=← Inicio');
  await admin.click('.mini-bar >> text=Cerrar');
  check('mini reproductor: «Cerrar» deja de verlo', (await admin.locator('video').count()) === 0 && (await admin.locator('.mini-bar').count()) === 0);

  // Temporizador para dormir (con minutos de 0,1 s para no esperar media hora).
  if (DORMIR) {
  const dormir = await open(XTREAM);
  await dormir.evaluate(() => { window.__IPTV_MINUTO__ = 100; });
  await entrar(dormir);
  await dormir.click('text=Canal Dos');
  await plays(dormir);
  await dormir.click('header button.sueno');
  check('dormir: el botón pone el temporizador de 30 minutos', /Dormir: (29|30) min/.test(await dormir.textContent('header button.sueno')));
  check('dormir: avisa antes de parar y dice cómo seguir viendo',
    await dormir.waitForSelector('.sueno-aviso >> text=/se parará en \\d+ s/', { timeout: 5000 }).then(() => true, () => false)
    && (await dormir.locator('.sueno-aviso button', { hasText: 'Seguir viendo' }).count()) === 1);
  await dormir.keyboard.press('Enter');
  await dormir.waitForTimeout(3500);
  check('dormir: con cualquier tecla durante el aviso se sigue viendo y se quita el temporizador',
    (await dormir.locator('.sueno-aviso').count()) === 0 && (await dormir.textContent('header button.sueno')) === 'Dormir'
    && (await dormir.locator('.app:not(.mini) video').count()) === 1);
  await dormir.click('header button.sueno');
  check('dormir: al acabar el tiempo para el vídeo y lo dice en el inicio',
    await dormir.waitForSelector('.home .update-note >> text=/temporizador para dormir/', { timeout: 8000 }).then(() => true, () => false)
    && (await dormir.locator('video').count()) === 0);
  await dormir.close();
  } else {
    const sinDormir = await open(XTREAM);
    await entrar(sinDormir);
    await sinDormir.click('text=Canal Dos');
    await plays(sinDormir);
    check('dormir: el botón «Dormir» no aparece mientras está desactivado',
      (await sinDormir.locator('header button.sueno').count()) === 0 && (await sinDormir.locator('header >> text=Dormir').count()) === 0);
    await sinDormir.close();
  }

  // Ajustes de la app en este aparato.
  const aj = await open(XTREAM);
  const letraRaiz = () => aj.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
  const letraAntes = await letraRaiz();
  await aj.click('header >> text=Ajustes');
  await aj.waitForSelector('dialog.ajustes');
  check('ajustes: se abren desde el inicio con letra, idioma, voz, subtítulos y qué hacer al abrir',
    (await aj.locator('dialog.ajustes select').count()) === 5);
  await aj.selectOption('dialog.ajustes select[name=letra]', '2');
  await aj.selectOption('dialog.ajustes select[name=voz]', 'en');
  await aj.selectOption('dialog.ajustes select[name=subtitulos]', 'es');
  await aj.selectOption('dialog.ajustes select[name=arranque]', 'ultimo');
  check('ajustes: la letra muy grande agranda toda la app al momento', (await letraRaiz()) > letraAntes * 1.2);
  check('ajustes: la voz y los subtítulos elegidos se guardan para las películas y series',
    (await aj.evaluate(() => localStorage.getItem('iptv.voz') + '|' + localStorage.getItem('iptv.subtitulos'))) === 'en|es');
  await aj.click('dialog.ajustes >> text=Cerrar');
  await entrar(aj);
  await aj.click('text=Canal Dos');
  await plays(aj);
  await aj.reload();
  check('ajustes: con «poner el último canal», al abrir la app se ve directamente ese canal',
    await aj.waitForFunction(() => !document.querySelector('.home') && /Canal Dos/.test(document.querySelector('header .now')?.textContent || ''), null, { timeout: 10000 }).then(() => true, () => false)
    && (await plays(aj)));
  check('ajustes: el tamaño de letra se mantiene al volver a abrir', (await letraRaiz()) > letraAntes * 1.2);

  // Copia de seguridad: de un aparato a otro.
  const favGuardado = JSON.stringify([(await (await aj.request.get(`${XTREAM}/api/channels?q=Canal+Dos`)).json()).items[0].id]);
  await aj.evaluate((v) => localStorage.setItem('iptv.favs', v), favGuardado);
  await aj.click('header >> text=← Inicio');
  await aj.click('.mini-bar >> text=Cerrar');
  await aj.click('header >> text=Ajustes');
  const [descarga] = await Promise.all([aj.waitForEvent('download'), aj.click('dialog.ajustes .copia-guardar')]);
  const copiaTexto = require('fs').readFileSync(await descarga.path(), 'utf8');
  const copia = JSON.parse(copiaTexto);
  check('copia: «Guardar copia» descarga un archivo con perfiles, favoritos, lo visto y ajustes, sin datos del proveedor',
    /^reproductor-iptv-copia-\d{4}-\d\d-\d\d\.json$/.test(descarga.suggestedFilename())
    && copia.app === 'reproductor-iptv' && copia.datos['iptv.favs'] === favGuardado && Boolean(copia.datos['iptv.ajustes'])
    && Boolean(copia.datos['iptv.recientes']) && !/4010|password|iptv\.fuente/.test(copiaTexto));
  await aj.close();
  const otroAparato = await open(XTREAM);
  await otroAparato.click('header >> text=Ajustes');
  await otroAparato.setInputFiles('dialog.ajustes input[type=file]', { name: 'otra.json', mimeType: 'application/json', buffer: Buffer.from('{"hola":1}') });
  check('copia: un archivo que no es una copia de la app se rechaza y se explica',
    await otroAparato.waitForSelector('dialog.ajustes .error >> text=/no es una copia de esta app/', { timeout: 5000 }).then(() => true, () => false)
    && (await otroAparato.evaluate(() => localStorage.getItem('iptv.favs'))) === null);
  await otroAparato.setInputFiles('dialog.ajustes input[type=file]', { name: 'copia.json', mimeType: 'application/json', buffer: Buffer.from(copiaTexto) });
  check('copia: «Recuperar copia» en otro aparato pone sus favoritos y ajustes y vuelve a abrir la app',
    await otroAparato.waitForFunction((v) => document.documentElement.classList.contains('letra-2')
      && localStorage.getItem('iptv.favs') === v, favGuardado, { timeout: 10000 }).then(() => true, () => false));
  await otroAparato.close();

  await entrar(admin);
  await admin.fill('input[type=search]', 'dos');
  await admin.waitForFunction(() => document.querySelectorAll('.channels li').length === 1);
  check('el buscador filtra', true);

  // --- Películas y series (Xtream) ---
  const names = (page) => page.locator('.channels li .name').allTextContents();
  await admin.click('.sections >> text=Películas');
  await admin.waitForSelector('.cats >> text=Cine español');
  check('películas: se empieza por las categorías del proveedor, con cuántas hay',
    (await admin.locator('.cats li').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim()).join('|') === 'Todas 1|★ Favoritos|⏱ Ver más tarde|Cine español 1');
  await admin.click('.cats >> text=Cine español');
  await admin.waitForFunction(() => document.querySelector('.channels li .name')?.textContent === 'Película de Prueba');
  check('películas: al abrir una categoría se ven sus películas', (await admin.textContent('.series-head strong')) === 'Cine español');
  check('películas: aparece la sección con las películas del proveedor', (await names(admin)).join() === 'Película de Prueba');
  await admin.click('text=Película de Prueba');
  const fichaPeli = await admin.waitForFunction(() => {
    const d = document.querySelector('dialog.ficha[open]');
    const i = d && d.querySelector('.ficha-portada img');
    return d && i && i.complete && i.naturalWidth > 0 && /Una película inventada/.test(d.textContent) && d.textContent;
  }, null, { timeout: 5000 }).then((h) => h.jsonValue(), () => '');
  check('ficha: al elegir una película se ve su ficha con carátula, sinopsis, año, duración, valoración y reparto',
    /2021/.test(fichaPeli) && /1 h 52 min/.test(fichaPeli) && /★ 7,4/.test(fichaPeli) && /Drama, Comedia/.test(fichaPeli)
    && /Ana López/.test(fichaPeli) && /Actor Uno/.test(fichaPeli)
    && (await admin.evaluate(() => { const i = document.querySelector('dialog.ficha .ficha-portada img'); return Boolean(i && i.complete && i.naturalWidth > 0); }))
    && (await admin.evaluate(() => document.activeElement && document.activeElement.classList.contains('ficha-ver'))));
  const fichaJson = await (await admin.request.get(`${XTREAM}/api/ficha/${(await (await admin.request.get(`${XTREAM}/api/channels?section=movie`)).json()).items[0].id}`)).text();
  check('ficha: la respuesta no lleva credenciales del proveedor', /inventada/.test(fichaJson) && !/\/u\/p\/|password|username/.test(fichaJson));
  await admin.click('dialog.ficha .ficha-ver');
  check('películas: se reproduce una película (mp4)', await plays(admin));
  await admin.evaluate(() => { document.querySelector('video').currentTime = 20; });
  check('películas: se puede adelantar (saltos por rangos a través del servidor)',
    await admin.waitForFunction(() => document.querySelector('video').currentTime > 20.5, null, { timeout: 10000 }).then(() => true, () => false));
  await admin.waitForTimeout(3500);
  const saved = await admin.evaluate(() => JSON.parse(localStorage.getItem('iptv.progress') || '{}'));
  check('seguir viendo: se apunta por dónde va la película', Object.values(saved).some((p) => p.t >= 20 && !p.done));

  // Voces: la película trae español (la primera) e inglés.
  const voces = await admin.locator('.player select.voice option').allTextContents();
  check('voces: se ve el selector con las voces de la película, en español por defecto',
    voces.join('|') === 'Voz: Español|Voz: Inglés' && (await admin.inputValue('.player select.voice')) === '0');
  const pideVoz = admin.waitForRequest((r) => /\/api\/stream\/[^/?]+\?audio=1&t=(19|2\d)$/.test(r.url()), { timeout: 10000 }).then(() => true, () => false);
  await admin.selectOption('.player select.voice', '1');
  check('voces: al elegir inglés se pide la película con esa voz desde donde iba', await pideVoz);
  check('voces: con la voz cambiada se sigue viendo y el tiempo sigue donde iba',
    (await plays(admin)) && /^0:(19|2\d)/.test(await admin.textContent('.vod-time')));
  const movieId = await admin.evaluate(() => JSON.parse(localStorage.getItem('iptv.current')).id);
  const vocesJson = await (await admin.request.get(`${XTREAM}/api/stream/${movieId}/audio`)).text();
  check('voces: la lista de voces no lleva la dirección ni las credenciales del proveedor', /"eng"/.test(vocesJson) && !/4010|\/u\/p\//.test(vocesJson));
  await admin.click('.sections >> text=Series');
  await admin.click('.cats >> text=Dramas');
  await admin.waitForFunction(() => document.querySelector('.channels li .name')?.textContent === 'Serie de Prueba');
  check('series: tienen sus propias categorías', true);
  await admin.click('text=Serie de Prueba');
  const fichaSerie = await admin.waitForFunction(() => {
    const d = document.querySelector('dialog.ficha[open]');
    return d && /dos temporadas/.test(d.textContent) && d.textContent;
  }, null, { timeout: 5000 }).then((h) => h.jsonValue(), () => '');
  check('ficha: las series también tienen ficha (año, duración de cada capítulo y valoración)',
    /2019/.test(fichaSerie) && /45 min por capítulo/.test(fichaSerie) && /★ 8/.test(fichaSerie) && /Ver capítulos/.test(fichaSerie));
  await admin.click('dialog.ficha .ficha-ver');
  await admin.waitForSelector('.episodes li');
  check('series: abre los capítulos de la primera temporada en orden', (await names(admin)).join() === 'El comienzo,El regreso');
  await admin.selectOption('aside select', '2');
  await admin.waitForFunction(() => document.querySelectorAll('.episodes li').length === 1);
  check('series: se cambia de temporada', (await names(admin)).join() === 'Nueva temporada');
  await admin.selectOption('aside select', '1');
  const capEnIngles = admin.waitForRequest((r) => /\/api\/series\/[^?]+\?audio=1&t=0$/.test(r.url()), { timeout: 10000 }).then(() => true, () => false);
  await admin.click('text=El regreso');
  check('series: se reproduce un capítulo', await plays(admin));
  check('voces: se recuerda la voz elegida y el capítulo sale en inglés', await capEnIngles);

  // Subtítulos: el capítulo los trae en español e inglés; por defecto, sin subtítulos.
  const subOpts = await admin.locator('.player select.subs option').allTextContents();
  check('subtítulos: se ve el selector con los idiomas, apagado por defecto',
    subOpts.join('|') === 'Subtítulos: no|Subtítulos: Español|Subtítulos: Inglés' && (await admin.inputValue('.player select.subs')) === '-1');
  const pideSubs = admin.waitForRequest((r) => /\?audio=1&t=\d+&sub=0&k=[a-z0-9]+$/.test(r.url()), { timeout: 10000 }).then(() => true, () => false);
  await admin.selectOption('.player select.subs', '0');
  check('subtítulos: al elegir español se pide el capítulo con ellos, con la voz que se oía', await pideSubs);
  const subsSeVen = await admin.waitForFunction(() => {
    const tr = Array.from(document.querySelector('video').textTracks).find((x) => x.mode === 'showing');
    return tr && tr.cues && Array.from(tr.cues).some((c) => /^Hola (doce|veinticinco)$/.test(c.text));
  }, null, { timeout: 20000 }).then(() => true, () => false);
  check('subtítulos: aparecen en pantalla los subtítulos en español', subsSeVen && (await plays(admin)));
  const subKey = await admin.evaluate(() => performance.getEntriesByType('resource').map((e) => e.name).find((n) => /\/api\/subs\//.test(n)));
  const subsJson = subKey ? await (await admin.request.get(subKey)).text() : '';
  check('subtítulos: la respuesta no lleva la dirección ni las credenciales del proveedor', /Hola/.test(subsJson) && !/4010|\/u\/p\//.test(subsJson));
  const quitaSubs = admin.waitForRequest((r) => /\?audio=1&t=\d+$/.test(r.url()), { timeout: 10000 }).then(() => true, () => false);
  await admin.selectOption('.player select.subs', '-1');
  check('subtítulos: se pueden quitar y se sigue viendo', (await quitaSubs) && (await plays(admin)));
  const seriesId = await admin.evaluate(() => JSON.parse(localStorage.getItem('iptv.current')).id.split('/')[0]);
  const vodText = (await (await admin.request.get(`${XTREAM}/api/series/${seriesId}`)).text()) +
    (await (await admin.request.get(`${XTREAM}/api/channels?section=movie`)).text());
  check('películas y series: el navegador no recibe direcciones ni credenciales', !/4010|\/u\/p\//.test(vodText));

  // Al terminar un capítulo se ofrece el siguiente (aquí, el primero de la temporada 2).
  // Con otra voz el vídeo llega por partes y se mueve con la barra propia; si no, con el del navegador.
  const toEnd = (page) => page.evaluate(() => {
    const bar = document.querySelector('.vod-bar input[type=range]');
    const v = document.querySelector('video');
    if (bar) {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(bar, String(Number(bar.max) - 1));
      bar.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }
    v.currentTime = v.duration - 0.5;
    return v.play();
  }).catch(() => {});
  const position = (page) => page.evaluate(() => {
    const shown = document.querySelector('.vod-time');
    if (!shown) return document.querySelector('video').currentTime;
    return shown.textContent.split('/')[0].trim().split(':').reduce((a, n) => a * 60 + Number(n), 0);
  });
  await toEnd(admin);
  check('siguiente capítulo: al terminar avisa del siguiente con cuenta atrás',
    await admin.waitForSelector('.upnext', { timeout: 10000 }).then(async () => (await admin.textContent('.upnext strong')).includes('Nueva temporada'), () => false));
  await admin.click('.upnext >> text=Ver ahora');
  check('siguiente capítulo: «Ver ahora» pasa al siguiente aunque sea de otra temporada',
    (await admin.waitForFunction(() => document.querySelector('header .now').textContent.includes('Nueva temporada'), null, { timeout: 5000 }).then(() => true, () => false)) &&
    (await plays(admin)));
  check('siguiente capítulo: el capítulo terminado queda marcado como visto',
    (await admin.evaluate(() => Object.values(JSON.parse(localStorage.getItem('iptv.progress'))).filter((p) => p.done).length)) === 1);

  await admin.click('text=← Series');
  await admin.waitForSelector('.channels li:not(.episodes li)');
  await admin.click('.sections >> text=Películas');
  await admin.click('.cats >> text=Cine español');
  await admin.waitForSelector('.channels li .watched');
  await admin.click('text=Película de Prueba');
  check('ficha: si se dejó a medias, el botón dice por dónde se sigue',
    /Seguir viendo \(0:[12]\d\)/.test(await admin.textContent('dialog.ficha .ficha-ver', { timeout: 5000 }).catch(() => ''))
    && (await admin.locator('dialog.ficha .ficha-principio').count()) === 1);
  await admin.click('dialog.ficha .ficha-ver');
  check('seguir viendo: la película sigue donde se dejó y lo avisa',
    (await admin.waitForSelector('.resume-note', { timeout: 5000 }).then(() => true, () => false)) &&
    (await plays(admin)) && (await position(admin)) >= 19);
  await admin.click('.resume-note >> text=Empezar desde el principio');
  await admin.waitForTimeout(1500);
  check('seguir viendo: se puede empezar desde el principio', (await position(admin)) < 5);
  await admin.click('.sections >> text=TV en directo');
  await admin.waitForFunction(() => document.querySelectorAll('.channels li').length === 3);

  // Sin la contraseña de administrador se ve todo, pero el enlace con el proveedor no se toca.
  const visita = await open(XTREAM, { width: 390, height: 800 });
  await entrar(visita);
  check('sin entrar se ven los canales y no aparece «Salir»', (await visita.locator('.channels li').count()) === 3
    && (await visita.locator('header >> text=Salir').count()) === 0 && (await visita.locator('header >> text=Usuarios').count()) === 0);
  check('sin la contraseña de administrador no se puede ver ni cambiar el proveedor',
    (await visita.request.get(`${XTREAM}/api/settings/source`)).status() === 401
    && (await visita.request.put(`${XTREAM}/api/settings/source`, { data: { kind: 'm3u', m3u: 'http://127.0.0.1:4010/list.m3u' } })).status() === 401
    && (await visita.request.get(`${XTREAM}/api/users`)).status() === 401);
  check('el login sin nombre solo sirve para el administrador', (await visita.request.post(`${XTREAM}/api/login`, { data: { password: 'incorrecta' } })).status() === 401);
  const manifest = await (await visita.request.get(`${XTREAM}/api/stream/1?f=hls`)).text();
  check('el navegador no recibe la dirección ni las credenciales del proveedor', !/4010|\/u\/p\//.test(manifest));
  await visita.click('header >> text=Enlace');
  await visita.waitForSelector('dialog input[type=password]');
  check('enlace desde la lista: también pide la contraseña', (await visita.locator('dialog input[name=host]').count()) === 0);
  await visita.close();

  // --- Buscador: canales, películas y series a la vez, desde el inicio ---
  const busca = await open(XTREAM);
  await busca.click('.home-search');
  await busca.waitForSelector('.buscar input[type=search]');
  check('buscador: se abre desde el inicio con el cuadro listo para escribir',
    await busca.evaluate(() => document.activeElement && document.activeElement.getAttribute('name') === 'buscar'));
  const grupos = () => busca.evaluate(() => [...document.querySelectorAll('.buscar-grupo')].map((g) =>
    `${g.querySelector('h2').firstChild.textContent.trim()}:${[...g.querySelectorAll('.name')].map((n) => n.textContent).join(',')}`).join('|'));
  const buscar = async (texto, want) => {
    await busca.fill('.buscar input[type=search]', texto);
    return busca.waitForFunction(([w]) => {
      const out = [...document.querySelectorAll('.buscar-grupo')].map((g) =>
        `${g.querySelector('h2').firstChild.textContent.trim()}:${[...g.querySelectorAll('.name')].map((n) => n.textContent).join(',')}`).join('|');
      return w === '' ? Boolean(document.querySelector('.buscar .empty')) && !document.querySelector('.buscar-grupo') : out === w;
    }, [want], { timeout: 5000 }).then(() => true, async () => { console.log('   encontrado:', await grupos()); return false; });
  };
  check('buscador: busca a la vez en películas y series', await buscar('prueba', 'Películas:Película de Prueba|Series:Serie de Prueba'));
  check('buscador: no hacen falta tildes ni mayúsculas', await buscar('PELICULA', 'Películas:Película de Prueba'));
  check('buscador: las palabras valen en cualquier orden', await buscar('dos canal', 'TV en directo:Canal Dos'));
  check('buscador: si no hay nada lo dice', await buscar('zzzz', '')
    && /No hay nada que se llame así/.test(await busca.textContent('.buscar')));
  await buscar('serie', 'Series:Serie de Prueba');
  await busca.click('.buscar-grupo >> text=Serie de Prueba');
  await busca.click('dialog.ficha .ficha-ver');
  check('buscador: una serie se abre con sus capítulos',
    await busca.waitForSelector('.episodes li', { timeout: 5000 }).then(() => true, () => false)
    && (await busca.textContent('.series-head strong')) === 'Serie de Prueba');
  await busca.click('header >> text=← Inicio');
  await busca.click('.home-search');
  await buscar('canal dos', 'TV en directo:Canal Dos');
  await busca.click('.buscar-grupo >> text=Canal Dos');
  check('buscador: un canal se pone a ver directamente', (await plays(busca))
    && /Canal Dos/.test(await busca.textContent('header .now')));
  await busca.click('header >> text=← Inicio');
  await busca.click('.home-search');
  await busca.keyboard.press('Escape');
  check('buscador: «atrás» vuelve al inicio', await busca.waitForSelector('.home-tile', { timeout: 5000 }).then(() => true, () => false));

  // --- Inicio: volver al último canal, seguir viendo y favoritos ---
  const tarjetas = (fila) => busca.locator('.home-row', { hasText: fila }).locator('.home-card-name, .home-card > .name').allTextContents();
  check('inicio: botón para volver al último canal', (await busca.textContent('.home-volver strong')) === 'Canal Dos');
  check('inicio: «Seguir viendo» con lo último que se ha visto', (await tarjetas('Seguir viendo')).join() === 'Canal Dos');
  await busca.click('.home-search');
  await buscar('pelicula', 'Películas:Película de Prueba');
  await busca.click('.buscar-grupo >> text=Película de Prueba');
  await busca.click('dialog.ficha .ficha-ver');
  // El canal de antes sigue en el vídeo hasta que se abre la película.
  await busca.waitForFunction(() => /Película de Prueba/.test(document.querySelector('header .now')?.textContent || ''));
  await plays(busca);
  await busca.evaluate(() => { document.querySelector('video').currentTime = 15; });
  await busca.waitForTimeout(3500);
  await busca.click('header >> text=← Inicio');
  await busca.waitForSelector('.home-row');
  check('inicio: la película pasa la primera en «Seguir viendo» con lo que se ha visto, y el último canal sigue a mano',
    (await tarjetas('Seguir viendo')).join() === 'Película de Prueba,Canal Dos'
    && (await busca.locator('.home-row .home-card').first().locator('.watched').count()) === 1
    && (await busca.textContent('.home-volver strong')) === 'Canal Dos');
  await busca.click('.home-row .home-card >> text=Película de Prueba');
  // Seguía viéndose en el mini reproductor: continúa sin volver a empezar.
  check('inicio: desde «Seguir viendo» la película sigue donde se dejó',
    await busca.waitForFunction(() => !document.querySelector('.app.mini') && document.querySelector('video').currentTime >= 14, null, { timeout: 8000 }).then(() => true, () => false));
  await busca.click('.sections >> text=TV en directo');
  await busca.waitForSelector('.channels li .fav');
  await busca.click('.channels li:has-text("Canal Uno HD") .fav');
  await busca.click('header >> text=← Inicio');
  check('inicio: los favoritos salen en el inicio',
    await busca.waitForFunction(() => [...document.querySelectorAll('.home-row:not(.home-novedades)')].some((r) => /Favoritos/.test(r.textContent) && /Canal Uno HD/.test(r.textContent)), null, { timeout: 5000 }).then(() => true, () => false));
  await busca.click('.home-volver');
  check('inicio: «Volver a» pone el último canal',
    await busca.waitForFunction(() => /Canal Dos/.test(document.querySelector('header .now')?.textContent || ''), null, { timeout: 5000 }).then(() => true, () => false)
    && (await plays(busca)));
  await busca.click('header >> text=← Inicio');
  await busca.click('.home-row:has-text("Favoritos") .home-card');
  check('inicio: un favorito se pone desde el inicio',
    await busca.waitForFunction(() => /Canal Uno HD/.test(document.querySelector('header .now')?.textContent || ''), null, { timeout: 5000 }).then(() => true, () => false)
    && (await plays(busca)));
  await busca.click('header >> text=← Inicio');
  if (process.env.CAPTURAS) await busca.screenshot({ path: `${process.env.CAPTURAS}/inicio-recientes.png` });
  await busca.close();

  // --- Enviar a la tele (Chromecast) desde Chrome, con un SDK de Google Cast de mentira ---
  const CAST_FALSO = `(() => {
    const oyentes = {};
    let sesion = null;
    const avisa = (tipo) => (oyentes[tipo] || []).forEach((fn) => fn({}));
    window.__cargado = [];
    const remotos = [];
    window.chrome = window.chrome || {};
    window.chrome.cast = {
      AutoJoinPolicy: { ORIGIN_SCOPED: 'origin_scoped' },
      media: {
        DEFAULT_MEDIA_RECEIVER_APP_ID: 'CC1AD845',
        StreamType: { LIVE: 'LIVE', BUFFERED: 'BUFFERED' },
        MediaInfo: function (id, tipo) { this.contentId = id; this.contentType = tipo; },
        GenericMediaMetadata: function () {},
        LoadRequest: function (info) { this.media = info; },
      },
    };
    const estado = () => (sesion ? 'CONNECTED' : 'NOT_CONNECTED');
    const ctx = {
      setOptions() {},
      addEventListener(tipo, fn) { (oyentes[tipo] = oyentes[tipo] || []).push(fn); },
      getCastState: estado,
      getCurrentSession: () => sesion,
      requestSession() {
        sesion = {
          getCastDevice: () => ({ friendlyName: 'Tele del salón' }),
          loadMedia(r) { window.__cargado.push({ url: r.media.contentId, tipo: r.media.contentType, live: r.media.streamType === 'LIVE', desde: r.currentTime || 0 }); return Promise.resolve(); },
        };
        avisa('caststatechanged'); avisa('sessionstatechanged');
        return Promise.resolve();
      },
      endCurrentSession() { sesion = null; avisa('caststatechanged'); avisa('sessionstatechanged'); },
    };
    window.cast = { framework: {
      CastContext: { getInstance: () => ctx },
      CastState: { NO_DEVICES_AVAILABLE: 'NO_DEVICES_AVAILABLE', NOT_CONNECTED: 'NOT_CONNECTED', CONNECTED: 'CONNECTED' },
      CastContextEventType: { CAST_STATE_CHANGED: 'caststatechanged', SESSION_STATE_CHANGED: 'sessionstatechanged' },
      RemotePlayer: function () { this.currentTime = 17; this.isPaused = false; remotos.push(this); },
      RemotePlayerController: function () { this.addEventListener = () => {}; this.playOrPause = () => { window.__pausa = !window.__pausa; }; },
      RemotePlayerEventType: { IS_PAUSED_CHANGED: 'isPausedChanged' },
    } };
    setTimeout(() => window.__onGCastApiAvailable && window.__onGCastApiAvailable(true), 0);
  })();`;
  // La tele tiene que poder llegar al servidor: se usa la dirección de la red, no 127.0.0.1.
  const ipRed = Object.values(require('os').networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal);
  const XTREAM_RED = ipRed ? `http://${ipRed.address}:3100` : XTREAM;
  const envia = await open(XTREAM_RED, undefined, { serviceWorkers: 'block' });
  await envia.route(/gstatic\.com\/cv\/js\/sender/, (r) => r.fulfill({ contentType: 'text/javascript', body: CAST_FALSO }));
  await envia.reload();
  await entrar(envia);
  check('enviar a la tele: sin nada puesto no se ofrece', (await envia.locator('header .enviar-btn').count()) === 0);
  await envia.click('text=Canal Dos');
  await plays(envia);
  await envia.click('header .enviar-btn');
  const enLaTele = await envia.waitForSelector('.player.en-tele', { timeout: 5000 }).then((e) => e.textContent(), () => '');
  const cargado = await envia.evaluate(() => window.__cargado);
  check('enviar a la tele: el canal se pone en la tele en HLS, con la dirección de este servidor y sin las del proveedor',
    /Tele del salón/.test(enLaTele) && /Canal Dos/.test(enLaTele) && cargado.length === 1 && cargado[0].live
    && /\/api\/stream\/c101_\w+\?f=hls$/.test(cargado[0].url) && cargado[0].url.indexOf(XTREAM_RED) === 0 && /mpegurl/i.test(cargado[0].tipo));
  check('enviar a la tele: aquí se deja de ver para no gastar otra conexión', (await envia.locator('video').count()) === 0);
  const cors = await (await envia.request.get(`${XTREAM_RED}/api/stream/2?f=hls`, { maxRedirects: 0 })).headers();
  const corsAdmin = await (await envia.request.get(`${XTREAM_RED}/api/settings/source`)).headers();
  check('enviar a la tele: la tele puede leer el vídeo, pero no la parte de administrar',
    cors['access-control-allow-origin'] === '*' && !corsAdmin['access-control-allow-origin']);
  await envia.click('text=Canal Uno HD');
  check('enviar a la tele: lo que se elige en la lista se pone en la tele',
    await envia.waitForFunction(() => window.__cargado.length === 2 && /\/api\/stream\/c101\?f=hls$/.test(window.__cargado[1].url), null, { timeout: 5000 }).then(() => true, () => false)
    && (await envia.locator('video').count()) === 0);
  await envia.click('.en-tele >> text=Pausa');
  check('enviar a la tele: se puede pausar la tele desde aquí', await envia.evaluate(() => window.__pausa === true));
  await envia.click('.en-tele >> text=Dejar de enviar y verlo aquí');
  check('enviar a la tele: al dejar de enviar se vuelve a ver aquí', (await plays(envia)) && (await envia.locator('.en-tele').count()) === 0);
  await envia.close();
  if (ipRed) {
    const local = await open(XTREAM, undefined, { serviceWorkers: 'block' });
    await local.route(/gstatic\.com\/cv\/js\/sender/, (r) => r.fulfill({ contentType: 'text/javascript', body: CAST_FALSO }));
    await local.reload();
    await entrar(local);
    await local.click('text=Canal Dos');
    await local.click('header .enviar-btn');
    check('enviar a la tele: abierta como 127.0.0.1 explica qué dirección usar, porque la tele no llegaría',
      await local.waitForSelector('.cast-note >> text=dirección de tu red', { timeout: 5000 }).then(() => true, () => false));
    await local.close();
  }

  // --- Ver más tarde: películas y series guardadas para otro día ---
  const luego = await open(XTREAM);
  await luego.waitForSelector('.home-tile');
  await entrar(luego, 'Películas');
  await luego.click('.cats >> text=Todas');
  await luego.click('.channels >> text=Película de Prueba');
  await luego.click('dialog.ficha .ficha-despues');
  const marcado = await luego.textContent('dialog.ficha .ficha-despues');
  await luego.click('dialog.ficha .ficha-cerrar');
  await luego.click('.series-head >> text=← Categorías');
  await luego.click('.cats >> text=Ver más tarde');
  const enCategoria = await luego.waitForFunction(() => document.querySelector('.channels li .name')?.textContent === 'Película de Prueba', null, { timeout: 5000 }).then(() => true, () => false);
  check('ver más tarde: se guarda desde la ficha y sale en su propia categoría', /En «Ver más tarde»/.test(marcado) && enCategoria);
  await luego.click('header >> text=← Inicio');
  const filaLuego = await luego.waitForSelector('.home-despues', { timeout: 5000 }).then((e) => e.textContent(), () => '');
  check('ver más tarde: sale en el inicio', /Ver más tarde/.test(filaLuego) && /Película de Prueba/.test(filaLuego));
  await luego.click('.home-despues .home-card');
  await luego.waitForSelector('dialog.ficha[open]');
  await luego.click('dialog.ficha .ficha-despues');
  await luego.click('dialog.ficha .ficha-cerrar');
  await luego.click('header >> text=← Inicio');
  await luego.waitForSelector('.home-tile');
  await luego.waitForTimeout(500);
  check('ver más tarde: desde el inicio se abre su ficha y se puede quitar',
    (await luego.locator('.home-despues').count()) === 0
    && (await luego.evaluate(() => localStorage.getItem('iptv.despues'))) === '[]');
  await luego.close();

  // --- Perfiles: favoritos, «Seguir viendo» y por dónde va cada cosa, por persona ---
  const perfCtx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const perf = await perfCtx.newPage();
  perf.on('pageerror', (e) => errors.push(String(e)));
  await perf.goto(XTREAM);
  await perf.waitForSelector('.home-tile');
  check('perfiles: con uno solo no pregunta y se ve cuál es arriba', (await perf.textContent('.perfil-btn')).trim() === 'PPrincipal');
  await entrar(perf);
  await perf.click('.channels li:has-text("Canal Uno HD") .fav');
  await perf.click('header >> text=← Inicio');
  await perf.click('.perfil-btn');
  await perf.waitForSelector('.perfiles');
  await perf.click('.perfil-card.nuevo');
  await perf.fill('.perfil-form input', 'Ana');
  await perf.click('.perfil-form button[type=submit]');
  check('perfiles: se añade un perfil con su nombre',
    (await perf.locator('.perfil-card:not(.nuevo) .perfil-nombre').allTextContents()).join() === 'Principal,Ana');
  if (process.env.CAPTURAS) await perf.screenshot({ path: `${process.env.CAPTURAS}/perfiles.png` });
  await perf.click('.perfil-card >> text=Ana');
  await perf.waitForSelector('.home-tile');
  check('perfiles: el perfil nuevo empieza sin favoritos ni «Seguir viendo»',
    /Ana/.test(await perf.textContent('.perfil-btn')) && (await perf.locator('.home-row:not(.home-novedades)').count()) === 0 && (await perf.locator('.home-volver').count()) === 0);
  await entrar(perf);
  await perf.click('text=Canal Dos');
  await plays(perf);
  await perf.click('.channels li:has-text("Canal Dos") .fav');
  await perf.click('header >> text=← Inicio');
  const filas = async (page) => page.evaluate(() => [...document.querySelectorAll('.home-row:not(.home-novedades)')].map((r) =>
    `${r.querySelector('h2').textContent}:${[...r.querySelectorAll('.home-card-name, .home-card > .name')].map((n) => n.textContent).join(',')}`).join('|'));
  await perf.waitForFunction(() => document.querySelectorAll('.home-row:not(.home-novedades)').length === 2);
  check('perfiles: cada perfil tiene sus favoritos y lo que ha visto', (await filas(perf)) === 'Seguir viendo:Canal Dos|Favoritos:Canal Dos');
  await perf.reload();
  await perf.waitForSelector('.home-tile');
  check('perfiles: al recargar sigue con el mismo perfil', /Ana/.test(await perf.textContent('.perfil-btn')));
  const perf2 = await perfCtx.newPage();
  await perf2.goto(XTREAM);
  check('perfiles: con varios, al abrir la app pregunta quién va a ver',
    await perf2.waitForSelector('.perfiles >> text=¿Quién va a ver?', { timeout: 5000 }).then(() => true, () => false)
    && (await perf2.locator('.home-tile').count()) === 0);
  await perf2.click('.perfil-card >> text=Principal');
  await perf2.waitForFunction(() => document.querySelectorAll('.home-row:not(.home-novedades)').length === 1);
  check('perfiles: el perfil de siempre conserva sus favoritos', (await filas(perf2)) === 'Favoritos:Canal Uno HD');
  await perf2.close();
  await perf.click('.perfil-btn');
  await perf.click('.perfiles >> text=Cambiar o borrar perfiles');
  await perf.click('.perfil-card >> text=Ana');
  await perf.fill('.perfil-form input', 'Ana María');
  await perf.click('.perfil-form button[type=submit]');
  check('perfiles: se puede cambiar el nombre',
    (await perf.locator('.perfil-card .perfil-nombre').allTextContents()).join() === 'Principal,Ana María');
  const idAna = await perf.evaluate(() => JSON.parse(localStorage.getItem('iptv.perfiles')).find((p) => p.nombre === 'Ana María').id);
  await perf.click('.perfil-card >> text=Ana María');
  await perf.click('.perfil-form >> text=Borrar perfil');
  await perf.click('.perfil-form >> text=Sí, borrar');
  check('perfiles: al borrar un perfil se borran también sus favoritos e historial',
    (await perf.locator('.perfil-card .perfil-nombre').allTextContents()).join() === 'Principal'
    && (await perf.evaluate((id) => Object.keys(localStorage).filter((k) => k.indexOf(`iptv.p.${id}.`) === 0).length, idAna)) === 0);
  await perf.click('.perfiles >> text=Listo');
  await perf.click('.perfil-card >> text=Principal');
  await perf.waitForSelector('.home-tile');
  await perfCtx.close();

  // --- Móvil y tableta: todo cabe a lo ancho y se toca bien con el dedo ---
  const movilCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const movil = await movilCtx.newPage();
  movil.on('pageerror', (e) => errors.push(String(e)));
  const sinDesbordar = () => movil.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  await movil.goto(XTREAM);
  await movil.waitForSelector('.home-tile');
  const tiles = await movil.locator('.home-tile').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().width));
  check('móvil: el inicio cabe a lo ancho, con los recuadros de dos en dos', (await sinDesbordar()) && tiles.every((w) => w > 120 && w < 195));
  if (process.env.CAPTURAS) await movil.screenshot({ path: `${process.env.CAPTURAS}/movil-inicio.png` });
  await movil.tap('.home-tile >> text=TV en directo');
  await movil.waitForSelector('.channels li');
  const alto = await movil.locator('.channels .channel').first().evaluate((e) => e.getBoundingClientRect().height);
  const estrella = await movil.locator('.channels .fav').first().evaluate((e) => { const r = e.getBoundingClientRect(); return Math.min(r.width, r.height); });
  check('móvil: la lista no se sale de la pantalla y los canales y la estrella se tocan bien con el dedo',
    (await sinDesbordar()) && alto >= 44 && estrella >= 40);
  await movil.tap('.channels >> text=Canal Dos');
  check('móvil: tocando un canal se ve encima de la lista', (await plays(movil))
    && await movil.evaluate(() => document.querySelector('.player').getBoundingClientRect().bottom <= document.querySelector('aside').getBoundingClientRect().top + 1));
  const fuente = await movil.locator('aside input[type=search]').evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
  check('móvil: los cuadros de texto no hacen que el móvil amplíe la página al escribir', fuente >= 16);
  if (process.env.CAPTURAS) await movil.screenshot({ path: `${process.env.CAPTURAS}/movil-lista.png` });
  await movil.tap('header >> text=← Inicio');
  await movil.tap('.home-search');
  await movil.fill('.buscar input[type=search]', 'prueba');
  await movil.waitForSelector('.buscar-grupo');
  check('móvil: el buscador también cabe a lo ancho', await sinDesbordar());
  const mini = await movil.evaluate(() => {
    const caja = document.querySelector('.app.mini').getBoundingClientRect();
    return {
      nombre: document.querySelector('.mini-name').getBoundingClientRect().width,
      botones: [...document.querySelectorAll('.mini-bar button')].map((b) => {
        const r = b.getBoundingClientRect();
        return r.width >= 40 && r.height >= 40 && r.right <= caja.right + 1 && !!b.getAttribute('aria-label')
          && b.querySelector('svg').getBoundingClientRect().width > 0 && b.querySelector('span').offsetWidth === 0;
      }),
    };
  });
  check('móvil: el mini reproductor lleva iconos que se tocan bien y deja sitio al nombre del canal',
    mini.nombre >= 70 && mini.botones.length === 2 && mini.botones.every(Boolean));
  if (process.env.CAPTURAS) await movil.screenshot({ path: `${process.env.CAPTURAS}/movil-mini.png` });
  await movilCtx.close();
  const tableta = await open(XTREAM, { width: 1024, height: 768 }, { hasTouch: true, isMobile: true });
  await entrar(tableta);
  check('tableta: en horizontal, vídeo y lista lado a lado sin salirse',
    await tableta.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1
      && document.querySelector('aside').getBoundingClientRect().left > document.querySelector('.player').getBoundingClientRect().left));
  if (process.env.CAPTURAS) await tableta.screenshot({ path: `${process.env.CAPTURAS}/tableta.png` });
  await tableta.close();

  // --- Proveedor: servidor, usuario y contraseña se cambian desde la app ---
  await admin.fill('input[type=search]', '');
  await admin.waitForFunction(() => document.querySelectorAll('.channels li').length === 3);
  await admin.click('header >> text=Enlace');
  await admin.waitForFunction(() => document.querySelector('dialog input[name=host]')?.value === 'http://127.0.0.1:4010');
  const ajustes = await (await admin.request.get(`${XTREAM}/api/settings/source`)).text();
  check('ajustes del proveedor: muestra servidor y usuario pero nunca la contraseña', /"user":"u"/.test(ajustes) && !/"pass"\s*:/.test(ajustes)
    && (await admin.inputValue('dialog input[name=pass]')) === '');
  await admin.fill('dialog input[name=pass]', 'mala');
  await admin.click('dialog button[type=submit]');
  check('ajustes del proveedor: con una contraseña incorrecta avisa y no cambia nada', await admin.waitForSelector('dialog .error').then(() => true, () => false)
    && (await admin.locator('.channels li').count()) === 3);
  await admin.selectOption('dialog select', 'm3u');
  await admin.fill('dialog input[name=m3u]', 'http://127.0.0.1:4010/list.m3u');
  await admin.click('dialog button[type=submit]');
  await admin.waitForSelector('dialog .notice >> text=Guardado');
  await admin.click('dialog >> text=Cerrar');
  check('ajustes del proveedor: al cambiar a una lista M3U se cargan sus canales', await admin.waitForFunction(() =>
    [...document.querySelectorAll('.channels .name')].map((e) => e.textContent).join() === 'Canal HLS,Canal TS', null, { timeout: 5000 }).then(() => true, () => false));
  await admin.click('header >> text=Enlace');
  await admin.waitForSelector('dialog input[name=m3u][placeholder^=Guardada]');
  await admin.selectOption('dialog select', 'xtream');
  await admin.fill('dialog input[name=host]', 'http://127.0.0.1:4010/');
  await admin.fill('dialog input[name=user]', 'u');
  await admin.fill('dialog input[name=pass]', 'p');
  await admin.click('dialog button[type=submit]');
  await admin.waitForSelector('dialog .notice >> text=Guardado');
  await admin.click('dialog >> text=Cerrar');
  await admin.waitForFunction(() => document.querySelectorAll('.channels li').length === 3);
  await admin.click('text=Canal Uno HD');
  check('ajustes del proveedor: vuelta a servidor con usuario y contraseña, y se ve', await plays(admin));

  const libre = await open(M3U);
  await libre.click('.home-tile >> text=Enlace');
  check('enlace: si la app no tiene contraseña de administrador lo explica y no deja cambiarlo',
    await libre.waitForSelector('dialog >> text=necesita una contraseña de administrador').then(() => true, () => false)
    && (await libre.locator('dialog input').count()) === 0);
  await libre.click('dialog >> text=Cerrar');
  check('novedades: si la lista no dice cuándo se añadió cada cosa (M3U), no salen filas de novedades',
    (await libre.locator('.home-novedades').count()) === 0);
  await entrar(libre);
  await libre.click('text=Canal TS');
  check('reproduce MPEG-TS (fuente M3U)', await plays(libre));
  await libre.click('.sections >> text=Películas');
  await libre.click('.cats >> text=Cine');
  await libre.waitForFunction(() => document.querySelector('.channels li .name')?.textContent === 'Película M3U');
  await libre.click('.sections >> text=Series');
  await libre.click('.cats >> text=Series');
  await libre.waitForFunction(() => document.querySelector('.channels li .name')?.textContent === 'Serie M3U');
  await libre.click('text=Serie M3U');
  check('ficha: con una lista M3U, que no trae datos, la ficha lo dice y deja verla igual',
    await libre.waitForSelector('dialog.ficha >> text=no da sinopsis', { timeout: 5000 }).then(() => true, () => false));
  await libre.click('dialog.ficha .ficha-ver');
  await libre.waitForSelector('.episodes li');
  check('lista M3U: separa películas y agrupa los capítulos de una serie',
    (await libre.locator('.episodes li .name').allTextContents()).join() === 'Capítulo 1,Capítulo 2');

  // --- Cambio rápido de canal en el ordenador: al pasar varios seguidos solo se abre el último ---
  const zapping = await open(M3U);
  await entrar(zapping);
  await zapping.click('text=Canal HLS');
  await plays(zapping);
  let aperturas = 0;
  zapping.on('request', (r) => r.url().includes('/api/stream/') && aperturas++);
  for (let i = 0; i < 3; i++) { await zapping.keyboard.press('PageDown'); await zapping.waitForTimeout(100); }
  await zapping.waitForTimeout(1500);
  check('ordenador: AvPág cambia de canal y, al pasar varios seguidos, solo abre el último', aperturas === 1
    && (await zapping.textContent('.channels li.active .name')) === 'Canal TS');
  await zapping.close();

  // --- Directo largo: tiene que seguir viéndose pasado el minuto ---
  // El canal TS del proveedor falso corta la conexión cada 20 s y el HLS abre una sesión
  // nueva cada vez que se pide su lista. Se dejan reproduciendo mientras corren las demás pruebas.
  const directoHls = await open(M3U);
  let sesiones = 0;
  directoHls.on('request', (r) => r.url().includes('/api/stream/') && sesiones++);
  await entrar(directoHls);
  await directoHls.click('text=Canal HLS');
  const directoTs = await open(M3U);
  await entrar(directoTs);
  await directoTs.click('text=Canal TS');
  const avisoReconexion = directoTs.waitForSelector('.player-msg >> text=Volviendo a conectar', { timeout: 40000 }).then(() => true, () => false);
  const directoDesde = Date.now();

  // --- App instalable (PWA) ---
  const manifestUrl = await libre.getAttribute('link[rel=manifest]', 'href');
  const mres = await libre.request.get(new URL(manifestUrl, M3U).href);
  const man = await mres.json().catch(() => ({}));
  const iconos = await Promise.all((man.icons || []).map(async (i) => {
    const r = await libre.request.get(new URL(i.src, M3U).href);
    return r.ok() && r.headers()['content-type'] === 'image/png' ? i.sizes : '';
  }));
  check('instalable: manifiesto con nombre, modo app e iconos de 192 y 512',
    /manifest\+json/.test(mres.headers()['content-type']) && man.name && man.display === 'standalone' &&
    man.start_url === '/' && iconos.includes('192x192') && iconos.includes('512x512') &&
    (man.icons || []).some((i) => i.purpose === 'maskable'));
  const logo = await libre.request.get(new URL('/iconos/logo.svg', M3U).href);
  check('logo: el dibujo de la app se sirve y se ve en la cabecera',
    logo.ok() && /svg/.test(logo.headers()['content-type'] || '') &&
    (await libre.$eval('header .brand-logo', (i) => i.complete && i.naturalWidth > 0).catch(() => false)));
  const swListo = await libre.evaluate(() => Promise.race([
    navigator.serviceWorker.ready.then((r) => Boolean(r.active)),
    new Promise((ok) => setTimeout(() => ok(false), 10000)),
  ]));
  await libre.reload();
  await entrar(libre);
  const controlada = await libre.evaluate(() => Boolean(navigator.serviceWorker.controller));
  await libre.click('.channels >> text=Canal HLS');
  check('instalable: el service worker se activa y los canales siguen viéndose', swListo && controlada && (await plays(libre)));
  await libre.evaluate(() => {
    const e = new Event('beforeinstallprompt', { cancelable: true });
    e.prompt = () => { window.__instalada = true; return Promise.resolve(); };
    e.userChoice = Promise.resolve({ outcome: 'accepted' });
    window.dispatchEvent(e);
  });
  const boton = await libre.waitForSelector('header >> text=Instalar app', { timeout: 3000 }).then(() => true, () => false);
  if (boton) await libre.click('header >> text=Instalar app');
  check('instalable: aparece el botón «Instalar app» y abre el aviso del navegador',
    boton && (await libre.evaluate(() => window.__instalada === true)) && (await libre.locator('header >> text=Instalar app').count()) === 0);

  // --- Smart TV: navegador de tele, solo con las teclas del mando ---
  const TV_UA = 'Mozilla/5.0 (SMART-TV; Linux; Tizen 5.0) AppleWebKit/537.36 (KHTML, like Gecko) Version/5.0 TV Safari/537.36';
  const tvCtx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, userAgent: TV_UA });
  const tv = await tvCtx.newPage();
  tv.on('pageerror', (e) => errors.push(String(e)));
  await tv.goto(M3U);
  await tv.waitForSelector('.home-tile');
  const focused = () => tv.evaluate(() => {
    const el = document.activeElement;
    // El programa de la guía que se ve debajo del nombre no cuenta.
    const copy = el.cloneNode(true);
    copy.querySelectorAll('.prog').forEach((p) => p.remove());
    // Solo la primera clase: los recuadros del inicio llevan otra con su color.
    return `${el.className.split(' ')[0] || el.tagName.toLowerCase()}:${(copy.textContent || el.placeholder || '').trim()}`;
  });
  const watching = () => tv.evaluate(() => document.querySelector('.app').classList.contains('watching'));
  const press = async (key) => { await tv.keyboard.press(key); await tv.waitForTimeout(150); };

  check('tele: se activa sola y en el inicio enfoca «TV en directo»', (await tv.evaluate(() => document.documentElement.classList.contains('tv')))
    && (await focused()).startsWith('home-tile:TV en directo'));
  if (process.env.CAPTURAS) await tv.screenshot({ path: `${process.env.CAPTURAS}/tele-inicio.png` });
  await press('ArrowRight');
  const inicioDerecha = await focused();
  await press('ArrowLeft');
  await press('Enter');
  await tv.waitForSelector('.channels li');
  await tv.waitForTimeout(200);
  check('tele: en el inicio las flechas pasan de un recuadro a otro y OK entra en TV en directo',
    inicioDerecha.startsWith('home-tile:Series') && (await focused()) === 'channel:Canal HLS');
  await press('ArrowDown');
  check('tele: flecha abajo pasa al canal siguiente', (await focused()) === 'channel:Canal TS');
  check('tele: la lista muestra el programa de ahora (guía comprimida de la M3U)', /Telediario/.test(await tv.evaluate(() => document.activeElement.textContent)));
  if (process.env.CAPTURAS) await tv.screenshot({ path: `${process.env.CAPTURAS}/tele-lista.png` });
  await press('Enter');
  check('tele: OK en un canal lo pone en pequeño al lado de la lista, con el foco en él',
    !(await watching()) && (await plays(tv)) && (await focused()) === 'channel:Canal TS' && (await tv.locator('.channels li').first().isVisible()));
  await press('Enter');
  check('tele: OK otra vez en el mismo canal lo pone a pantalla completa', (await watching()) && (await plays(tv)));
  const osd = await tv.textContent('.osd');
  check('tele: al ver un canal se ve qué echan ahora y después', /Ahora.*Telediario/.test(osd) && /Después.*El tiempo/.test(osd));
  await press('ArrowUp');
  check('tele: flecha arriba cambia de canal viendo la tele', (await tv.textContent('.osd strong')) === 'Canal HLS' && (await plays(tv)));
  if (process.env.CAPTURAS) await tv.screenshot({ path: `${process.env.CAPTURAS}/tele-viendo.png` });
  // Se deja que el cambio de canal se complete (se abre al dejar de pulsar).
  await tv.waitForTimeout(800);
  await press('PageDown');
  check('tele: la tecla de canal + / - también cambia', (await tv.textContent('.osd strong')) === 'Canal TS');
  await tv.waitForTimeout(900);
  const ayudaAnterior = await tv.textContent('.osd');
  const osdAhora = () => tv.textContent('.osd strong', { timeout: 3000 }).catch(async () => `sin rótulo (${await tv.getAttribute('.app', 'class')})`);
  await press('ArrowLeft');
  const alAnterior = await osdAhora();
  await tv.waitForTimeout(300);
  await press('ArrowLeft');
  const deVuelta = await osdAhora();
  if (alAnterior !== 'Canal HLS' || deVuelta !== 'Canal TS') console.log('canal anterior:', JSON.stringify([ayudaAnterior, alAnterior, deVuelta]));
  check('canal anterior: viendo la tele, ◀ salta al canal de antes y otra vez ◀ vuelve',
    /◀ volver a Canal HLS/.test(ayudaAnterior) && alAnterior === 'Canal HLS' && deVuelta === 'Canal TS'
    && (await watching()) && (await plays(tv)));
  await press('Enter');
  check('tele: OK vuelve a la lista con el foco en el canal actual', !(await watching()) && (await focused()) === 'channel:Canal TS');
  await press('ArrowRight');
  await press('Enter');
  check('tele: flecha derecha y OK marcan favorito', (await tv.locator('.fav.on').count()) === 1);
  await press('ArrowLeft');
  await press('ArrowLeft');
  check('tele: flecha izquierda desde la lista va a pantalla completa', await watching());
  const numeroEnLista = await tv.getAttribute('.channels li:first-child .num', 'data-n');
  await press('1');
  const tecleado = await tv.textContent('.zap-box strong').catch(() => '');
  await tv.waitForTimeout(2300);
  check('tele: escribiendo el número de un canal se cambia a ese canal', numeroEnLista === '1' && tecleado === '1'
    && (await tv.textContent('.osd strong')) === 'Canal HLS');
  await press('9');
  check('tele: avisa si no hay ningún canal con ese número',
    await tv.waitForSelector('.zap-box >> text=No hay ningún canal con el número 9', { timeout: 5000 }).then(() => true, () => false));
  await press('2');
  await tv.waitForTimeout(2300);
  await press('Escape');
  check('tele: "atrás" vuelve a la lista', !(await watching()));
  check('tele: al volver, el canal sigue en pequeño y es el marcado en la lista',
    (await plays(tv)) && (await focused()) === `channel:${await tv.textContent('.channels li.active .name')}`);
  await press('Enter');
  await tv.keyboard.down('Escape');
  await tv.keyboard.down('Escape');
  await tv.keyboard.down('Escape');
  await tv.keyboard.up('Escape');
  await tv.waitForTimeout(200);
  check('tele: dejar pulsado "atrás" en un canal vuelve a la lista, no al inicio',
    !(await watching()) && (await tv.locator('.home-tile').count()) === 0 && (await tv.locator('.channels li').first().isVisible()));
  await press('ArrowUp'); await press('ArrowUp');
  const enGrupos = (await focused()).startsWith('filtro-cat');
  await press('ArrowUp'); await press('ArrowUp');
  const onTab = (await focused()).startsWith('tab');
  await press('ArrowUp');
  check('tele: se llega con las flechas a categorías, buscador, secciones y botones de arriba', enGrupos && onTab && (await focused()).startsWith('ghost:'));

  await tv.focus('header >> text=Guía');
  await press('Enter');
  await tv.waitForSelector('dialog.guide .prog-row');
  await press('ArrowUp');
  const enGuia = await focused();
  if (process.env.CAPTURAS) await tv.screenshot({ path: `${process.env.CAPTURAS}/tele-guia.png` });
  await press('Escape');
  check('tele: la guía del canal se abre y se recorre con el mando', enGuia.startsWith('prog-row') && (await tv.locator('dialog[open]').count()) === 0);

  // Películas y series con el mando.
  const pressUntil = async (key, want, max = 10) => {
    for (let i = 0; i < max && !(await focused()).startsWith(want); i++) await press(key);
    return (await focused()).startsWith(want);
  };
  await pressUntil('ArrowDown', 'tab');
  const toMovies = await pressUntil('ArrowRight', 'tab:Películas', 3);
  await press('Enter');
  await tv.waitForSelector('.cats');
  if (process.env.CAPTURAS) await tv.screenshot({ path: `${process.env.CAPTURAS}/tele-categorias.png` });
  const toCat = await pressUntil('ArrowDown', 'channel:Cine');
  await press('Enter');
  await tv.waitForFunction(() => document.querySelector('.channels li .name')?.textContent === 'Película M3U');
  check('tele: se llega a Películas y a una categoría con las flechas', toMovies && toCat && (await pressUntil('ArrowDown', 'channel:Película M3U')));
  await press('Enter');
  await tv.waitForSelector('dialog.ficha[open]');
  await tv.waitForTimeout(200);
  const fichaFoco = await focused();
  await press('ArrowRight');
  const fichaDerecha = await focused();
  await press('ArrowLeft');
  check('tele: OK en una película abre su ficha con el foco en «Ver» y las flechas pasan por sus botones',
    fichaFoco.startsWith('ficha-ver') && fichaDerecha.startsWith('ghost'));
  // «Idioma» en la ficha con el mando: se abre, la voz elegida tiene el foco y ▶ OK cambia a otra.
  const aIdiomaFicha = await pressUntil('ArrowRight', 'ghost:🗣 Idioma', 4);
  await press('Enter');
  await tv.waitForFunction(() => !document.querySelector('.ficha-pistas .ficha-cargando') || !/Mirando/.test(document.querySelector('.ficha-pistas').textContent), null, { timeout: 15000 }).catch(() => {});
  await tv.waitForTimeout(200);
  const vozFoco = await focused();
  const aIngles = await pressUntil('ArrowRight', 'ghost:Inglés', 4);
  await press('Enter');
  const vozFicha = await tv.evaluate(() => localStorage.getItem('iptv.voz'));
  const etiqueta = await tv.textContent('dialog.ficha .ficha-idioma');
  check('tele: en la ficha, «Idioma» se abre con el mando y deja elegir la voz (Español, Inglés)',
    aIdiomaFicha && vozFoco.startsWith('ghost:Español') && aIngles && vozFicha === 'en' && /Idioma: Inglés/.test(etiqueta));
  // Se deja como estaba para el resto de la prueba.
  await pressUntil('ArrowLeft', 'ghost:Español', 4);
  await press('Enter');
  await tv.evaluate(() => document.querySelector('dialog.ficha .ficha-ver').focus());
  if (process.env.CAPTURAS) await tv.screenshot({ path: `${process.env.CAPTURAS}/tele-ficha.png` });
  await press('Enter');
  const okMovie = (await watching()) && (await plays(tv));
  const before = await tv.evaluate(() => document.querySelector('video').currentTime);
  await press('ArrowRight');
  const after = await tv.evaluate(() => document.querySelector('video').currentTime);
  check('tele: OK pone la película y ▶ adelanta 10 segundos', okMovie && after - before > 8);
  check('tele: al poner la película se ven la barra de progreso y cómo sacar las opciones',
    (await tv.locator('.vod-panel .vp-bar').count()) === 1 && /OK pausa y más opciones/.test(await tv.textContent('.vod-panel')));
  await press('Enter');
  const paused = await tv.evaluate(() => document.querySelector('video').paused);
  const botones = await tv.locator('.vod-panel .vp-botones button').allTextContents();
  const enPausa = (await focused()).startsWith('vp-play');
  if (process.env.CAPTURAS) await tv.screenshot({ path: `${process.env.CAPTURAS}/tele-controles.png` });
  await press('Enter');
  check('tele: OK pausa la película y enseña los controles (pausa, idioma, subtítulos, ajustes) con el foco en «Seguir»',
    paused && enPausa && botones.join('|').includes('Idioma') && botones.join('|').includes('Subtítulos') && botones.join('|').includes('Ajustes'));
  check('tele: OK en «Pausa/Seguir» reanuda la película', !(await tv.evaluate(() => document.querySelector('video').paused)));
  check('tele: el rótulo de la película dice qué voz se oye', /Voz: Español/.test(await tv.textContent('.osd')));
  const vozTele = tv.waitForRequest((r) => /audio=1&t=\d+$/.test(r.url()), { timeout: 10000 }).then(() => true, () => false);
  const aIdioma = await pressUntil('ArrowRight', 'vp-voz', 5);
  await press('Enter');
  const opcionesVoz = await tv.locator('.vod-panel .vp-opcion').allTextContents();
  await press('ArrowRight');
  await press('Enter');
  check('tele: con las flechas se llega a «Idioma», OK enseña las voces y OK en otra la cambia sin dejar de verla',
    opcionesVoz.join('|') === 'Español|Inglés' &&
    aIdioma && (await vozTele) && /Voz: Inglés/.test(await tv.textContent('.osd')) && (await watching()) && (await plays(tv)));
  const antesSalto = await tv.evaluate(() => document.querySelector('.osd .time').textContent);
  await press('Escape');
  check('tele: «atrás» esconde los botones sin salir de la película', (await tv.locator('.vod-panel .vp-botones').count()) === 0 && (await watching()));
  await press('ArrowLeft');
  const trasSalto = await tv.evaluate(() => document.querySelector('.osd .time').textContent);
  const segs = (s) => { const m = /(\d+):(\d+)/.exec(s || ''); return m ? Number(m[1]) * 60 + Number(m[2]) : -1; };
  const pideSalto = await tv.waitForRequest((r) => /audio=1&t=\d+$/.test(r.url()), { timeout: 5000 }).then(() => true, () => false);
  check('tele: con la voz cambiada ◀ también retrocede', pideSalto && segs(antesSalto) - segs(trasSalto) >= 8 && (await plays(tv)));
  check('tele: el rótulo dice que no hay subtítulos', /Subtítulos: no/.test(await tv.textContent('.osd')));
  const subsTele = tv.waitForRequest((r) => /audio=1&t=\d+&sub=0&k=/.test(r.url()), { timeout: 10000 }).then(() => true, () => false);
  await press('ArrowDown');
  const aSubs = await pressUntil('ArrowRight', 'vp-subs', 3);
  await press('Enter');
  await press('ArrowRight');
  await press('Enter');
  check('tele: ▼ abre los controles en «Idioma» y al lado «Subtítulos» deja elegir los de español sin dejar de verla',
    aSubs && (await subsTele) && /Subtítulos: Español/.test(await tv.textContent('.osd')) && (await watching()) && (await plays(tv)));
  if (process.env.CAPTURAS) await tv.screenshot({ path: `${process.env.CAPTURAS}/tele-subtitulos.png` });
  await press('Enter');
  await press('ArrowLeft');
  await press('Enter');
  check('tele: en «Subtítulos» se puede volver a «Sin subtítulos»', /Subtítulos: no/.test(await tv.textContent('.osd')) && (await watching()));
  await pressUntil('ArrowRight', 'vp-ajustes', 3);
  await press('Enter');
  const ajustesAbiertos = await tv.waitForSelector('dialog.ajustes[open]', { timeout: 3000 }).then(() => true, () => false);
  await press('Escape');
  check('tele: «Ajustes» abre los ajustes desde la película y «atrás» vuelve a ella',
    ajustesAbiertos && (await tv.locator('dialog[open]').count()) === 0 && (await watching()));
  // Teles cuyo mando mueve una flecha por la pantalla (Hisense VIDAA): todo con el puntero.
  await tv.mouse.move(960, 300);
  await tv.mouse.move(980, 320);
  const conPuntero = await tv.waitForSelector('.vod-panel .vp-botones', { timeout: 3000 }).then(() => true, () => false);
  const vozPuntero = tv.waitForRequest((r) => /\/api\/stream\/[^?]+$/.test(r.url()) || /audio=0/.test(r.url()), { timeout: 10000 }).then(() => true, () => false);
  if (conPuntero) await tv.click('.vod-panel .vp-voz');
  const opciones = await tv.locator('.vod-panel .vp-opcion').count();
  if (opciones) await tv.click('.vod-panel .vp-opcion >> text=Español');
  check('puntero: al mover la flecha del mando salen los controles y la voz se elige con un clic',
    conPuntero && opciones === 2 && /Voz: Español/.test(await tv.textContent('.osd')) && (await vozPuntero) && (await plays(tv)));
  const barra = await tv.locator('.vod-panel .vp-barra').boundingBox();
  if (barra) await tv.mouse.click(barra.x + barra.width * 0.6, barra.y + barra.height / 2);
  await tv.waitForTimeout(1200);
  const enBarra = await tv.evaluate(() => document.querySelector('.osd .time').textContent);
  check('puntero: un clic en la barra de progreso salta a ese punto de la película', segs(enBarra) >= 15 && segs(enBarra) <= 22);
  await tv.click('.vod-panel .vp-play');
  const pausaClic = await tv.evaluate(() => document.querySelector('video').paused);
  await tv.click('.vod-panel .vp-play');
  check('puntero: el botón de pausa funciona con un clic', pausaClic && !(await tv.evaluate(() => document.querySelector('video').paused)));
  check('puntero: los botones son grandes para verlos desde el sofá',
    (await tv.evaluate(() => document.querySelector('.vod-panel .vp-play').getBoundingClientRect().height)) >= 50);
  if (process.env.CAPTURAS) await tv.screenshot({ path: `${process.env.CAPTURAS}/tele-puntero.png` });
  await tv.click('.vod-panel .vp-volver');
  await tv.waitForTimeout(300);
  check('tele: "Volver" vuelve a la lista de películas', !(await watching()) && (await focused()) === 'channel:Película M3U');
  await press('Escape');
  await tv.waitForSelector('.cats');
  await tv.waitForTimeout(200);
  check('tele: "atrás" vuelve a las categorías con el foco en la de antes', (await focused()).startsWith('channel:Cine'));
  await pressUntil('ArrowUp', 'tab');
  await pressUntil('ArrowRight', 'tab:Series');
  await press('Enter');
  await tv.waitForSelector('.cats');
  await pressUntil('ArrowDown', 'channel:Series');
  await press('Enter');
  await tv.waitForFunction(() => document.querySelector('.channels li .name')?.textContent === 'Serie M3U');
  await pressUntil('ArrowDown', 'channel:Serie M3U');
  await press('Enter');
  await tv.waitForSelector('dialog.ficha[open]');
  await press('Enter');
  await tv.waitForSelector('.episodes li');
  await tv.waitForTimeout(200);
  check('tele: OK en una serie abre sus capítulos con el foco en el primero', (await focused()) === 'channel:1Capítulo 1');
  if (process.env.CAPTURAS) await tv.screenshot({ path: `${process.env.CAPTURAS}/tele-series.png` });
  await press('Enter');
  check('tele: OK reproduce el capítulo', (await watching()) && (await plays(tv)));
  // Con el mando: ▶ adelanta 10 s cada vez hasta el final del capítulo (dura 30 s).
  const toEndTv = async () => { for (let i = 0; i < 4; i++) await press('ArrowRight'); };
  await toEndTv();
  await tv.waitForSelector('.upnext', { timeout: 10000 });
  if (process.env.CAPTURAS) await tv.screenshot({ path: `${process.env.CAPTURAS}/tele-siguiente.png` });
  await press('Escape');
  check('tele: "atrás" cancela el siguiente capítulo sin salir del vídeo', (await tv.locator('.upnext').count()) === 0 && (await watching()));
  await toEndTv();
  await tv.waitForSelector('.upnext', { timeout: 10000 });
  await press('Enter');
  check('tele: OK pone ya el siguiente capítulo', (await tv.textContent('header .now')).includes('Capítulo 2') && (await plays(tv)));
  await press('Escape');
  await press('Escape');
  check('tele: "atrás" desde los capítulos vuelve a la lista de series',
    !(await watching()) && (await tv.locator('.episodes').count()) === 0);
  await press('Escape');
  await press('Escape');
  check('tele: "atrás" desde las categorías vuelve al inicio, con el foco en un recuadro',
    (await tv.locator('.home-tile').count()) === 4 && (await focused()).startsWith('home-tile:'));

  // Buscador con el mando: ▲ desde los recuadros, escribir, ▼ a los resultados y OK.
  await press('ArrowUp');
  const volverTele = await focused();
  if (!volverTele.startsWith('home-search')) await press('ArrowLeft');
  check('tele: en el inicio ▲ lleva al buscador y a «Volver a» el último canal',
    /^home-(search|volver):/.test(volverTele) && (await focused()).startsWith('home-search')
    && (await tv.locator('.home-volver').count()) === 1);
  await press('Enter');
  await tv.waitForSelector('.buscar input[type=search]');
  await tv.keyboard.type('ts');
  await tv.waitForSelector('.buscar-grupo .channel');
  if (process.env.CAPTURAS) await tv.screenshot({ path: `${process.env.CAPTURAS}/tele-buscar.png` });
  await press('ArrowDown');
  const enResultado = await focused();
  await press('Enter');
  check('tele: el buscador se maneja con el mando y OK pone el canal a pantalla completa',
    enResultado === 'channel:Canal TS' && (await tv.waitForSelector('.app.watching', { timeout: 5000 }).then(() => true, () => false)) && (await plays(tv)));
  // Del vídeo a la lista, de ella al grupo de canales y de ahí al inicio.
  await press('Escape');
  await press('Escape');
  await press('Escape');
  await tv.waitForSelector('.home-tile');
  await tv.waitForTimeout(200);
  // Se vino por el buscador: el foco sigue en él. Lo siguiente empieza en el primer recuadro.
  check('tele: al volver del buscador, el foco del inicio sigue en el buscador', (await focused()).startsWith('home-search'));
  await tv.focus('.home-tile-live');
  const aFila = await pressUntil('ArrowDown', 'home-card', 4);
  check('tele: ▼ desde los recuadros llega a «Seguir viendo» con el último canal', aFila && (await focused()).includes('Canal TS'));
  if (process.env.CAPTURAS) await tv.screenshot({ path: `${process.env.CAPTURAS}/tele-inicio-recientes.png` });

  // La versión para navegadores antiguos también tiene que arrancar.
  const old = await tvCtx.newPage();
  old.on('pageerror', (e) => errors.push(`antiguo: ${e}`));
  await old.route(M3U + '/', async (route) => {
    const res = await route.fetch();
    const html = (await res.text())
      .replace(/<script type="module"[^>]*>[\s\S]*?<\/script>/g, '')
      .replace(/<link rel="modulepreload"[^>]*>/g, '')
      .replace(/ nomodule/g, '');
    await route.fulfill({ response: res, body: html });
  });
  await old.goto(M3U + '/');
  await old.waitForSelector('.home-tile', { timeout: 10000 }).catch(() => {});
  await old.click('.home-tile >> text=TV en directo').catch(() => {});
  check('tele: la versión para navegadores antiguos abre el inicio y carga la lista', await old.waitForSelector('.channels li', { timeout: 10000 }).then(() => true, () => false));

  // --- Idioma: la app siempre en español, sin selector; voz en español si el canal trae varias ---
  await tvCtx.close();
  const idioma = await open(M3U, undefined, { serviceWorkers: 'block' });
  // Un aparato que eligió inglés con la versión anterior vuelve a verla en español.
  await idioma.evaluate(() => localStorage.setItem('iptv.lang', 'en'));
  await idioma.reload();
  await entrar(idioma);
  check('idioma: la app está en español, sin selector de idioma del menú ni botón «Actualizar lista»',
    (await idioma.getAttribute('html', 'lang')) === 'es' && (await idioma.locator('select.lang').count()) === 0
    && (await idioma.locator('header >> text=Actualizar lista').count()) === 0);
  // El canal HLS se sustituye por un vídeo con audio en inglés (el de por defecto) y en español.
  const PROVEEDOR = 'http://127.0.0.1:4010';
  const pistas = [];
  idioma.on('request', (r) => { const m = /\/multiaudio\/p(en|es)\.m3u8/.exec(r.url()); if (m) pistas.push(m[1]); });
  await idioma.route(`${M3U}/api/stream/**`, async (route) => {
    const res = await route.fetch({ url: `${PROVEEDOR}/multiaudio/master.m3u8` });
    const body = (await res.text()).replace(/URI="/g, 'URI="/multiaudio/').replace(/^p0\.m3u8$/m, '/multiaudio/p0.m3u8')
      // Con unos subtítulos que el canal marca «por defecto»: no se han pedido, así que no deben salir.
      .replace(/^#EXT-X-STREAM-INF:/m, '#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="subs",NAME="English",LANGUAGE="en",DEFAULT=YES,AUTOSELECT=YES,URI="/multiaudio/subs.m3u8"\n#EXT-X-STREAM-INF:SUBTITLES="subs",');
    await route.fulfill({ response: res, body });
  });
  await idioma.route(`${M3U}/multiaudio/**`, async (route) =>
    route.fulfill({ response: await route.fetch({ url: route.request().url().replace(M3U, PROVEEDOR) }) }));
  await idioma.route(`${M3U}/multiaudio/subs.*`, (route) =>
    route.fulfill(route.request().url().endsWith('.vtt')
      ? { contentType: 'text/vtt', body: 'WEBVTT\n\n00:00:00.000 --> 00:00:30.000\nNo pedido\n' }
      : { contentType: 'application/vnd.apple.mpegurl', body: '#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:30\n#EXT-X-PLAYLIST-TYPE:VOD\n#EXTINF:30,\n/multiaudio/subs.vtt\n#EXT-X-ENDLIST\n' }));
  await idioma.click('text=Canal HLS');
  check('voces: si un canal trae audio en varios idiomas, se escoge el español', (await plays(idioma)) && pistas.includes('es'));
  await idioma.waitForTimeout(1000);
  const textos = await idioma.evaluate(() => Array.from(document.querySelector('video').textTracks).map((x) => x.mode));
  check('subtítulos: sin haberlos elegido, no salen los que el vídeo marca «por defecto»', textos.length > 0 && !textos.includes('showing'));
  const vozDirecto = await idioma.waitForSelector('.vod-opts select.voice', { timeout: 5000 }).then(() => true, () => false);
  pistas.length = 0;
  if (vozDirecto) await idioma.selectOption('.vod-opts select.voice', { index: 0 });
  check('voces: en un canal en directo con varios idiomas se puede cambiar la voz',
    vozDirecto && (await idioma.locator('.vod-opts select.voice option').count()) === 2
    && (await idioma.waitForFunction(() => true).then(() => idioma.waitForTimeout(1500)).then(() => pistas.includes('en'))));
  // En modo tele (mando): ▶ cambia la voz del canal.
  await idioma.evaluate(() => localStorage.setItem('iptv.tv', '1'));
  await idioma.reload();
  await idioma.waitForSelector('.home-tile');
  await idioma.keyboard.press('Enter');
  await idioma.waitForSelector('.channels li');
  await idioma.waitForTimeout(300);
  await idioma.keyboard.press('Enter');
  await plays(idioma);
  await idioma.waitForTimeout(500);
  const vozAntes = await idioma.evaluate(() => (document.querySelector('.osd') || {}).textContent || '');
  pistas.length = 0;
  await idioma.keyboard.press('ArrowRight');
  await idioma.waitForTimeout(1500);
  const vozDespues = await idioma.evaluate(() => (document.querySelector('.osd') || {}).textContent || '');
  // Antes se eligió inglés (se recuerda): ▶ pasa a español.
  if (!/Voz: Inglés/.test(vozAntes) || !/Voz: Español/.test(vozDespues)) console.log('voz en la tele:', JSON.stringify([vozAntes, vozDespues, pistas]));
  check('tele: viendo un canal con varios idiomas, ▶ cambia la voz y el rótulo lo dice',
    /Voz: Inglés/.test(vozAntes) && /▶ cambiar voz/.test(vozAntes) && /Voz: Español/.test(vozDespues) && pistas.includes('es')
    && (await idioma.evaluate(() => document.querySelector('.app').classList.contains('watching'))));
  await idioma.close();

  // --- Ver en la tele: se elige en el móvil y lo pone la tele (las dos con el mismo enlace) ---
  const VIDAA_UA = 'Mozilla/5.0 (Linux; VIDAA 7.0; Hisense SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/94.0 Safari/537.36';
  const sala = await open(M3U, { width: 1280, height: 720 }, { userAgent: VIDAA_UA });
  await sala.evaluate(() => localStorage.setItem('iptv.tv', '1'));
  await sala.reload();
  await sala.waitForSelector('.home-tile');
  const mandoMovil = await open(M3U, { width: 390, height: 844 }, { isMobile: true, hasTouch: true });
  await entrar(mandoMovil);
  // Puede que aún salga alguna tele de otra prueba (se olvidan a los 15 s): entonces es una lista.
  const conectaSala = async (p) => {
    await p.click('header .ver-tele-btn');
    await p.waitForSelector('.barra-tele, dialog.ver-tele[open]');
    if (await p.locator('dialog.ver-tele[open]').count()) await p.click('dialog.ver-tele .ver-tele-opcion >> text=Tele Hisense');
    return p.waitForSelector('.barra-tele >> text=Tele Hisense', { timeout: 5000 }).then(() => true, () => false);
  };
  const abreMando = async (p) => {
    if (!(await p.locator('dialog.mando-tele[open]').count())) await p.click('.barra-tele-abrir');
    await p.waitForSelector('dialog.mando-tele[open]');
  };
  await mandoMovil.waitForTimeout(1000);
  check('ver en la tele: el móvil se conecta a la tele abierta y abajo sale la barra con su nombre', await conectaSala(mandoMovil));
  check('ver en la tele: conectarse sin nada puesto no manda nada a la tele, y la lista dice que lo que se toque va allí',
    (await sala.locator('video').count()) === 0 && /Lo que toques se verá en «Tele Hisense»/.test(await mandoMovil.textContent('aside')));
  await mandoMovil.click('.channels >> text=Canal TS');
  const enSala = await sala.waitForFunction(() => {
    const now = document.querySelector('header .now');
    return document.querySelector('.app.watching') && now && /Canal TS/.test(now.textContent);
  }, null, { timeout: 10000 }).then(() => true, () => false);
  check('ver en la tele: al elegir un canal en el móvil, la tele lo pone a pantalla completa', enSala && (await plays(sala)));
  check('ver en la tele: el móvil no lo reproduce (una sola conexión) y dice dónde se ve',
    (await mandoMovil.locator('video').count()) === 0
    && await mandoMovil.waitForSelector('.barra-tele >> text=Se está viendo en «Tele Hisense»', { timeout: 8000 }).then(() => true, () => false));
  await mandoMovil.click('.channels >> text=Canal HLS');
  check('ver en la tele: lo siguiente que se elige también va a la tele',
    await sala.waitForFunction(() => /Canal HLS/.test((document.querySelector('header .now') || {}).textContent || ''), null, { timeout: 10000 }).then(() => true, () => false));
  // El móvil hace de mando.
  const salaVe = (fn, arg) => sala.waitForFunction(fn, arg, { timeout: 10000 }).then(() => true, () => false);
  await plays(sala);
  await abreMando(mandoMovil);
  await mandoMovil.click('.mando-pausa');
  const pausada = await salaVe(() => document.querySelector('video').paused);
  await mandoMovil.click('.mando-pausa');
  check('mando: el móvil pausa la tele y la vuelve a poner en marcha', pausada && (await salaVe(() => !document.querySelector('video').paused)));
  await mandoMovil.click('.mando-canal-mas');
  check('mando: «Canal +» en el móvil cambia el canal de la tele',
    await salaVe(() => /Canal TS/.test((document.querySelector('header .now') || {}).textContent || '')));
  // Volver al inicio, buscar o recargar no suelta la tele, y desde allí también se cambia.
  await mandoMovil.click('dialog.mando-tele .close');
  await mandoMovil.click('header button >> text=Inicio');
  await mandoMovil.waitForSelector('.home-tile');
  check('ver en la tele: en el inicio sigue la barra de la tele, y la tele no se entera',
    /Canal TS/.test(await mandoMovil.textContent('.barra-tele')) && !(await sala.evaluate(() => document.querySelector('video').paused)));
  if (process.env.CAPTURAS) await mandoMovil.screenshot({ path: `${process.env.CAPTURAS}/barra-inicio.png` });
  await mandoMovil.click('.home-card >> text=Canal HLS');
  check('ver en la tele: lo que se toca en el inicio cambia la tele sin salir del inicio',
    (await salaVe(() => /Canal HLS/.test((document.querySelector('header .now') || {}).textContent || '')))
    && (await mandoMovil.locator('.home-tile').count()) > 0 && (await mandoMovil.locator('video').count()) === 0);
  await mandoMovil.reload();
  check('ver en la tele: al volver a abrir la app se recupera la tele con lo que está viendo',
    await mandoMovil.waitForSelector('.barra-tele >> text=Canal HLS', { timeout: 8000 }).then(() => true, () => false));
  // Alguien quita el vídeo con el mando de la tele.
  await sala.evaluate(() => [...document.querySelectorAll('header button')].find((x) => /Inicio/.test(x.textContent)).click());
  await sala.waitForSelector('.mini-cerrar', { state: 'attached' });
  await sala.evaluate(() => document.querySelector('.mini-cerrar').click());
  const loDice = await mandoMovil.waitForSelector('.barra-tele >> text=Ya no se ve en «Tele Hisense»', { timeout: 8000 }).then(() => true, () => false);
  await abreMando(mandoMovil);
  await mandoMovil.waitForSelector('.mando-poner', { timeout: 8000 }).catch(() => {});
  await mandoMovil.click('.mando-poner');
  check('mando: si la tele deja de verlo, el móvil lo dice y «Ponerlo otra vez» lo devuelve a la tele', loDice && await plays(sala));
  await mandoMovil.waitForSelector('dialog.mando-tele .mando-pausa', { timeout: 8000 }).catch(() => {});
  await mandoMovil.click('.mando-aqui');
  check('mando: «Verlo aquí» para la tele, la suelta y lo sigue el móvil',
    (await salaVe(() => !document.querySelector('video'))) && (await plays(mandoMovil)) && (await mandoMovil.locator('.barra-tele').count()) === 0);
  // Lo que se está viendo en el móvil pasa a la tele, y «Parar la tele» la suelta.
  await conectaSala(mandoMovil);
  check('ver en la tele: al conectarse viendo algo en el móvil, eso mismo pasa a la tele',
    (await plays(sala)) && (await mandoMovil.locator('video').count()) === 0);
  await abreMando(mandoMovil);
  await mandoMovil.waitForSelector('dialog.mando-tele .mando-pausa', { timeout: 8000 }).catch(() => {});
  await mandoMovil.click('.mando-parar');
  check('mando: «Parar la tele» quita el vídeo de la tele y la barra del móvil',
    (await salaVe(() => !document.querySelector('video') && document.querySelector('.home-tile'))) && (await mandoMovil.locator('.barra-tele').count()) === 0);
  // La tele se deja viendo un canal para lo que viene después.
  await conectaSala(mandoMovil);
  await mandoMovil.click('.channels >> text=Canal HLS');
  await plays(sala);
  const malo = await mandoMovil.evaluate(async () => {
    const r = await fetch('/api/mando?tele=abcdefgh', { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ media: { id: '1', name: 'x', kind: 'file', src: 'http://otra-web.example/v.mp4', live: false } }) });
    return r.status;
  });
  check('ver en la tele: no se puede mandar a la tele una dirección de fuera de la app', malo === 400);
  // También desde la ficha de una película: «📺 Ver en «Tele Hisense»» la pone en la tele.
  const salaPelis = await open(XTREAM, { width: 1280, height: 720 }, { userAgent: VIDAA_UA });
  await salaPelis.evaluate(() => localStorage.setItem('iptv.tv', '1'));
  await salaPelis.reload();
  await salaPelis.waitForSelector('.home-tile');
  const movilPelis = await open(XTREAM, { width: 390, height: 844 }, { isMobile: true, hasTouch: true });
  await entrar(movilPelis, 'Películas');
  await movilPelis.click('.cats >> text=Cine español');
  await movilPelis.click('.channels >> text=Película de Prueba');
  const botonFicha = await movilPelis.waitForFunction(() => {
    const b = [...document.querySelectorAll('dialog.ficha[open] .ficha-tele')].find((x) => /Ver en «Tele Hisense»/.test(x.textContent));
    const botones = [...document.querySelectorAll('dialog.ficha[open] .ficha-botones button')].map((x) => x.className);
    // Va justo después de «Ver», antes de «Ver más tarde».
    return b && botones.indexOf(b.className) === botones.findIndex((c) => /ficha-ver/.test(c)) + 1;
  }, null, { timeout: 15000 }).then(() => true, () => false);
  check('ver en la tele: la ficha de una película ofrece verla en la tele, tras «Ver»', botonFicha);
  // Idioma elegido en la ficha del móvil: viaja con la película a la tele.
  await movilPelis.click('dialog.ficha[open] .ficha-idioma');
  const vocesFicha = await movilPelis.waitForFunction(() => {
    const v = [...document.querySelectorAll('dialog.ficha[open] .ficha-voz')].map((x) => x.textContent.trim());
    const s = [...document.querySelectorAll('dialog.ficha[open] .ficha-sub')].map((x) => x.textContent.trim());
    return v.join('|') === 'Español|Inglés' && s.join('|') === 'No|Español|Inglés' && v.join('|');
  }, null, { timeout: 15000 }).then(() => true, () => false);
  check('ficha: «Idioma» enseña las voces y subtítulos que trae la película', vocesFicha);
  await movilPelis.click('dialog.ficha[open] .ficha-voz >> text=Inglés');
  await movilPelis.click('dialog.ficha[open] .ficha-sub >> text=Español');
  if (botonFicha) await movilPelis.click('dialog.ficha[open] .ficha-tele >> text=Tele Hisense');
  const peliEnSala = await salaPelis.waitForFunction(() => {
    const now = document.querySelector('header .now');
    return document.querySelector('.app.watching') && now && /Película de Prueba/.test(now.textContent);
  }, null, { timeout: 10000 }).then(() => true, () => false);
  check('ver en la tele: desde la ficha, la tele pone la película y el móvil no la reproduce',
    peliEnSala && (await plays(salaPelis)) && (await movilPelis.locator('dialog.ficha[open]').count()) === 0
    && (await movilPelis.locator('video').count()) === 0
    && await movilPelis.waitForSelector('.barra-tele >> text=Se está viendo en «Tele Hisense»', { timeout: 8000 }).then(() => true, () => false));
  const idiomaSala = await salaPelis.evaluate(() => [localStorage.getItem('iptv.voz'), localStorage.getItem('iptv.subtitulos')].join('|'));
  const vozSala = await salaPelis.waitForFunction(() => /Inglés/.test((document.querySelector('.vod-panel') || {}).textContent || ''), null, { timeout: 8000 }).then(() => true, () => false);
  check('ver en la tele: el idioma elegido en la ficha del móvil (voz en inglés, subtítulos en español) es el que pone la tele',
    idiomaSala === 'en|es' && vozSala);
  // Por dónde va: de la tele al móvil y del móvil a la tele.
  await abreMando(movilPelis);
  await movilPelis.waitForSelector('.mando-barra', { timeout: 8000 });
  // La película dura 30 s: se vuelve casi al principio con la barra, para que no se acabe mientras.
  await movilPelis.fill('.mando-barra input', '2');
  const haVuelto = await salaPelis.waitForFunction(() => {
    const p = JSON.parse(localStorage.getItem('iptv.progress') || '{}');
    const t = Object.keys(p).map((k) => p[k].t);
    return t.length > 0 && Math.max(...t) < 10;
  }, null, { timeout: 12000 }).then(() => true, () => false);
  check('mando: la barra del móvil lleva la película de la tele a ese punto', haVuelto);
  await movilPelis.waitForTimeout(1600);
  const ibaPor = await movilPelis.evaluate(() => Number(document.querySelector('.mando-barra input').value));
  await movilPelis.click('.mando-adelante');
  const enSegundos = (texto) => (texto || '').split(':').reduce((a, n) => a * 60 + Number(n), 0);
  const salaEn = () => salaPelis.evaluate(() => {
    const p = JSON.parse(localStorage.getItem('iptv.progress') || '{}');
    return Math.max(0, ...Object.keys(p).map((k) => p[k].t));
  });
  await salaPelis.waitForFunction((n) => {
    const p = JSON.parse(localStorage.getItem('iptv.progress') || '{}');
    return Object.keys(p).some((k) => p[k].t >= n + 10);
  }, ibaPor, { timeout: 12000 }).catch(() => {});
  const adelantada = await salaEn();
  check('mando: «+10 s» en el móvil adelanta la película de la tele', adelantada >= ibaPor + 10);
  if (process.env.CAPTURAS) await movilPelis.screenshot({ path: `${process.env.CAPTURAS}/mando-movil.png` });
  await movilPelis.click('.mando-aqui');
  await plays(movilPelis);
  const enMovilVa = enSegundos((await movilPelis.textContent('.vod-time')).split('/')[0].trim());
  check('mando: «Verlo aquí» sigue la película en el móvil por donde iba la tele', enMovilVa >= ibaPor + 9);
  // La tele olvida por dónde iba: lo que cuenta es lo que diga el móvil.
  await salaPelis.evaluate(() => localStorage.setItem('iptv.progress', '{}'));
  await conectaSala(movilPelis);
  await salaPelis.waitForSelector('.app.watching', { timeout: 10000 }).catch(() => {});
  await salaPelis.waitForTimeout(1500);
  check('ver en la tele: la película sigue en la tele por donde iba en el móvil', (await salaEn()) >= ibaPor + 9);
  await movilPelis.close();
  await salaPelis.close();
  await mandoMovil.close();
  // La tele con puntero viendo un canal: al mover la flecha salen botones para cambiar de canal y volver.
  await sala.mouse.move(600, 300);
  await sala.mouse.move(620, 320);
  const panelDirecto = await sala.waitForSelector('.live-panel', { timeout: 3000 }).then(() => true, () => false);
  const canalAntes = await sala.textContent('header .now');
  if (panelDirecto) await sala.click('.live-panel .vp-canal-mas');
  const cambiaCanal = await sala.waitForFunction((a) => document.querySelector('header .now').textContent !== a, canalAntes, { timeout: 5000 }).then(() => true, () => false);
  if (panelDirecto) await sala.click('.live-panel .vp-volver');
  check('puntero: viendo un canal, al mover la flecha salen botones para cambiar de canal y volver a la lista',
    panelDirecto && cambiaCanal && !(await sala.evaluate(() => document.querySelector('.app').classList.contains('watching'))));
  // Con el puntero, lo que queda debajo de la flecha se marca igual que con las flechas.
  const segundo = await sala.locator('.channels li .channel').nth(1).boundingBox();
  await sala.mouse.move(segundo.x + 20, segundo.y + segundo.height / 2);
  await sala.mouse.move(segundo.x + 30, segundo.y + segundo.height / 2);
  check('puntero: lo que se señala con la flecha del mando queda marcado como con el foco',
    await sala.evaluate(() => document.activeElement === document.querySelectorAll('.channels li .channel')[1]));
  // Al dejar la flecha cerca del borde de una lista larga, la lista se mueve sola.
  await sala.evaluate(() => {
    const caja = document.createElement('div');
    caja.id = 'lista-larga';
    caja.style.cssText = 'position:fixed;left:0;top:0;width:400px;height:300px;overflow-y:auto;z-index:99;background:#000';
    caja.innerHTML = '<div style="height:3000px"></div>';
    document.body.appendChild(caja);
  });
  await sala.mouse.move(200, 150);
  await sala.mouse.move(200, 296);
  await sala.waitForTimeout(600);
  const bajada = await sala.evaluate(() => document.getElementById('lista-larga').scrollTop);
  await sala.mouse.move(700, 400);
  await sala.evaluate(() => document.getElementById('lista-larga').remove());
  check('puntero: al acercar la flecha al borde de abajo de una lista, la lista baja sola', bajada > 50);
  // Tecla Atrás de las Hisense (la de borrar, código 8): de la lista al grupo de canales y de ahí al inicio.
  await sala.keyboard.press('Backspace');
  await sala.keyboard.press('Backspace');
  check('mando Hisense: la tecla Atrás (código 8) vuelve al inicio',
    await sala.waitForSelector('.home-tile', { timeout: 3000 }).then(() => true, () => false));
  // Botón atrás del navegador de la tele: hace lo mismo que Atrás en la app, sin salir de ella.
  await entrar(sala);
  await sala.click('.channels li .channel');
  await sala.waitForTimeout(400);
  await sala.click('.player');
  await sala.waitForTimeout(800);
  const viendoAntes = await sala.evaluate(() => document.querySelector('.app.watching') !== null);
  await sala.evaluate(() => history.back());
  await sala.waitForTimeout(500);
  const trasAtras = await sala.evaluate(() => ({ url: location.href, viendo: document.querySelector('.app.watching') !== null, lista: document.querySelectorAll('.channels li').length }));
  check('navegador de la tele: el botón «atrás» deja de ver el canal sin salir de la app',
    viendoAntes && !trasAtras.viendo && trasAtras.lista > 0 && trasAtras.url.indexOf(M3U) === 0);
  if (!(viendoAntes && !trasAtras.viendo)) console.log('  atrás:', viendoAntes, JSON.stringify(trasAtras));
  await sala.close();
  const entrada = await open(XTREAM);
  await entrada.waitForSelector('.home-tile');
  check('idioma: la pantalla de inicio no tiene selector de idioma',
    (await entrada.locator('select').count()) === 0 && (await entrada.locator('.home-tile').count()) === 4);
  await entrada.close();

  // ¿Se está viendo? Si justo coincide con un corte del proveedor falso (cada 20 s), se le da
  // tiempo a reconectar: lo que importa es que vuelva solo, sin quedarse en un error.
  const avanza = async (page) => {
    const now = () => page.evaluate(() => document.querySelector('video').currentTime);
    for (let i = 0; i < 20; i++) {
      const t0 = await now();
      await page.waitForTimeout(1000);
      if ((await page.locator('.player-msg.error').count()) > 0) return false;
      if ((await now()) > t0) return true;
    }
    return false;
  };
  const sesionesProveedor = async () => Number(await (await fetch('http://127.0.0.1:4010/sesiones')).text());
  const antes = await sesionesProveedor();
  const otro = await open(M3U);
  await entrar(otro);
  await otro.click('text=Canal HLS');
  check('directo HLS: otro dispositivo en el mismo canal reutiliza la sesión con el proveedor', await plays(otro)
    && (await sesionesProveedor()) === antes);
  await otro.close();
  await directoTs.waitForTimeout(Math.max(0, 70000 - (Date.now() - directoDesde)));
  check('directo MPEG-TS: si el proveedor corta o se congela, se reconecta solo y sigue pasado el minuto', await avanza(directoTs));
  check('directo: mientras reconecta avisa de que se ha cortado la señal', await avisoReconexion);
  check('directo HLS: sigue viéndose pasado el minuto', await avanza(directoHls));
  check('directo HLS: no abre una conexión nueva con el proveedor cada vez que refresca', sesiones === 1);


  // --- App de Fire TV: sin servidor, habla con el proveedor desde el propio aparato ---
  // Se simula la app de Android: el puente IPTVNativo y las descargas por /nativo/get.
  const zlib = require('zlib');
  const tele = await (await browser.newContext({ viewport: { width: 1280, height: 720 }, serviceWorkers: 'block' })).newPage();
  tele.on('pageerror', (e) => errors.push(String(e)));
  await tele.addInitScript(() => {
    window.__reproducido = [];
    window.__actualizar = 0;
    window.IPTVNativo = {
      reproducir: (json) => window.__reproducido.push(JSON.parse(json)),
      actualizacion: () => JSON.stringify({ estado: 'disponible', version: '1.99' }),
      actualizar: () => { window.__actualizar++; },
      version: () => '1.42',
      buscarActualizacion: () => { window.__buscar = (window.__buscar || 0) + 1; window.iptvActualizacion(JSON.stringify({ estado: 'buscando' })); },
      guardarCopia: (nombre, texto) => { window.__copia = texto; return JSON.stringify({ donde: `la carpeta Descargas (${nombre})` }); },
      leerCopia: () => JSON.stringify(window.__copia ? { texto: window.__copia } : { error: 'no-encontrada' }),
      estadoCompartir: () => JSON.stringify(window.__compartir),
      compartir: (si) => { Object.assign(window.__compartir, { pedido: si, activo: si }); return JSON.stringify(window.__compartir); },
      nuevoPin: () => { window.__compartir.pin = '7302'; return JSON.stringify(window.__compartir); },
    };
    window.__compartir = { pedido: false, activo: false, direccion: 'http://192.168.1.50:8080', pin: '4821', error: '' };
    // La contraseña de verdad no está en el repositorio: la prueba entra con otra.
    window.__IPTV_ACCESO__ = { salt: 'salprueba', hash: 'e6144bb8d7f8bcaa0c7e79f8389261942efa9677b7cd6ab9ba1a1a419478f171', vueltas: 1000 };
  });
  const alServidor = [];
  tele.on('request', (r) => { if (/\/api\//.test(r.url())) alServidor.push(r.url()); });
  // Descargas al proveedor que hace la app de Android (/nativo/get): aquí las hace la prueba.
  const descargaNativa = async (route) => {
    const u = new URL(route.request().url()).searchParams.get('u');
    try {
      const res = await fetch(u);
      let body = Buffer.from(await res.arrayBuffer());
      if (body[0] === 0x1f && body[1] === 0x8b) body = zlib.gunzipSync(body);
      await route.fulfill({ status: res.status, body, headers: { 'content-type': res.headers.get('content-type') || 'application/octet-stream' } });
    } catch {
      await route.fulfill({ status: 502, body: '', headers: { 'x-nativo': 'sin-conexion' } });
    }
  };
  await tele.route('**/nativo/get?**', descargaNativa);
  await tele.goto(M3U);
  await tele.waitForSelector('.acceso input[name=usuario]');
  check('logo: la pantalla de acceso muestra el logo',
    await tele.waitForFunction(() => { const i = document.querySelector('.acceso-logo'); return i && i.complete && i.naturalWidth > 0; },
      null, { timeout: 5000 }).then(() => true, () => false));
  check('app Fire TV: al abrirla pide usuario y contraseña antes de enseñar nada',
    (await tele.locator('.home-tile').count()) === 0
    && await tele.evaluate(() => document.activeElement && document.activeElement.getAttribute('name') === 'usuario'));
  const entrarApp = async (usuario, clave) => {
    await tele.fill('.acceso input[name=usuario]', usuario);
    await tele.fill('.acceso input[name=clave]', clave);
    await tele.click('.acceso button[type=submit]');
  };
  await entrarApp('prueba', 'mala');
  check('app Fire TV: con una contraseña equivocada no entra y lo explica',
    await tele.waitForSelector('.acceso .error', { timeout: 5000 }).then(() => true, () => false)
    && (await tele.locator('.home-tile').count()) === 0);
  await entrarApp('Prueba', 'clave-de-prueba');
  await tele.waitForSelector('.bienvenida');
  await tele.reload();
  check('app Fire TV: con la contraseña buena entra y el aparato lo recuerda',
    await tele.waitForSelector('.bienvenida', { timeout: 5000 }).then(() => true, () => false)
    && (await tele.locator('.acceso').count()) === 0);
  check('app Fire TV: si hay una versión nueva lo avisa en el inicio',
    /versión nueva de la app \(1\.99\)/.test(await tele.textContent('.update-note')));
  await tele.click('.update-note button');
  await tele.evaluate(() => window.iptvActualizacion(JSON.stringify({ estado: 'descargando' })));
  check('app Fire TV: «Actualizar ahora» descarga la versión nueva y dice qué está pasando',
    (await tele.evaluate(() => window.__actualizar)) === 1
    && await tele.waitForSelector('.update-note >> text=/Descargando/', { timeout: 5000 }).then(() => true, () => false));
  await tele.evaluate(() => window.iptvActualizacion(JSON.stringify({ estado: 'error', mensaje: 'No se ha podido descargar la versión nueva.' })));
  check('app Fire TV: si falla la actualización lo explica y deja reintentar',
    await tele.waitForSelector('.update-note button >> text=Reintentar', { timeout: 5000 }).then(() => true, () => false));
  check('app Fire TV: la de Downloader no enseña nada de Premium', (await tele.locator('.premium-btn').count()) === 0);
  check('app Fire TV: abre en el inicio y en modo tele', await tele.evaluate(() => document.documentElement.classList.contains('tv')));
  check('app Fire TV: sin proveedor guardado, explica cómo añadirlo y con OK se empieza',
    /Añade tu lista para empezar/.test(await tele.textContent('.bienvenida')) && (await tele.locator('.home-tile').count()) === 0);
  await tele.focus('.bienvenida-boton');
  await tele.keyboard.press('Enter');
  check('app Fire TV: «Añadir tu lista» enseña directamente los datos del proveedor, sin contraseña de administrador',
    await tele.waitForSelector('dialog input[name=host]', { timeout: 5000 }).then(() => true, () => false)
    && (await tele.locator('dialog input[name=password], .enlace-login').count()) === 0);
  await tele.fill('dialog input[name=host]', 'http://127.0.0.1:4010');
  await tele.fill('dialog input[name=user]', 'u');
  await tele.fill('dialog input[name=pass]', 'malo');
  await tele.click('dialog button[type=submit]');
  check('app Fire TV: con datos malos avisa y no los guarda',
    await tele.waitForSelector('dialog .error', { timeout: 10000 }).then(() => true, () => false)
    && (await tele.evaluate(() => localStorage.getItem('iptv.fuente'))) === null);
  await tele.fill('dialog input[name=pass]', 'p');
  await tele.click('dialog button[type=submit]');
  check('app Fire TV: guarda el proveedor en el propio aparato tras comprobarlo',
    await tele.waitForSelector('.home-tile', { timeout: 10000 }).then(() => true, () => false)
    && (await tele.locator('dialog[open]').count()) === 0
    && JSON.parse(await tele.evaluate(() => localStorage.getItem('iptv.fuente'))).user === 'u');
  await tele.click('.home-tile >> text=TV en directo');
  await tele.waitForSelector('.channels li');
  check('app Fire TV: carga los canales directamente del proveedor', (await tele.locator('.channels li').count()) === 3);
  check('app Fire TV: la guía de programación también funciona', /Gran Premio/.test(await progOf(tele, 'Canal Uno HD')));
  if (DORMIR) await tele.click('header button.sueno');
  await tele.click('text=Canal Uno HD');
  const enDirecto = await tele.waitForFunction(() => window.__reproducido[0], null, { timeout: 5000 }).then((h) => h.jsonValue(), () => null);
  check('app Fire TV: el canal se abre en el reproductor de Android con la lista para cambiar de canal',
    Boolean(enDirecto && enDirecto.live && enDirecto.items.length === 3
      && /\/live\/u\/p\/\d+\.ts$/.test(enDirecto.items[enDirecto.start].url) && enDirecto.items[enDirecto.start].name === 'Canal Uno HD'));
  check('app Fire TV: mientras tanto la página no reproduce nada', (await tele.locator('video').count()) === 0);
  check('app Fire TV: si el directo no arranca, el reproductor tiene el mismo canal en HLS para probar',
    /\/live\/u\/p\/\d+\.m3u8$/.test(enDirecto.items[enDirecto.start].alt || ''));
  check('app Fire TV: el reproductor de Android recibe la voz y los subtítulos preferidos',
    enDirecto.voz === 'es' && enDirecto.subtitulos === '');
  if (DORMIR) check('app Fire TV: el temporizador para dormir también para el reproductor de Android',
    enDirecto.apagarEn > Date.now() + 25 * 60000 && enDirecto.apagarEn < Date.now() + 31 * 60000);
  else check('app Fire TV: sin el botón «Dormir» el reproductor de Android no recibe temporizador', !enDirecto.apagarEn);
  const otroCanal = enDirecto.items.find((x) => x.name === 'Canal Dos');
  await tele.evaluate((id) => window.iptvNativoCerrado(JSON.stringify({ last: id, progress: [] })), otroCanal.id);
  check('app Fire TV: al volver del reproductor se queda en el canal al que se cambió con el mando',
    await tele.waitForFunction(() => /Canal Dos/.test(document.querySelector('header .now')?.textContent || '') && !document.querySelector('.app.watching'), null, { timeout: 5000 }).then(() => true, () => false));
  if (DORMIR) {
    await tele.evaluate(() => window.iptvNativoCerrado(JSON.stringify({ last: '', progress: [], temporizador: 'cancelado' })));
    check('app Fire TV: si se sigue viendo durante el aviso, el temporizador se quita',
      await tele.waitForFunction(() => document.querySelector('header button.sueno')?.textContent === 'Dormir', null, { timeout: 5000 }).then(() => true, () => false));
  }
  await tele.click('.sections >> text=Series');
  await tele.click('.cats >> text=Dramas');
  await tele.click('text=Serie de Prueba');
  await tele.click('dialog.ficha .ficha-ver');
  await tele.waitForSelector('.episodes li');
  await tele.click('text=El comienzo');
  const capitulo = await tele.waitForFunction(() => window.__reproducido[1], null, { timeout: 5000 }).then((h) => h.jsonValue(), () => null);
  check('app Fire TV: un capítulo se abre con los siguientes detrás, para que sigan solos',
    Boolean(capitulo && !capitulo.live && capitulo.items.length === 3 && capitulo.start === 0 && /\/series\/u\/p\//.test(capitulo.items[0].url)));
  await tele.evaluate((c) => window.iptvNativoCerrado(JSON.stringify({ last: c.items[1].id, progress: [
    { id: c.items[0].id, t: 600, d: 600, done: true }, { id: c.items[1].id, t: 42, d: 600, done: false }] })), capitulo);
  check('app Fire TV: al volver se apunta por dónde iba cada capítulo',
    await tele.waitForFunction((ids) => {
      const p = JSON.parse(localStorage.getItem('iptv.progress') || '{}');
      return p[ids[0]]?.done === true && p[ids[1]]?.t === 42;
    }, [capitulo.items[0].id, capitulo.items[1].id], { timeout: 5000 }).then(() => true, () => false));
  check('app Fire TV: "atrás" fuera del inicio lo gestiona la página',
    (await tele.evaluate(() => window.iptvAtras())) === true);
  await tele.click('header >> text=← Inicio');
  check('app Fire TV: "atrás" en el inicio deja salir de la app', (await tele.evaluate(() => window.iptvAtras())) === false);
  await tele.evaluate(() => localStorage.setItem('iptv.perfiles', JSON.stringify([
    { id: 'principal', nombre: 'Principal', color: 0 }, { id: 'pninos', nombre: 'Niños', color: 2 }])));
  await tele.click('.home header button:text-is("Salir")');
  check('app Fire TV: «Salir» vuelve a pedir usuario y contraseña',
    await tele.waitForSelector('.acceso input[name=usuario]', { timeout: 5000 }).then(() => true, () => false));
  await entrarApp('Prueba', 'clave-de-prueba');
  check('app Fire TV: con varios perfiles, tras entrar pregunta quién va a ver, con el foco en el primero',
    await tele.waitForSelector('.perfiles .perfil-card', { timeout: 5000 }).then(() => true, () => false)
    && await tele.evaluate(() => document.activeElement && document.activeElement.classList.contains('perfil-card')));
  await tele.keyboard.press('ArrowRight');
  await tele.keyboard.press('Enter');
  check('app Fire TV: el perfil se elige con el mando', await tele.waitForSelector('.perfil-btn >> text=Niños', { timeout: 5000 }).then(() => true, () => false));
  check('app Fire TV: no pide nada al servidor', alServidor.length === 0);
  await tele.click('header >> text=Ajustes');
  await tele.click('dialog.ajustes .buscar-version');
  const versionVista = await tele.textContent('dialog.ajustes .version-app');
  await tele.evaluate(() => window.iptvActualizacion(JSON.stringify({ estado: 'al-dia' })));
  const alDiaVisto = await tele.waitForSelector('.version-app >> text=Ya tienes la última versión', { timeout: 5000 }).then(() => true, () => false);
  await tele.evaluate(() => window.iptvActualizacion(JSON.stringify({ estado: 'sin-respuesta' })));
  const sinRespuesta = await tele.waitForSelector('.version-app >> text=/No se ha podido mirar/', { timeout: 5000 }).then(() => true, () => false);
  await tele.evaluate(() => window.iptvActualizacion(JSON.stringify({ estado: 'disponible', version: '1.99' })));
  await tele.click('.version-app button:text-is("Actualizar ahora")');
  check('app Fire TV: en Ajustes se ve la versión instalada y se puede buscar otra; siempre dice qué ha pasado',
    /1\.42/.test(versionVista) && /Buscando/.test(versionVista) && alDiaVisto && sinRespuesta
    && (await tele.evaluate(() => window.__buscar)) === 1 && (await tele.evaluate(() => window.__actualizar)) >= 1);
  await tele.click('dialog.ajustes .copia-recuperar');
  check('app Fire TV: sin copia en Descargas lo dice y deja elegir el archivo a mano',
    await tele.waitForSelector('dialog.ajustes .error >> text=/carpeta Descargas/', { timeout: 5000 }).then(() => true, () => false)
    && /Elegir archivo/.test(await tele.textContent('dialog.ajustes .copia-recuperar')));
  await tele.click('dialog.ajustes .copia-guardar');
  const copiaApp = JSON.parse((await tele.evaluate(() => window.__copia)) || '{}');
  check('app Fire TV: la copia se guarda en Descargas con el enlace del proveedor, y avisa de que lleva la contraseña',
    Boolean(copiaApp.datos && JSON.parse(copiaApp.datos['iptv.fuente'] || '{}').user === 'u')
    && await tele.waitForSelector('dialog.ajustes .notice >> text=/Descargas.*no la compartas/', { timeout: 5000 }).then(() => true, () => false)
    && (await tele.locator('dialog.ajustes .copia-aviso').count()) === 1);
  await tele.click('dialog.ajustes >> text=Cerrar');

  // «Compartir en la wifi»: la app enseña la dirección, el PIN y un QR para abrirla desde otro aparato.
  await tele.click('.home header .compartir-btn');
  await tele.waitForSelector('dialog.compartir');
  check('compartir en la wifi: se abre desde el inicio con el foco en el interruptor',
    await tele.evaluate(() => document.activeElement && document.activeElement.classList.contains('compartir-boton'))
    && (await tele.locator('dialog.compartir .compartir-direccion').count()) === 0);
  check('compartir en la wifi: avisa de que cada vídeo usa una conexión de la cuenta del proveedor',
    /usa una conexión de tu cuenta del proveedor/.test(await tele.textContent('dialog.compartir')));
  await tele.keyboard.press('Enter');
  check('compartir en la wifi: al encenderlo enseña la dirección, el PIN y el código QR',
    await tele.waitForSelector('dialog.compartir .compartir-direccion >> text=http://192.168.1.50:8080', { timeout: 5000 }).then(() => true, () => false)
    && (await tele.textContent('dialog.compartir .compartir-pin')) === '4821'
    && ((await tele.getAttribute('dialog.compartir svg.compartir-qr path', 'd')) || '').length > 100);
  await tele.click('dialog.compartir >> text=Cambiar el PIN');
  check('compartir en la wifi: se puede cambiar el PIN',
    await tele.waitForSelector('dialog.compartir .compartir-pin >> text=7302', { timeout: 5000 }).then(() => true, () => false));
  if (process.env.CAPTURAS) await tele.screenshot({ path: `${process.env.CAPTURAS}/compartir.png` });
  await tele.click('dialog.compartir >> text=Cerrar');
  check('compartir en la wifi: el inicio recuerda que está compartiendo y dónde',
    /192\.168\.1\.50:8080 · PIN 7302/.test(await tele.textContent('.compartir-nota')));
  await tele.close();

  // --- La pantallita de la app de Fire TV: el canal en pequeño lo pone Android encima de la página ---
  // Con una lista larga, para llegar con ▲▼ también a los canales que no caben en la primera página.
  const larga = await (await browser.newContext({ viewport: { width: 1280, height: 720 }, serviceWorkers: 'block' })).newPage();
  larga.on('pageerror', (e) => errors.push(String(e)));
  await larga.addInitScript(() => {
    window.__reproducido = [];
    window.__pantallita = [];
    window.__sitio = [];
    window.IPTVNativo = {
      reproducir: (json) => window.__reproducido.push(JSON.parse(json)),
      actualizacion: () => '', actualizar: () => {}, esTele: () => true, tienda: () => true,
      pantallita: (json) => window.__pantallita.push(json ? JSON.parse(json) : null),
      sitioPantallita: (json) => window.__sitio.push(JSON.parse(json)),
    };
    if (!localStorage.getItem('iptv.fuente')) localStorage.setItem('iptv.fuente', JSON.stringify({ kind: 'xtream', host: 'http://127.0.0.1:4010', user: 'u', pass: 'p', m3u: '' }));
  });
  await larga.route('**/nativo/get?**', (route) => {
    const u = new URL(route.request().url()).searchParams.get('u');
    if (!/action=get_live_streams/.test(u)) return descargaNativa(route);
    const canales = [];
    for (let i = 1; i <= 1500; i++) canales.push({ num: i, stream_id: 5000 + i, name: `Largo ${i}`, stream_icon: '', category_id: i <= 1200 ? '1' : '2' });
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(canales) });
  });
  await larga.goto(M3U);
  await larga.click('.home-tile >> text=TV en directo');
  await larga.waitForSelector('.channels li');
  const tocaLarga = async (key) => { await larga.keyboard.press(key); await larga.waitForTimeout(300); };
  const estado = () => larga.evaluate(() => ({
    pantallita: window.__pantallita[window.__pantallita.length - 1], sitio: window.__sitio[window.__sitio.length - 1],
    abiertos: window.__reproducido.length, foco: document.activeElement.querySelector('.name')?.textContent,
    activo: document.querySelector('.channels li.active .name')?.textContent, inicio: document.querySelectorAll('.home-tile').length,
    categoria: document.querySelector('.cat-fila .filtro-cat strong')?.textContent, clase: document.activeElement.className,
  }));
  await larga.focus('.channels .channel');
  await tocaLarga('ArrowDown');
  await tocaLarga('Enter');
  const chica = await estado();
  check('app Fire TV: elegir un canal lo pone en la pantallita, al lado de la lista, sin abrir la pantalla completa',
    chica.abiertos === 0 && chica.pantallita && chica.pantallita.name === 'Largo 2' && /5002\.ts$/.test(chica.pantallita.url)
    && chica.sitio && !chica.sitio.tapada && chica.sitio.w > 0.3 && chica.sitio.x + chica.sitio.w < 0.75 && chica.foco === 'Largo 2');
  if (process.env.CAPTURAS) await larga.screenshot({ path: `${process.env.CAPTURAS}/pantallita.png` });
  await tocaLarga('ArrowDown');
  await tocaLarga('Enter');
  const otra = await estado();
  check('app Fire TV: con uno en la pantallita se puede elegir otro', otra.abiertos === 0 && otra.pantallita.name === 'Largo 3');
  await larga.click('header >> text=Guía');
  await larga.waitForSelector('dialog.guide');
  await larga.waitForTimeout(500);
  const conGuia = (await estado()).sitio.tapada;
  await larga.click('dialog.guide >> text=Cerrar');
  await larga.waitForTimeout(500);
  check('app Fire TV: la pantallita se quita de en medio al abrir la guía y vuelve al cerrarla', conGuia && !(await estado()).sitio.tapada);
  await larga.focus('.channels li.active .channel');
  await tocaLarga('Enter');
  const grande = await larga.waitForFunction(() => window.__reproducido[0], null, { timeout: 5000 }).then((h) => h.jsonValue(), () => null);
  check('app Fire TV: OK otra vez lo abre a pantalla completa con los canales de alrededor, y la pantallita se la lleva él',
    Boolean(grande && grande.items[grande.start].name === 'Largo 3' && grande.items[grande.start + 1].name === 'Largo 4' && grande.items[grande.start - 1].name === 'Largo 2')
    && (await estado()).pantallita !== null);
  await larga.evaluate((id) => window.iptvNativoCerrado(JSON.stringify({ last: id, progress: [] })), grande.items.find((x) => x.name === 'Largo 140').id);
  await larga.waitForTimeout(600);
  const vuelta = await estado();
  check('app Fire TV: "atrás" vuelve a la lista con el último canal marcado y en la pantallita, aunque esté muy abajo',
    vuelta.inicio === 0 && vuelta.foco === 'Largo 140' && vuelta.activo === 'Largo 140' && vuelta.pantallita.name === 'Largo 140' && vuelta.categoria === 'Todos');
  if (vuelta.foco !== 'Largo 140') console.log('  vuelta:', JSON.stringify(vuelta));
  // Con ◀ se va a la pantallita desde cualquier canal, aunque quede más abajo que ella.
  await tocaLarga('ArrowUp');
  await tocaLarga('ArrowLeft');
  const enChica = await estado();
  if (process.env.CAPTURAS) await larga.screenshot({ path: `${process.env.CAPTURAS}/pantallita-elegida.png` });
  await tocaLarga('ArrowRight');
  const deRegreso = await estado();
  await tocaLarga('ArrowLeft');
  await tocaLarga('Enter');
  const desdeChica = await larga.waitForFunction(() => window.__reproducido[1], null, { timeout: 5000 }).then((h) => h.jsonValue(), () => null);
  check('app Fire TV: ◀ va a la pantallita, ▶ vuelve al canal en el que se estaba y OK la abre en grande',
    enChica.clase === 'pantallita-boton' && enChica.abiertos === 1 && deRegreso.foco === 'Largo 139'
    && Boolean(desdeChica && desdeChica.items[desdeChica.start].name === 'Largo 140'));
  await larga.evaluate((id) => window.iptvNativoCerrado(JSON.stringify({ last: id, progress: [] })), desdeChica.items[desdeChica.start].id);
  await larga.waitForTimeout(600);
  await larga.evaluate(() => window.iptvAtras());
  await larga.waitForTimeout(300);
  const enGrupo = await estado();
  check('app Fire TV: desde un canal de muy abajo, "atrás" sube al grupo de canales', enGrupo.inicio === 0 && enGrupo.clase === 'filtro-cat');
  await tocaLarga('Enter');
  await larga.waitForSelector('dialog.filtro-cats[open]');
  const grupoMarcado = await larga.evaluate(() => [document.activeElement.className, document.activeElement.querySelector('.name').textContent]);
  await tocaLarga('ArrowDown');
  if (process.env.CAPTURAS) await larga.screenshot({ path: `${process.env.CAPTURAS}/grupos.png` });
  const grupoNuevo = await larga.evaluate(() => document.activeElement.querySelector('.name').textContent);
  await tocaLarga('Enter');
  await larga.waitForTimeout(700);
  const grupoCambiado = await estado();
  check('app Fire TV: la lista de grupos marca en cuál se está, y al elegir otro se pasa a sus canales',
    grupoMarcado[0] === 'filtro-op on' && grupoMarcado[1] === 'Todos' && grupoNuevo !== 'Todos' && grupoCambiado.categoria === grupoNuevo && grupoCambiado.clase === 'channel');
  await larga.evaluate(() => window.iptvAtras());
  await larga.waitForTimeout(300);
  await larga.evaluate(() => window.iptvAtras());
  await larga.waitForTimeout(400);
  await larga.click('.home-tile >> text=TV en directo');
  await larga.waitForSelector('.channels li');
  await larga.waitForTimeout(500);
  const alVolverAEntrar = await estado();
  check('app Fire TV: al salir y volver a entrar se sigue en el mismo grupo', alVolverAEntrar.categoria === grupoNuevo && alVolverAEntrar.clase === 'channel');
  await larga.evaluate(() => window.iptvAtras());
  await larga.waitForTimeout(300);
  await larga.evaluate(() => window.iptvAtras());
  await larga.waitForTimeout(400);
  const fuera = await estado();
  check('app Fire TV: desde el grupo, "atrás" va al inicio y la pantallita se cierra', fuera.inicio === 4 && fuera.pantallita === null);
  // Un canal de muy abajo, abierto desde el buscador.
  await larga.click('.home-search');
  await larga.fill('.buscar input[type=search]', 'Largo 1350');
  await larga.waitForSelector('.buscar-grupo .channel >> text=Largo 1350');
  await larga.click('.buscar-grupo .channel >> text=Largo 1350');
  const lejos = await larga.waitForFunction(() => window.__reproducido[2], null, { timeout: 8000 }).then((h) => h.jsonValue(), () => null);
  check('app Fire TV: desde el buscador, ▲▼ también pasan a los canales de al lado aunque no estén entre los primeros',
    Boolean(lejos && lejos.items[lejos.start].name === 'Largo 1350' && lejos.items[lejos.start + 1].name === 'Largo 1351' && lejos.items[lejos.start - 1].name === 'Largo 1349'));
  await larga.waitForTimeout(800);
  await larga.evaluate((id) => window.iptvNativoCerrado(JSON.stringify({ last: id, progress: [] })), lejos.items[lejos.start + 1].id);
  await larga.waitForTimeout(600);
  const enSuSitio = await estado();
  check('app Fire TV: y al volver, la lista está en la categoría del canal, con él grupoMarcado',
    enSuSitio.foco === 'Largo 1351' && enSuSitio.categoria !== 'Todos' && enSuSitio.pantallita.name === 'Largo 1351');
  if (enSuSitio.foco !== 'Largo 1351') console.log('  en su sitio:', JSON.stringify(enSuSitio));
  await larga.keyboard.press('Enter');
  await larga.waitForFunction(() => window.__reproducido[3], null, { timeout: 5000 }).catch(() => {});
  await larga.evaluate(() => window.iptvNativoCerrado(JSON.stringify({ last: '', progress: [], parado: true })));
  await larga.waitForTimeout(400);
  const parada = await estado();
  check('app Fire TV: si se para desde el móvil, no sigue en la pantallita', parada.inicio === 4 && parada.pantallita === null);
  await larga.close();

  // --- Compartir en la wifi de verdad: el servidor de la app (ServidorWifi.java, arrancado por
  // probar.sh si hay Java) con esta prueba haciendo de página sin pantalla de la app ---
  if (process.env.WIFI_PUERTO) {
    const http = require('http');
    const WIFI = `http://127.0.0.1:${process.env.WIFI_PUERTO}`;
    const motor = await (await browser.newContext({ serviceWorkers: 'block' })).newPage();
    motor.on('pageerror', (e) => errors.push(String(e)));
    await motor.addInitScript(() => {
      window.__respuestas = {};
      window.IPTVServidor = {
        listo: () => { window.__listo = true; },
        responder: (id, estado, cuerpo) => { window.__respuestas[id] = { estado, cuerpo }; },
      };
      localStorage.setItem('iptv.fuente', JSON.stringify({ kind: 'xtream', host: 'http://127.0.0.1:4010', user: 'u', pass: 'p', m3u: '' }));
    });
    await motor.route('**/nativo/get?**', descargaNativa);
    await motor.goto(M3U);
    check('compartir en la wifi: la página sin pantalla de la app no pinta nada y avisa de que está lista',
      await motor.waitForFunction(() => window.__listo === true, null, { timeout: 5000 }).then(() => true, () => false)
      && (await motor.locator('#root *').count()) === 0);
    const puente = http.createServer((req, res) => {
      const trozos = [];
      req.on('data', (c) => trozos.push(c));
      req.on('end', async () => {
        const cuerpo = req.headers['x-con-cuerpo'] === '1' ? Buffer.concat(trozos).toString('utf8') : null;
        const r = await motor.evaluate(async ([id, metodo, ruta, c]) => {
          window.iptvServir(id, metodo, ruta, c);
          for (;;) {
            const x = window.__respuestas[id];
            if (x) { delete window.__respuestas[id]; return x; }
            await new Promise((ok) => setTimeout(ok, 20));
          }
        }, [String(Math.random()), req.headers['x-metodo'], decodeURIComponent(req.headers['x-ruta']), cuerpo]).catch(() => ({ estado: 502, cuerpo: '' }));
        res.writeHead(r.estado);
        res.end(r.cuerpo);
      });
    });
    await new Promise((ok) => puente.listen(Number(process.env.WIFI_MOTOR), '127.0.0.1', ok));

    const otro = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
    otro.on('pageerror', (e) => errors.push(String(e)));
    const pedidas = [];
    otro.on('request', (r) => pedidas.push(r.url()));
    await otro.goto(WIFI);
    check('compartir en la wifi: el otro aparato tiene que escribir el PIN antes de ver nada',
      await otro.waitForSelector('input[name=pin]', { timeout: 5000 }).then(() => true, () => false)
      && (await otro.evaluate(() => fetch('/api/channels?section=live').then((r) => r.status))) === 401);
    await otro.fill('input[name=pin]', '0000');
    await otro.click('button[type=submit]');
    check('compartir en la wifi: con un PIN equivocado no entra y lo explica',
      await otro.waitForSelector('.aviso >> text=/Ese PIN no es/', { timeout: 5000 }).then(() => true, () => false));
    await otro.fill('input[name=pin]', process.env.WIFI_PIN);
    await otro.click('button[type=submit]');
    await otro.waitForSelector('.home-tile', { timeout: 15000 }).catch(() => {});
    check('compartir en la wifi: con el PIN bueno se ve el inicio, sin «Enlace» (eso solo en la app)',
      (await otro.locator('.home-tile .home-label').allTextContents()).join('|') === 'TV en directo|Series|Películas');
    await entrar(otro);
    check('compartir en la wifi: salen los canales del proveedor guardado en la app', (await otro.locator('.channels li').count()) === 3);
    await otro.click('.channels >> text=Canal Uno HD');
    check('compartir en la wifi: un canal en directo se ve en el navegador del otro aparato', await plays(otro));
    const api = (ruta, init) => otro.evaluate(([r, i]) => fetch(r, i).then(async (x) => ({ estado: x.status, texto: await x.text() })), [ruta, init]);
    const canales = JSON.parse((await api('/api/channels?section=live')).texto).items;
    const uno = canales.find((c) => c.name === 'Canal Uno HD');
    const hls = await api(`/api/stream/${encodeURIComponent(uno.id)}?f=hls`);
    check('compartir en la wifi: la versión HLS del directo pasa también por la app',
      hls.estado === 200 && /#EXTM3U/.test(hls.texto) && /\/api\/proxy\?t=[0-9a-f]{32}/.test(hls.texto));
    const peli = JSON.parse((await api('/api/channels?section=movie')).texto).items[0];
    const trozo = await api(`/api/stream/${encodeURIComponent(peli.id)}`, { headers: { range: 'bytes=0-99' } });
    check('compartir en la wifi: las películas se pueden adelantar (peticiones por partes)', trozo.estado === 206);
    check('compartir en la wifi: el navegador del otro aparato nunca ve las direcciones ni los datos del proveedor',
      pedidas.length > 10 && pedidas.every((u) => !/\/u\/p\/|username=|password=|\/hls\//.test(u)) && !/4010|\/u\/p\//.test(hls.texto));
    check('compartir en la wifi: desde el otro aparato no se pueden cambiar los datos del proveedor',
      (await api('/api/settings/source', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: '{"host":"http://otro"}' })).estado === 403
      && (await api('/api/settings/source')).estado === 403);
    // La tele con el navegador (Hisense) por la wifi: no hay ffmpeg, pero la app del móvil tapa las
    // otras voces en la cabecera del vídeo. Cada voz es un tono (330 y 660 Hz): se mira cuál suena.
    const teleWifi = await otro.context().newPage();
    teleWifi.on('pageerror', (e) => errors.push(String(e)));
    await teleWifi.addInitScript(() => localStorage.setItem('iptv.tv', '1'));
    const suena = (hz) => teleWifi.waitForFunction((quiere) => {
      const v = document.querySelector('video');
      if (!v || v.paused || v.currentTime < 1) return false;
      if (!v.__oido) {
        const c = new AudioContext();
        v.__oido = c.createAnalyser();
        v.__oido.fftSize = 8192;
        c.createMediaElementSource(v).connect(v.__oido);
        v.__oido.connect(c.destination);
        return false;
      }
      const d = new Uint8Array(v.__oido.frequencyBinCount);
      v.__oido.getByteFrequencyData(d);
      let m = 0;
      d.forEach((x, i) => { if (x > d[m]) m = i; });
      return d[m] > 50 && Math.abs((m * v.__oido.context.sampleRate) / 8192 - quiere) < 40;
    }, hz, { timeout: 15000 }).then(() => true, () => false);
    await teleWifi.goto(WIFI);
    await teleWifi.click('.home-novedades .home-card >> text=Película de Prueba', { timeout: 10000 });
    await teleWifi.click('dialog.ficha .ficha-idioma');
    const paraElegir = await teleWifi.locator('dialog.ficha .ficha-voz').allTextContents();
    check('idioma: castellano y latino se eligen por separado',
      paraElegir[0] === 'Español castellano' && paraElegir[1] === 'Español latino' && paraElegir[2] === 'Inglés');
    await teleWifi.click('dialog.ficha .ficha-ver');
    const enEspanol = await suena(330);
    await teleWifi.mouse.move(600, 300);
    await teleWifi.mouse.move(640, 340);
    await teleWifi.click('.vod-panel .vp-voz', { timeout: 5000 }).catch(() => {});
    const vocesWifi = await teleWifi.locator('.vod-panel .vp-opcion').allTextContents();
    await teleWifi.click('.vod-panel .vp-opcion >> text=Inglés', { timeout: 3000 }).catch(() => {});
    check('compartir en la wifi: en el navegador de la tele se puede cambiar la voz de la película',
      enEspanol && vocesWifi.join('|') === 'Español|Inglés' && (await suena(660)));
    // Otra película: la latina va la primera y la castellana la segunda, las dos marcadas como «spa».
    await fetch('http://127.0.0.1:4010/latino?si=1');
    await teleWifi.evaluate(() => { localStorage.removeItem('iptv.voz'); localStorage.setItem('iptv.progress', '{}'); });
    await teleWifi.goto(WIFI);
    await teleWifi.click('.home-novedades .home-card >> text=Película de Prueba', { timeout: 10000 });
    await teleWifi.click('dialog.ficha .ficha-ver');
    check('idioma: con las dos voces en español se pone la castellana, aunque la latina sea la primera', await suena(660));
    // Desde el móvil se manda la misma película en latino: la tele la vuelve a abrir con esa voz.
    const idTele = await teleWifi.evaluate(() => localStorage.getItem('iptv.tele'));
    const enLatino = await api(`/api/mando?tele=${idTele}`, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ media: { id: peli.id, name: peli.name, kind: peli.kind, src: `/api/stream/${encodeURIComponent(peli.id)}`, live: false }, voz: 'es-419', subtitulos: '' }) });
    check('ver en la tele: al mandar la misma película en latino, la tele cambia a esa voz', enLatino.estado === 200 && (await suena(330)));
    await fetch('http://127.0.0.1:4010/latino?si=0');
    await teleWifi.close();
    // «Ver en la tele» por la wifi: la tele (navegador) se apunta y el móvil le manda un canal.
    const espera = await api('/api/mando/espera?tele=teleprueba1&nombre=Tele%20Hisense');
    const listaTeles = JSON.parse((await api('/api/mando/teles')).texto).teles || [];
    const orden = { media: { id: uno.id, name: uno.name, kind: uno.kind, src: `/api/stream/${encodeURIComponent(uno.id)}`, live: true } };
    const mandada = await api('/api/mando?tele=teleprueba1', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(orden) });
    const recibida = JSON.parse((await api('/api/mando/espera?tele=teleprueba1&nombre=Tele%20Hisense')).texto).orden;
    const aNadie = await api('/api/mando?tele=noexistente', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(orden) });
    check('compartir en la wifi: «Ver en la tele» apunta la tele, le manda el canal y avisa si la tele no está',
      espera.estado === 200 && listaTeles.some((x) => x.id === 'teleprueba1' && x.nombre === 'Tele Hisense')
      && mandada.estado === 200 && recibida && recibida.media.name === 'Canal Uno HD' && aNadie.estado === 404);
    // Lo que cuenta la tele llega al móvil, y lo que se manda llega al momento aunque la tele ya estuviera preguntando.
    const estado = { media: orden.media, t: 12, d: 0, pausa: true };
    const mando = (ruta, cuerpo) => api(ruta, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cuerpo) });
    await mando('/api/mando/estado?tele=teleprueba1', estado);
    const contado = JSON.parse((await api('/api/mando/teles')).texto).teles.find((x) => x.id === 'teleprueba1');
    const antesDe = Date.now();
    const preguntando = api('/api/mando/espera?tele=teleprueba1&nombre=Tele&ms=8000');
    await new Promise((ok) => setTimeout(ok, 500));
    const pausa = await mando('/api/mando?tele=teleprueba1', { accion: 'pausa' });
    const oida = JSON.parse((await preguntando).texto).orden;
    const rara = await mando('/api/mando?tele=teleprueba1', { accion: 'borrar' });
    check('compartir en la wifi: el móvil sabe qué pone la tele y la pausa le llega al momento',
      contado && JSON.stringify(JSON.parse(contado.estado)) === JSON.stringify(estado)
      && pausa.estado === 200 && oida && oida.accion === 'pausa' && Date.now() - antesDe < 4000 && rara.estado !== 200);
    const conHost = (host) => new Promise((ok) => {
      http.get({ host: '127.0.0.1', port: Number(process.env.WIFI_PUERTO), path: '/', headers: { host } }, (r) => { r.resume(); ok(r.statusCode); })
        .on('error', () => ok(0));
    });
    check('compartir en la wifi: solo responde si se abre con la IP (una web de fuera no puede usarlo)',
      (await conHost('malo.example.com')) === 400 && (await conHost(`192.168.1.50:${process.env.WIFI_PUERTO}`)) === 200);
    await otro.context().close();
    const conQr = await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
    conQr.on('pageerror', (e) => errors.push(String(e)));
    await conQr.goto(`${WIFI}/entrar?pin=${process.env.WIFI_PIN}`);
    check('compartir en la wifi: con el código QR el móvil entra sin escribir el PIN',
      await conQr.waitForSelector('.home-tile', { timeout: 15000 }).then(() => true, () => false));
    await conQr.context().close();
    const intruso = await (await browser.newContext()).newPage();
    await intruso.goto(WIFI);
    for (let i = 0; i < 5; i++) {
      await intruso.fill('input[name=pin]', String(1000 + i));
      await intruso.click('button[type=submit]');
      await intruso.waitForSelector('.aviso');
    }
    await intruso.fill('input[name=pin]', process.env.WIFI_PIN);
    await intruso.click('button[type=submit]');
    check('compartir en la wifi: tras cinco PIN equivocados hay que esperar (no se puede probar uno tras otro)',
      await intruso.waitForSelector('.aviso >> text=/Demasiados intentos/', { timeout: 5000 }).then(() => true, () => false));
    await intruso.context().close();
    await motor.context().close();
    puente.close();
  } else {
    console.log('· compartir en la wifi: sin Java no se prueba el servidor de la app');
  }

  // --- Enlace M3U de un panel Xtream (get.php?username=…&password=…): su lista solo trae canales,
  // pero con los mismos datos la API del panel da las películas y las series ---
  const { loadCatalog, fuenteEfectiva } = await import('../apps/server/dist/catalogo.js');
  const bajar = async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(String(r.status)); return r.text(); };
  const panelM3u = { kind: 'm3u', host: '', user: '', pass: '', m3u: 'http://127.0.0.1:4010/get.php?username=u&password=p&type=m3u_plus&output=ts' };
  const catPanel = await loadCatalog(panelM3u, bajar);
  check('enlace M3U de un panel Xtream: también salen las películas y las series',
    catPanel.totals.live === 3 && catPanel.totals.movie > 0 && catPanel.totals.series > 0
    && fuenteEfectiva(panelM3u).kind === 'xtream' && fuenteEfectiva(panelM3u).user === 'u');
  const catMalo = await loadCatalog({ ...panelM3u, m3u: 'http://127.0.0.1:4010/list.m3u' }, bajar);
  check('enlace M3U normal: se sigue leyendo la lista tal cual', catMalo.totals.live === 2 && catMalo.totals.movie === 1);

  // --- La misma app en un móvil o una tableta Android: con el dedo, sin modo tele ---
  const appMovil = await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' })).newPage();
  appMovil.on('pageerror', (e) => errors.push(String(e)));
  await appMovil.addInitScript(() => {
    window.__reproducido = [];
    window.IPTVNativo = {
      reproducir: (json) => window.__reproducido.push(JSON.parse(json)),
      actualizacion: () => '',
      actualizar: () => {},
      esTele: () => false,
    };
    window.__IPTV_ACCESO__ = { salt: 'salprueba', hash: 'e6144bb8d7f8bcaa0c7e79f8389261942efa9677b7cd6ab9ba1a1a419478f171', vueltas: 1000 };
    localStorage.setItem('iptv.fuente', JSON.stringify({ kind: 'xtream', host: 'http://127.0.0.1:4010', user: 'u', pass: 'p', m3u: '' }));
  });
  await appMovil.route('**/nativo/get?**', async (route) => {
    const u = new URL(route.request().url()).searchParams.get('u');
    try {
      const res = await fetch(u);
      let body = Buffer.from(await res.arrayBuffer());
      if (body[0] === 0x1f && body[1] === 0x8b) body = zlib.gunzipSync(body);
      await route.fulfill({ status: res.status, body, headers: { 'content-type': res.headers.get('content-type') || 'application/octet-stream' } });
    } catch {
      await route.fulfill({ status: 502, body: '', headers: { 'x-nativo': 'sin-conexion' } });
    }
  });
  await appMovil.goto(M3U);
  await appMovil.waitForSelector('.acceso input[name=usuario]');
  check('app en el móvil: la entrada se ve a tamaño normal, sin modo tele',
    !(await appMovil.evaluate(() => document.documentElement.classList.contains('tv'))));
  await appMovil.fill('.acceso input[name=usuario]', 'Prueba');
  await appMovil.fill('.acceso input[name=clave]', 'clave-de-prueba');
  await appMovil.tap('.acceso button[type=submit]');
  await appMovil.waitForSelector('.home-tile');
  check('app en el móvil: el inicio cabe a lo ancho y no está en modo tele',
    await appMovil.evaluate(() => !document.documentElement.classList.contains('tv') && document.documentElement.scrollWidth <= window.innerWidth + 1));
  await appMovil.tap('.home-tile >> text=TV en directo');
  await appMovil.waitForSelector('.channels li');
  check('app en el móvil: explica que se toca para ver', /Toca un canal/.test(await appMovil.textContent('.nativo-card')));
  await appMovil.tap('.channels >> text=Canal Dos');
  const enMovil = await appMovil.waitForFunction(() => window.__reproducido[0], null, { timeout: 5000 }).then((h) => h.jsonValue(), () => null);
  check('app en el móvil: tocar un canal lo abre en el reproductor de Android con la lista para cambiar de canal',
    Boolean(enMovil && enMovil.live && enMovil.items.length === 3 && enMovil.items[enMovil.start].name === 'Canal Dos'));
  if (process.env.CAPTURAS) await appMovil.screenshot({ path: `${process.env.CAPTURAS}/app-movil.png` });

  // El botón «atrás» del móvil: de la categoría a las categorías y de ahí (o de los canales) al inicio.
  const atrasMovil = async () => { await appMovil.evaluate(() => window.iptvAtras()); await appMovil.waitForTimeout(300); };
  await appMovil.evaluate(() => window.iptvNativoCerrado('{"last":"","progress":[]}'));
  await atrasMovil();
  const delDirecto = (await appMovil.locator('.home-tile').count()) > 0;
  if (delDirecto) {
    await appMovil.tap('.home-tile-movie');
    await appMovil.tap('.cats li >> text=Cine español');
    await appMovil.waitForSelector('.carteles li');
    await atrasMovil();
  }
  const enCategorias = (await appMovil.locator('.cats li').count()) > 0 && (await appMovil.locator('.home-tile').count()) === 0;
  await atrasMovil();
  check('app en el móvil: «atrás» vuelve a las categorías y de ahí al inicio, sin salir de la app',
    delDirecto && enCategorias && (await appMovil.locator('.home-tile').count()) > 0);

  // «Ver en la tele» desde la app del móvil que comparte en la wifi: canal, película y capítulo.
  await appMovil.addInitScript(() => {
    window.__compartir = { pedido: false, activo: false, direccion: 'http://192.168.1.50:8080', pin: '4821', error: '' };
    window.__teles = [];
    window.__mandado = [];
    window.__acciones = [];
    Object.assign(window.IPTVNativo, {
      estadoCompartir: () => JSON.stringify(window.__compartir),
      compartir: (si) => { Object.assign(window.__compartir, { pedido: si, activo: si }); return JSON.stringify(window.__compartir); },
      nuevoPin: () => JSON.stringify(window.__compartir),
      mandoTeles: () => JSON.stringify({ teles: window.__teles }),
      mandoMandar: (tele, orden) => {
        if (!window.__teles.some((x) => x.id === tele)) return false;
        const o = JSON.parse(orden);
        if (o.accion) window.__acciones.push(o.accion);
        else window.__mandado.push({ tele, ...o });
        return true;
      },
      mandoSoyTele: () => {},
    });
  });
  const mandados = () => appMovil.evaluate(() => window.__mandado.map((x) => x.media.name));
  await appMovil.reload();
  await appMovil.tap('.home-tile >> text=TV en directo');
  await appMovil.waitForSelector('.channels li');
  check('app en el móvil: sin compartir en la wifi, los canales no llevan el botón de la tele',
    (await appMovil.locator('.channels .a-tele').count()) === 0);
  await appMovil.tap('header .ver-tele-btn');
  await appMovil.tap('dialog.ver-tele .compartir-boton');
  check('app en el móvil: «Ver en la tele» sin ninguna tele deja compartir y explica qué abrir en ella (dirección y PIN)',
    await appMovil.waitForSelector('dialog.ver-tele .ver-tele-espera', { timeout: 5000 }).then(() => true, () => false)
    && /192\.168\.1\.50:8080/.test(await appMovil.textContent('dialog.ver-tele')) && /4821/.test(await appMovil.textContent('dialog.ver-tele .ver-tele-pin')));
  await appMovil.tap('dialog.ver-tele .close');
  await appMovil.waitForSelector('.channels .a-tele', { timeout: 8000 });
  await appMovil.tap('.channels li:has-text("Canal Uno HD") .a-tele');
  await appMovil.waitForSelector('dialog.ver-tele .ver-tele-espera');
  if (process.env.CAPTURAS) await appMovil.screenshot({ path: `${process.env.CAPTURAS}/ver-tele-espera.png` });
  const antesDeEntrar = await mandados();
  await appMovil.evaluate(() => window.__teles.push({ id: 'telesalon1', nombre: 'Tele Hisense' }));
  await appMovil.waitForFunction(() => window.__mandado.length > 0, null, { timeout: 8000 }).catch(() => {});
  check('app en el móvil: al entrar la tele, el canal elegido se pone solo allí y no en el móvil',
    antesDeEntrar.length === 0 && (await mandados()).join('|') === 'Canal Uno HD'
    && (await appMovil.locator('dialog[open]').count()) === 0
    && (await appMovil.evaluate(() => window.__reproducido.length)) === 0
    && /Abriendo en «Tele Hisense»/.test(await appMovil.textContent('.barra-tele')));
  await appMovil.tap('.barra-tele-abrir');
  await appMovil.tap('.mando-parar');
  await appMovil.evaluate(() => localStorage.setItem('iptv.voz', 'es-419'));
  await appMovil.reload();
  await appMovil.evaluate(() => { window.__compartir.pedido = window.__compartir.activo = true; window.__teles.push({ id: 'telesalon1', nombre: 'Tele Hisense' }); });
  await appMovil.tap('.home-tile >> text=TV en directo');
  await appMovil.waitForSelector('.channels .a-tele');
  if (process.env.CAPTURAS) await appMovil.screenshot({ path: `${process.env.CAPTURAS}/ver-tele-canales.png` });
  await appMovil.tap('.channels li:has-text("Canal Dos") .a-tele');
  await appMovil.waitForFunction(() => window.__mandado.length > 0, null, { timeout: 5000 }).catch(() => {});
  check('app en el móvil: con la tele abierta, el botón de un canal lo pone en ella con un solo toque, en el idioma del móvil',
    (await mandados()).join('|') === 'Canal Dos' && (await appMovil.evaluate(() => window.__mandado[0].voz)) === 'es-419' && (await appMovil.evaluate(() => window.__reproducido.length)) === 0);
  await appMovil.evaluate(() => {
    const c = window.__mandado[0].media;
    window.__teles[0].estado = JSON.stringify({ media: c, t: 0, d: 0, pausa: false });
  });
  await appMovil.waitForSelector('.barra-tele >> text=Se está viendo en «Tele Hisense»', { timeout: 5000 });
  if (process.env.CAPTURAS) await appMovil.screenshot({ path: `${process.env.CAPTURAS}/barra-canales.png` });
  await appMovil.tap('.barra-tele-abrir');
  await appMovil.waitForSelector('.mando-pausa');
  if (process.env.CAPTURAS) await appMovil.screenshot({ path: `${process.env.CAPTURAS}/mando-canal.png` });
  await appMovil.tap('.mando-aqui');
  check('app en el móvil: «Verlo aquí» para la tele y abre el canal en el reproductor de Android',
    await appMovil.waitForFunction(() => window.__acciones.join() === 'parar' && window.__reproducido.length === 1, null, { timeout: 5000 }).then(() => true, () => false));
  await appMovil.evaluate(() => { delete window.__teles[0].estado; window.iptvNativoCerrado('{"last":"","progress":[]}'); });
  // Desde el reproductor de Android a pantalla completa, el icono de la tele: sigue en ella por donde iba.
  await appMovil.tap('.channels >> text=Canal Uno HD');
  await appMovil.waitForFunction(() => window.__reproducido.length === 2, null, { timeout: 5000 }).catch(() => {});
  await appMovil.evaluate(() => {
    const r = window.__reproducido[1];
    window.iptvNativoCerrado(JSON.stringify({ last: r.items[r.start].id, progress: [], tele: 'telesalon1', teleNombre: 'Tele Hisense' }));
  });
  await appMovil.waitForFunction(() => window.__mandado.length > 1, null, { timeout: 5000 }).catch(() => {});
  check('app en el móvil: el icono de la tele del reproductor pasa a la tele lo que se estaba viendo',
    (await mandados()).join('|') === 'Canal Dos|Canal Uno HD' && /Canal Uno HD/.test(await appMovil.textContent('.barra-tele')));
  await appMovil.tap('.barra-tele-abrir');
  await appMovil.tap('.mando-parar');
  await appMovil.evaluate(() => { window.__mandado.splice(1); });
  // Serie: al elegir la tele no se manda lo último que se vio, solo el capítulo que se toca.
  await appMovil.tap('.sections >> text=Series');
  await appMovil.tap('.cats button >> nth=0');
  await appMovil.tap('.channels .channel >> nth=0');
  await appMovil.tap('dialog.ficha[open] .ficha-tele');
  await appMovil.waitForSelector('.episodes li');
  await appMovil.waitForTimeout(300);
  const alAbrirSerie = await mandados();
  await appMovil.tap('.episodes .channel >> nth=0');
  await appMovil.waitForFunction(() => window.__mandado.length > 1, null, { timeout: 5000 }).catch(() => {});
  const conCapitulo = await appMovil.evaluate(() => window.__mandado.map((x) => x.media.src));
  check('app en el móvil: en una serie, la tele pone el capítulo que se toca (y nada antes)',
    alAbrirSerie.length === 1 && conCapitulo.length === 2 && /^\/api\/series\//.test(conCapitulo[1]));
  // La tele se apaga: lo dice y, al volver a tocar cuando ya está, lo intenta otra vez.
  await appMovil.evaluate(() => { window.__apagada = window.__teles.splice(0); });
  await appMovil.tap('.episodes .channel >> nth=0');
  const avisaApagada = await appMovil.waitForSelector('.barra-tele .error', { timeout: 5000 }).then(() => true, () => false);
  await appMovil.evaluate(() => window.__teles.push(...window.__apagada));
  await appMovil.tap('.episodes .channel >> nth=0');
  await appMovil.waitForFunction(() => window.__mandado.length > 2, null, { timeout: 5000 }).catch(() => {});
  check('app en el móvil: si la tele no está lo dice, y al volver a tocar lo mismo se manda otra vez',
    avisaApagada && (await mandados()).length === 3
    && (await appMovil.waitForSelector('.barra-tele .error', { state: 'detached', timeout: 3000 }).then(() => true, () => false)));
  // De app a app: la tele pregunta la primera vez, y puede tener otra lista.
  await appMovil.evaluate(() => { window.__teles[0].permiso = 'pedido'; });
  const pidePermiso = await appMovil.waitForSelector('.barra-tele >> text=elige «Permitir»', { timeout: 5000 }).then(() => true, () => false);
  if (process.env.CAPTURAS) await appMovil.screenshot({ path: `${process.env.CAPTURAS}/mando-permiso.png` });
  await appMovil.evaluate(() => { window.__teles[0].permiso = 'no'; });
  check('app en el móvil: explica que hay que permitirlo en la tele, y si dicen que no, cómo volver a pedirlo',
    pidePermiso && await appMovil.waitForSelector('.barra-tele >> text=no ha dado permiso', { timeout: 5000 }).then(() => true, () => false));
  const capituloMandado = await appMovil.evaluate(() => window.__mandado[window.__mandado.length - 1].media);
  await appMovil.evaluate((nombre) => {
    window.__teles[0].permiso = '';
    window.__teles[0].estado = JSON.stringify({ fallo: nombre });
  }, capituloMandado.name);
  check('app en el móvil: si la tele tiene otra lista y no está lo elegido, lo dice',
    await appMovil.waitForSelector('.barra-tele .error >> text=no está en la lista de la tele', { timeout: 5000 }).then(() => true, () => false));
  // La tele lo intenta y no puede; y luego se apaga del todo.
  await appMovil.evaluate((media) => { window.__teles[0].estado = JSON.stringify({ media, t: 0, d: 0, pausa: false, cargando: true }); }, capituloMandado);
  const abriendo = await appMovil.waitForSelector('.barra-tele >> text=Abriendo en', { timeout: 5000 }).then(() => true, () => false);
  await appMovil.evaluate((media) => { window.__teles[0].estado = JSON.stringify({ media, t: 0, d: 0, pausa: false, error: true }); }, capituloMandado);
  check('app en el móvil: dice cuándo la tele lo está abriendo y cuándo no puede abrirlo',
    abriendo && await appMovil.waitForSelector('.barra-tele .error >> text=no consigue abrirlo', { timeout: 5000 }).then(() => true, () => false));
  await appMovil.evaluate(() => { window.__teles.splice(0); });
  check('app en el móvil: si se apaga la tele, a los pocos segundos lo dice',
    await appMovil.waitForSelector('.barra-tele >> text=Se ha perdido «Tele Hisense»', { timeout: 15000 }).then(() => true, () => false));
  await appMovil.close();

  // La app de la tele recibe algo de un móvil con otra lista: los números no coinciden, los nombres sí.
  const appTele = await (await browser.newContext({ viewport: { width: 1280, height: 720 }, serviceWorkers: 'block' })).newPage();
  appTele.on('pageerror', (e) => errors.push(String(e)));
  await appTele.addInitScript(() => {
    window.__reproducido = [];
    window.__fallos = [];
    window.IPTVNativo = {
      reproducir: (json) => window.__reproducido.push(JSON.parse(json)),
      actualizacion: () => '', actualizar: () => {}, esTele: () => true, tienda: () => true,
      mandoTeles: () => '{"teles":[]}', mandoMandar: () => false,
      mandoSoyTele: (n) => { window.__soyTele = n; },
      mandoFallo: (n) => window.__fallos.push(n),
    };
    localStorage.setItem('iptv.fuente', JSON.stringify({ kind: 'xtream', host: 'http://127.0.0.1:4010', user: 'u', pass: 'p', m3u: '' }));
  });
  await appTele.route('**/nativo/get?**', descargaNativa);
  await appTele.goto(M3U);
  await appTele.waitForFunction(() => window.__soyTele && window.iptvOrden, null, { timeout: 10000 }).catch(() => {});
  const ordena = (media) => appTele.evaluate((m) => window.iptvOrden(JSON.stringify({ media: m })), media);
  const puesto = async (n) => {
    const r = await appTele.waitForFunction((k) => window.__reproducido[k - 1], n, { timeout: 8000 }).then((h) => h.jsonValue(), () => null);
    return r ? r.items[r.start].name : '';
  };
  const canal = (id, name) => ({ id, name, kind: 'mpegts', src: `/api/stream/${id}`, live: true });
  await ordena(canal('c1', 'Canal Dos'));
  const primero = await puesto(1);
  await ordena(canal('c1', 'Un canal que aquí no hay'));
  const fallo = await appTele.waitForFunction(() => window.__fallos[0], null, { timeout: 5000 }).then((h) => h.jsonValue(), () => '');
  await ordena({ ...capituloMandado, id: 's987/654', src: '/api/series/s987/654' });
  const capituloPuesto = await puesto(2);
  check('app de la tele: con otra lista en el móvil, pone el mismo canal o capítulo por su nombre y avisa si no lo tiene',
    primero === 'Canal Dos' && fallo === 'Un canal que aquí no hay' && capituloPuesto === capituloMandado.name);
  await appTele.close();

  // La tele, con un navegador que no deja empezar con sonido si nadie la ha tocado (lo normal).
  const estricto = await chromium.launch({ args: ['--autoplay-policy=document-user-activation-required', '--no-proxy-server'] });
  const quieta = await (await estricto.newContext({ viewport: { width: 1280, height: 720 }, userAgent: VIDAA_UA })).newPage();
  quieta.on('pageerror', (e) => errors.push(String(e)));
  // Todo desde fuera de la página: evaluate y waitForSelector cuentan para Chrome como si alguien la hubiera tocado.
  await quieta.addInitScript(() => {
    const mirar = setInterval(() => {
      if (!document.querySelector('.sin-sonido')) return;
      clearInterval(mirar);
      console.log('se ve sin sonido');
    }, 100);
  });
  const sinSonido = quieta.waitForEvent('console', { predicate: (m) => m.text() === 'se ve sin sonido', timeout: 20000 }).then(() => true, () => false);
  const apuntada = quieta.waitForRequest(/\/api\/mando\/espera\?/, { timeout: 15000 });
  await quieta.goto(M3U);
  const idQuieta = new URL((await apuntada).url()).searchParams.get('tele');
  await quieta.waitForTimeout(500);
  const canalHls = (await (await fetch(`${M3U}/api/channels?section=live`)).json()).items.find((x) => x.name === 'Canal HLS');
  await fetch(`${M3U}/api/mando?tele=${idQuieta}`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ media: { id: canalHls.id, name: canalHls.name, kind: canalHls.kind, src: `/api/stream/${canalHls.id}`, live: true } }),
  });
  const solaSinSonido = await sinSonido;
  const seVe = (await plays(quieta)) && (await quieta.evaluate(() => document.querySelector('video').muted));
  await quieta.keyboard.press('Enter');
  await quieta.waitForTimeout(500);
  check('ver en la tele: si nadie ha tocado la tele, se pone sola sin sonido y con OK se oye',
    solaSinSonido && seVe && (await quieta.locator('.sin-sonido').count()) === 0
    && (await quieta.evaluate(() => { const v = document.querySelector('video'); return !v.muted && !v.paused; })));
  await estricto.close();

  // --- La versión de Google Play: la descarga cualquiera, así que no pide usuario y contraseña ---
  const appPlay = await (await browser.newContext({ viewport: { width: 1280, height: 720 }, serviceWorkers: 'block' })).newPage();
  appPlay.on('pageerror', (e) => errors.push(String(e)));
  await appPlay.addInitScript(() => {
    window.IPTVNativo = { reproducir: () => {}, actualizacion: () => '', actualizar: () => {}, esTele: () => true, tienda: () => true, version: () => '1.42', buscarActualizacion: () => {} };
  });
  await appPlay.route('**/nativo/get?**', descargaNativa);
  await appPlay.goto(M3U);
  check('app de Google Play: abre directamente en el inicio, sin usuario ni contraseña ni botón «Salir»',
    await appPlay.waitForSelector('.bienvenida', { timeout: 5000 }).then(() => true, () => false)
    && (await appPlay.locator('.acceso').count()) === 0
    && (await appPlay.locator('header button >> text=/^Salir$/').count()) === 0);
  await appPlay.click('.bienvenida-boton');
  check('app de Google Play: al poner el enlace avisa de que la app no incluye canales',
    await appPlay.waitForSelector('dialog .sin-contenido', { timeout: 5000 })
      .then(async (e) => /no incluye canales/.test(await e.textContent()), () => false));
  await appPlay.click('dialog .close');
  await appPlay.click('.ajustes-btn');
  check('app de Google Play: la privacidad se puede leer en Ajustes',
    await appPlay.waitForSelector('dialog .privacidad', { timeout: 5000 })
      .then(async (e) => /solo en este aparato/.test(await e.textContent()), () => false));
  check('app de tienda (Google Play y Amazon): Ajustes dice la versión, pero no busca otra: la actualiza la tienda',
    (await appPlay.locator('dialog .version-app').count()) === 1 && (await appPlay.locator('dialog .buscar-version').count()) === 0);
  for (let i = 0; i < 12; i++) await appPlay.keyboard.press('ArrowDown');
  check('app de Google Play: con el mando se baja hasta leer la privacidad entera',
    await appPlay.evaluate(() => {
      const r = document.querySelector('dialog .privacidad').getBoundingClientRect();
      const b = document.querySelector('dialog .close').getBoundingClientRect();
      return document.activeElement.classList.contains('close') && b.bottom <= window.innerHeight + 1 && r.bottom > 0;
    }));
  if (process.env.CAPTURAS) await appPlay.screenshot({ path: `${process.env.CAPTURAS}/play-privacidad.png` });

  // Premium en la versión de Google Play: 7 días de prueba y después un pago único.
  const abrirPlay = async (premium, tamano, esTele = true) => {
    const p = await (await browser.newContext({ viewport: tamano || { width: 1280, height: 720 }, serviceWorkers: 'block' })).newPage();
    p.on('pageerror', (e) => errors.push(String(e)));
    await p.addInitScript(({ inicial, tele }) => {
      window.__premium = inicial;
      window.__comprar = 0;
      window.__reproducido = [];
      window.IPTVNativo = {
        reproducir: (json) => window.__reproducido.push(JSON.parse(json)),
        actualizacion: () => '', actualizar: () => {}, esTele: () => tele, tienda: () => true,
        premium: () => JSON.stringify(window.__premium),
        comprarPremium: () => { window.__comprar++; },
        guardarCopia: () => { window.__copiado = true; return JSON.stringify({ donde: 'Descargas' }); },
        leerCopia: () => JSON.stringify({ error: 'no-encontrada' }),
        estadoCompartir: () => JSON.stringify({ pedido: false, activo: false, direccion: '', pin: '1234', error: '' }),
        compartir: () => JSON.stringify({ pedido: true, activo: true, direccion: '', pin: '1234', error: '' }),
        nuevoPin: () => '{}',
      };
      localStorage.setItem('iptv.fuente', JSON.stringify({ kind: 'xtream', host: 'http://127.0.0.1:4010', user: 'u', pass: 'p', m3u: '' }));
    }, { inicial: { comprado: false, hasta: 0, precio: '', pendiente: false, error: '', ...premium }, tele: esTele });
    await p.route('**/nativo/get?**', descargaNativa);
    await p.goto(M3U);
    await p.waitForSelector('.home-tile');
    return p;
  };
  const DIA = 86400000;
  // ¿Ha salido la ventana de Premium explicando esto? (Y la cierra.)
  const pidePremium = async (p, motivo) => {
    const ok = await p.waitForSelector('dialog.premium .premium-motivo', { timeout: 5000 })
      .then(async (e) => motivo.test(await e.textContent()), () => false);
    if (ok) await p.click('dialog.premium .close');
    return ok;
  };

  const enPrueba = await abrirPlay({ hasta: Date.now() + 5.5 * DIA, precio: '4,99 €' });
  // En un móvil la cabecera no cabe entera y se desliza: Premium tiene que quedar a la vista.
  const premiumEnMovil = await abrirPlay({ hasta: Date.now() + 5.5 * DIA }, { width: 360, height: 700 }, false);
  const premiumMovil = await premiumEnMovil.locator('.premium-btn').boundingBox();
  check('Premium: en el móvil el botón se ve entero sin deslizar la cabecera', premiumMovil.x >= 0 && premiumMovil.x + premiumMovil.width <= 360);
  if (process.env.CAPTURAS) await premiumEnMovil.screenshot({ path: `${process.env.CAPTURAS}/play-movil.png` });
  await premiumEnMovil.context().close();
  check('Premium: durante la prueba el inicio dice cuántos días quedan', /prueba, 6 d/.test(await enPrueba.textContent('.premium-btn')));
  await enPrueba.click('.compartir-btn');
  check('Premium: durante la prueba se puede usar todo',
    await enPrueba.waitForSelector('dialog.compartir', { timeout: 5000 }).then(() => true, () => false)
    && (await enPrueba.locator('dialog.premium').count()) === 0);
  await enPrueba.click('dialog.compartir .close');
  await enPrueba.click('.premium-btn');
  await enPrueba.waitForSelector('dialog.premium');
  check('Premium: explica que la prueba no cobra nada al acabar, con el precio de Google Play y un solo pago',
    /quedan 6 días. Al acabar no se cobra nada/.test(await enPrueba.textContent('dialog.premium'))
    && /Comprar por 4,99 €/.test(await enPrueba.textContent('.premium-comprar'))
    && /sin suscripción/.test(await enPrueba.textContent('dialog.premium')));
  if (process.env.CAPTURAS) await enPrueba.screenshot({ path: `${process.env.CAPTURAS}/premium-prueba.png` });
  await enPrueba.close();

  const gratis = await abrirPlay({ hasta: Date.now() - DIA, precio: '4,99 €' });
  await gratis.click('.compartir-btn');
  check('Premium: sin pagar, compartir en la wifi lo explica', await pidePremium(gratis, /Ver en la tele/));
  await gratis.click('.ajustes-btn');
  await gratis.click('.copia-guardar');
  check('Premium: sin pagar, guardar la copia lo explica y no guarda nada',
    await gratis.waitForSelector('dialog.premium .premium-motivo', { timeout: 5000 }).then(() => true, () => false)
    && !(await gratis.evaluate(() => window.__copiado)));
  await gratis.keyboard.press('ArrowDown');
  check('Premium: encima de otra ventana, el mando maneja la de Premium y «atrás» cierra solo esa',
    await gratis.evaluate(() => Boolean(document.activeElement.closest('dialog.premium')) && window.iptvAtras()
      && !document.querySelector('dialog.premium[open]') && Boolean(document.querySelector('dialog.ajustes[open]'))));
  await gratis.click('dialog.ajustes .close');
  await gratis.click('.perfil-btn');
  await gratis.click('.perfil-card.nuevo');
  check('Premium: sin pagar, añadir perfiles lo explica', await pidePremium(gratis, /varios perfiles/));
  await gratis.click('.perfil-card');
  await gratis.click('.home-tile >> text=TV en directo');
  await gratis.waitForSelector('.channels li');
  await gratis.click('.channels >> text=Canal Uno');
  check('Premium: sin pagar, los canales se ven igual',
    await gratis.waitForFunction(() => window.__reproducido.length > 0, null, { timeout: 5000 }).then(() => true, () => false));
  await gratis.evaluate(() => window.iptvNativoCerrado(JSON.stringify({ last: '', progress: [], premium: 'mini' })));
  check('Premium: sin pagar, minimizar el reproductor de Android lo explica al volver', await pidePremium(gratis, /mini reproductor/));
  const ahora = await gratis.waitForFunction(() => /Gran Premio/.test(document.querySelector('.now').textContent), null, { timeout: 10000 }).then(() => true, () => false);
  check('Premium: sin pagar se ve lo que echan ahora, pero no lo de después',
    ahora && !/Tertulia deportiva/.test(await gratis.textContent('body')));
  await gratis.click('header button >> text=/^Guía$/');
  check('Premium: sin pagar, la guía completa lo explica', await pidePremium(gratis, /guía de programación completa/));
  await gratis.click('.home-btn');
  await gratis.click('.home-tile >> text=Películas');
  await gratis.click('.cat-card, .channels li button');
  await gratis.waitForSelector('dialog.ficha, .channels li .channel', { timeout: 5000 });
  if (!(await gratis.locator('dialog.ficha').count())) await gratis.click('.channels li .channel');
  await gratis.click('.ficha-despues');
  check('Premium: sin pagar, «Ver más tarde» lo explica y no lo guarda', await pidePremium(gratis, /ver más tarde/)
    && !/✓/.test(await gratis.textContent('.ficha-despues')));
  await gratis.click('.ficha-despues');
  await gratis.click('.premium-comprar');
  check('Premium: «Comprar» abre el pago de Google Play', (await gratis.evaluate(() => window.__comprar)) === 1);
  if (process.env.CAPTURAS) await gratis.screenshot({ path: `${process.env.CAPTURAS}/premium-comprar.png` });
  await gratis.evaluate(() => {
    window.__premium = { ...window.__premium, comprado: true };
    window.iptvPremium(JSON.stringify(window.__premium));
  });
  check('Premium: al pagar se activa al momento, sin perder el foco del mando',
    // El foco pasa a «Cerrar» un instante después de pintarse el cambio.
    await gratis.waitForFunction(() => /Ya tienes Premium/.test(document.querySelector('dialog.premium').textContent)
      && document.activeElement.classList.contains('close'), null, { timeout: 5000 }).then(() => true, () => false));
  await gratis.click('dialog.premium .close');
  await gratis.click('.ficha-despues');
  check('Premium: después de pagar funciona lo que estaba bloqueado',
    /✓/.test(await gratis.textContent('.ficha-despues')) && (await gratis.locator('dialog.premium').count()) === 0);
  await gratis.close();

  // La versión de Amazon es la misma, pero cobra Amazon: no puede nombrar a Google ni a Chromecast.
  const amazon = await abrirPlay({ tienda: 'amazon', hasta: Date.now() - DIA });
  await amazon.click('.premium-btn');
  const deAmazon = await amazon.textContent('dialog.premium');
  check('Premium en Amazon: el pago es de Amazon y no se ofrece Google, Chromecast ni el mini reproductor, que ahí no están',
    /Comprar en Amazon/.test(deAmazon) && /mandar el vídeo desde el móvil/.test(deAmazon) && !/Google|Chromecast|Mini reproductor/.test(deAmazon));
  await amazon.evaluate(() => window.iptvPremium(JSON.stringify({ ...window.__premium, pendiente: true })));
  check('Premium en Amazon: si falta el permiso de un adulto, lo dice',
    await amazon.waitForSelector('dialog.premium .notice', { timeout: 5000 })
      .then(async (e) => /un adulto apruebe/.test(await e.textContent()), () => false));
  await amazon.evaluate(() => window.iptvPremium(JSON.stringify({ ...window.__premium, comprado: true })));
  check('Premium en Amazon: al pagar dice que vale para la cuenta de Amazon',
    await amazon.waitForFunction(() => /tu cuenta de Amazon/.test(document.querySelector('dialog.premium').textContent), null, { timeout: 5000 })
      .then(() => true, () => false));
  await amazon.close();
  await appPlay.close();

  // --- Ids que no cambian: los favoritos siguen siendo los mismos cuando el proveedor cambia su lista ---
  const proveedor = (ruta) => fetch(`http://127.0.0.1:4010${ruta}`);
  const viejo = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  viejo.on('pageerror', (e) => errors.push(String(e)));
  // Como lo guardaban las versiones anteriores: por la posición en la lista.
  await viejo.goto(`${XTREAM}/iconos/logo.svg`);
  await viejo.evaluate(() => {
    localStorage.setItem('iptv.favs', JSON.stringify(['2', '4']));
    localStorage.setItem('iptv.progress', JSON.stringify({ 4: { t: 12, d: 30 }, '5/301': { t: 5, d: 30, done: true } }));
    localStorage.setItem('iptv.recientes', JSON.stringify([
      { id: '5/301', name: 'Serie de Prueba · T1 E1 · El comienzo', kind: 'file', src: '/api/series/5/301', live: false },
      { id: '2', name: 'Canal Dos', kind: 'mpegts', src: '/api/stream/2', live: true },
      { id: '1', name: 'Un canal que ya no está ahí', kind: 'mpegts', src: '/api/stream/1', live: true },
    ]));
  });
  await viejo.goto(XTREAM);
  await viejo.waitForSelector('.home-tile');
  const pasado = await viejo.evaluate(() => ({
    favs: JSON.parse(localStorage.getItem('iptv.favs')),
    progress: Object.keys(JSON.parse(localStorage.getItem('iptv.progress'))).sort().join(),
    recientes: JSON.parse(localStorage.getItem('iptv.recientes')).map((m) => `${m.id} ${m.src}`),
  }));
  check('ids: lo guardado por versiones anteriores se pasa a los ids nuevos, y lo que ya no cuadra se quita',
    pasado.favs.length === 2 && /^c101_/.test(pasado.favs[0]) && pasado.favs[1] === 'p201' && pasado.progress === 'p201,s7/301'
    && pasado.recientes.length === 2 && pasado.recientes[0] === 's7/301 /api/series/s7/301');
  await proveedor('/crecida?si=1');
  await viejo.request.post(`${XTREAM}/api/refresh`);
  await viejo.reload();
  const favoritosDe = (page) => page.waitForSelector('.home-row:has(h2:text-is("Favoritos"))', { timeout: 5000 })
    .then((e) => e.$$eval('.home-card-name, .home-card > .name', (l) => l.map((n) => n.textContent).sort().join()), () => '');
  check('ids: si el proveedor añade cosas al principio de su lista, los favoritos siguen siendo los mismos',
    (await favoritosDe(viejo)) === 'Canal Dos,Película de Prueba');

  // --- Carátulas y orden ---
  await viejo.click('.home-tile >> text=Películas');
  await viejo.click('.cats >> text=Cine español');
  await viejo.waitForSelector('.carteles li');
  check('carátulas: una imagen que ya no existe se cambia por las iniciales',
    await viejo.waitForSelector('.carteles li:has-text("Aventura Nueva") .nologo[data-i="AN"]', { timeout: 5000 }).then(() => true, () => false));
  check('carátulas: se ve la nota que da el proveedor', /9,1/.test(await viejo.textContent('.carteles li:has-text("Aventura Nueva") .cartel-nota')));
  const primera = () => viejo.locator('.carteles li .name').first().textContent();
  const ordenes = [];
  for (const [valor, espera] of [['nombre', 'Aventura Nueva'], ['', 'Aventura Nueva'], ['fecha', 'Aventura Nueva'], ['nota', 'Aventura Nueva']]) {
    await viejo.selectOption('select.orden', valor);
    await viejo.waitForTimeout(600);
    ordenes.push((await primera()) === espera);
  }
  const porNombre = await (await viejo.request.get(`${XTREAM}/api/channels?section=live&orden=nombre`)).json();
  check('orden: películas y series se pueden ordenar por fecha, nota o nombre',
    ordenes.every(Boolean) && porNombre.items.map((c) => c.name).join() === 'Canal Dos,Canal Recién Llegado,Canal Roto,Canal Uno HD');
  await viejo.close();
  await proveedor('/crecida?si=0');

  // --- Guía de todos los canales, listas y control parental, en la app con mando ---
  const app = await abrirPlay({ comprado: true });
  const pulsar = async (...teclas) => { for (const k of teclas) await app.keyboard.press(k); };
  await app.click('.home-tile >> text=Películas');
  await app.waitForSelector('.cats li');
  check('carátulas: en la app, películas y series ocupan toda la pantalla',
    await app.evaluate(() => document.querySelector('aside').getBoundingClientRect().width > window.innerWidth * 0.9));
  if (process.env.CAPTURAS) await app.screenshot({ path: `${process.env.CAPTURAS}/carteles-categorias.png` });
  await app.click('.home-btn');
  await app.click('.home-guia');
  check('guía de todos los canales: empieza con el foco en lo que echan ahora',
    await app.waitForFunction(() => document.activeElement && /Gran Premio/.test(document.activeElement.textContent) && document.activeElement.classList.contains('ahora'),
      null, { timeout: 10000 }).then(() => true, () => false)
    && (await app.locator('.pa-fila').count()) === 3 && /Descripción de Gran Premio/.test(await app.textContent('.pa-info')));
  if (process.env.CAPTURAS) await app.screenshot({ path: `${process.env.CAPTURAS}/guia-canales.png` });
  await pulsar('ArrowDown');
  const abajo = await app.evaluate(() => document.activeElement.textContent);
  await pulsar('ArrowRight', 'Enter');
  check('guía de todos los canales: ▼ pasa al canal de abajo, ▶ a lo siguiente y OK explica lo que aún no ha empezado',
    /Debate/.test(abajo) && await app.waitForSelector('dialog.pa-detalle >> text=Documental', { timeout: 5000 }).then(() => true, () => false));
  await app.evaluate(() => window.iptvAtras());
  await app.waitForSelector('dialog.pa-detalle', { state: 'detached' });
  check('guía de todos los canales: al cerrar la explicación el foco vuelve a su sitio', /Documental/.test(await app.evaluate(() => document.activeElement.textContent)));
  const horaAntes = await app.textContent('.pa-horas');
  await pulsar('ArrowRight');
  const avanza1 = await app.waitForFunction((h) => document.querySelector('.pa-horas').textContent !== h, horaAntes, { timeout: 3000 }).then(() => true, () => false);
  await pulsar('ArrowLeft');
  check('guía de todos los canales: ▶ al final enseña las horas siguientes y ◀ vuelve', avanza1
    && await app.waitForFunction((h) => document.querySelector('.pa-horas').textContent === h, horaAntes, { timeout: 3000 }).then(() => true, () => false));
  await app.click('.pa-prog.ahora >> text=Gran Premio');
  check('guía de todos los canales: elegir lo que echan ahora pone el canal',
    await app.waitForFunction(() => window.__reproducido.some((x) => x.live && x.items[x.start].name === 'Canal Uno HD'), null, { timeout: 5000 }).then(() => true, () => false));
  await app.evaluate(() => window.iptvNativoCerrado(JSON.stringify({ last: '', progress: [] })));
  await app.click('.channels li:has-text("Canal Dos") .fav');
  await app.click('.home-btn');

  await app.click('.home-tile >> text=Enlace');
  await app.click('dialog .lista-nueva');
  check('listas: al añadir otra, el formulario sale vacío', (await app.inputValue('dialog input[name=host]')) === '' && (await app.inputValue('dialog input[name=user]')) === '');
  await app.fill('dialog input[name=host]', 'http://127.0.0.1:4010/get.php?username=u&password=p&type=m3u_plus');
  check('enlace: al pegar el enlace completo se rellenan servidor, usuario y contraseña',
    (await app.inputValue('dialog input[name=host]')) === 'http://127.0.0.1:4010' && (await app.inputValue('dialog input[name=user]')) === 'u'
    && (await app.inputValue('dialog input[name=pass]')) === 'p');
  await app.click('dialog .ver-pass');
  check('enlace: se puede ver la contraseña que se está escribiendo', (await app.getAttribute('dialog input[name=pass]', 'type')) === 'text');
  await app.selectOption('dialog.source form select', 'm3u');
  await app.fill('dialog input[name=nombre]', 'Casa');
  await app.fill('dialog input[name=m3u]', '127.0.0.1:4010/list.m3u');
  await app.click('dialog button[type=submit]');
  check('enlace: vale una dirección sin http:// delante, y se guarda como otra lista',
    await app.waitForSelector('dialog .notice >> text=/Guardado/', { timeout: 10000 }).then(() => true, () => false)
    && (await app.locator('dialog .listas li').count()) === 2 && /Casa/.test(await app.textContent('dialog .listas .activa')));
  if (process.env.CAPTURAS) await app.screenshot({ path: `${process.env.CAPTURAS}/listas.png` });
  await app.click('dialog .close');
  check('listas: el inicio dice con cuál se está viendo, y no enseña favoritos ni recientes de la otra',
    await app.waitForSelector('.home-tile-enlace >> text=Casa', { timeout: 5000 }).then(() => true, () => false)
    && !/Canal Dos|Canal Uno/.test(await app.textContent('.home')));
  await app.click('.home-tile >> text=TV en directo');
  check('listas: se ven los canales de la lista elegida', await app.waitForSelector('.channels >> text=Canal HLS', { timeout: 5000 }).then(() => true, () => false));
  await app.click('.home-btn');
  await app.click('.home-tile >> text=Enlace');
  await app.click('dialog .lista-usar');
  await app.waitForSelector('dialog .notice >> text=/Ahora estás viendo/', { timeout: 10000 });
  await app.click('dialog .close');
  check('listas: al volver a la primera siguen ahí sus favoritos', (await favoritosDe(app)) === 'Canal Dos');
  await app.click('.home-tile >> text=Enlace');
  await app.click('dialog .lista-quitar');
  const pregunta = /Seguro/.test(await app.textContent('dialog .lista-quitar')) && (await app.locator('dialog .listas li').count()) === 2;
  await app.click('dialog .lista-quitar');
  check('listas: quitar una pide confirmarlo', pregunta && await app.waitForSelector('dialog .listas', { state: 'detached', timeout: 5000 }).then(() => true, () => false));
  await app.click('dialog .close');
  const sinSesion = await (await browser.newContext()).request;
  check('listas: en el servidor, cambiarlas o quitarlas pide la contraseña de administrador',
    (await sinSesion.put(`${XTREAM}/api/settings/lista`, { data: { id: '' } })).status() === 401
    && (await sinSesion.delete(`${XTREAM}/api/settings/lista?id=x`)).status() === 401);

  // Control parental.
  await app.click('.ajustes-btn');
  await app.click('.parental-abrir');
  await app.waitForSelector('dialog.parental-config .parental-cat');
  await app.fill('input[name=pin1]', '1234');
  await app.fill('input[name=pin2]', '1235');
  await app.click('.parental-cat >> text=Noticias');
  await app.click('.parental-guardar');
  const distintos = /no son iguales/.test(await app.textContent('dialog.parental-config .error'));
  await app.fill('input[name=pin2]', '1234');
  await app.focus('input[name=pin2]');
  await pulsar('ArrowDown');
  check('control parental: el mando se mueve dentro de su ventana, encima de Ajustes',
    await app.evaluate(() => Boolean(document.activeElement.closest('dialog.parental-config')) && !document.activeElement.matches('input')));
  if (process.env.CAPTURAS) await app.screenshot({ path: `${process.env.CAPTURAS}/parental.png` });
  await app.click('.parental-guardar');
  await app.waitForSelector('dialog.parental-config', { state: 'detached' });
  check('control parental: pide el PIN dos veces y no lo guarda tal cual', distintos
    && !/1234/.test(await app.evaluate(() => localStorage.getItem('iptv.parental') || '1234')));
  await app.click('dialog.ajustes .close');
  await app.waitForTimeout(800);
  check('control parental: lo bloqueado no sale en el inicio', !/Canal Dos/.test(await app.textContent('.home')));
  await app.click('.home-search');
  await app.keyboard.type('canal');
  await app.waitForSelector('.buscar-grupo li');
  check('control parental: lo bloqueado no sale en el buscador', !/Canal Dos/.test(await app.textContent('.buscar-cuerpo')));
  await app.click('.home-btn');
  await app.click('.home-tile >> text=TV en directo');
  await app.waitForSelector('.channels li');
  const nombresTv = await app.locator('.channels li .name').allTextContents();
  await app.click('.cat-fila .filtro-cat');
  await app.click('dialog.filtro-cats .filtro-op >> text=Noticias');
  await app.waitForSelector('dialog.pin');
  await app.fill('dialog.pin input', '9999');
  await pulsar('Enter');
  const pinMalo = await app.waitForSelector('dialog.pin .error', { timeout: 3000 }).then(() => true, () => false);
  await app.fill('dialog.pin input', '1234');
  await pulsar('Enter');
  check('control parental: una categoría bloqueada pide el PIN y con el bueno se abre',
    nombresTv.join() === 'Canal Uno HD' && pinMalo
    && await app.waitForSelector('.channels li >> text=Canal Dos', { timeout: 5000 }).then(() => true, () => false));
  await app.reload();
  await app.waitForSelector('.home-tile');
  await app.waitForTimeout(800);
  check('control parental: al volver a abrir la app está otra vez bloqueado', !/Canal Dos/.test(await app.textContent('.home')));
  await app.click('.ajustes-btn');
  await app.click('.parental-abrir');
  await app.fill('dialog.pin input', '1234');
  await pulsar('Enter');
  await app.click('.parental-quitar');
  check('control parental: con el PIN se puede quitar', await app.waitForFunction(() => localStorage.getItem('iptv.parental') === null, null, { timeout: 3000 }).then(() => true, () => false));
  await app.close();

  await dificiles;
  check('sin errores de JavaScript', errors.length === 0);
  if (errors.length) console.log(errors);
  await browser.close();
  process.exit(checks.every(Boolean) ? 0 : 1);
})().catch((e) => { console.error('FALLO:', e.message); process.exit(1); });
