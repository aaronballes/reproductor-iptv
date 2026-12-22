// Segunda prueba de navegador, con su propio proveedor falso (4020) y dos servidores: 3110 con
// lista y 3111 sin ella. La lanza pruebas/probar.sh a la vez que e2e.cjs.
const { chromium } = require('playwright');
const PROVEEDOR = 'http://127.0.0.1:4020';
const APP = 'http://127.0.0.1:3110';
const VACIA = 'http://127.0.0.1:3111';

const checks = [];
const check = (name, ok) => { checks.push(ok); console.log(`${ok ? '✔' : '✘'} ${name}`); };
const si = (promesa) => promesa.then(() => true, () => false);

(async () => {
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--no-proxy-server'] });
  const errors = [];
  /** Página nueva en un aparato sin nada guardado, o con lo que diga «guardado». */
  const abrir = async (url, { guardado = {}, viewport = { width: 1280, height: 720 }, antes, ...opts } = {}) => {
    const ctx = await browser.newContext({ viewport, locale: 'es-ES', serviceWorkers: 'block', ...opts });
    await ctx.addInitScript((g) => {
      if (sessionStorage.getItem('puesto')) return;
      sessionStorage.setItem('puesto', '1');
      for (const k in g) localStorage.setItem(k, typeof g[k] === 'string' ? g[k] : JSON.stringify(g[k]));
    }, guardado);
    const page = await ctx.newPage();
    page.setDefaultTimeout(10000);
    page.on('pageerror', (e) => errors.push(String(e)));
    if (antes) await antes(page);
    await page.goto(url);
    return page;
  };
  const seVe = (page) =>
    si(page.waitForFunction(() => {
      const v = document.querySelector('video');
      return v && v.currentTime > 0.5 && v.videoWidth > 0;
    }, null, { timeout: 15000 }));
  const lista = async (section) => (await (await fetch(`${APP}/api/channels?section=${section}`)).json()).items;
  const media = (ch) => ({ id: ch.id, name: ch.name, kind: ch.kind, src: `/api/stream/${ch.id}`, live: ch.section === 'live' });
  const canales = await lista('live');
  const uno = canales.find((c) => c.name === 'Canal Uno HD');
  const dos = canales.find((c) => c.name === 'Canal Dos');
  const peli = (await lista('movie'))[0];

  // ---- Categorías con carátulas ----
  const conCaratulas = (page) => page.route('**/api/categories?section=movie', async (r) => {
    const res = await r.fetch();
    const j = await res.json();
    j.categories[0].logos = [`${PROVEEDOR}/no-existe.png`, `${PROVEEDOR}/portada.png`, `${PROVEEDOR}/portada.png?2`];
    await r.fulfill({ response: res, json: j });
  });
  const cine = await abrir(APP, { antes: conCaratulas });
  await cine.click('.home-tile-movie');
  check('categorías: enseñan carátulas de lo que tienen, sin las imágenes rotas',
    await si(cine.waitForFunction(() => {
      const li = [...document.querySelectorAll('.cats li')].find((x) => /Cine español/.test(x.textContent));
      const imgs = li ? [...li.querySelectorAll('.cat-img img')] : [];
      return imgs.length === 2 && imgs.every((i) => i.complete && i.naturalWidth > 0);
    }, null, { timeout: 5000 })));
  await cine.context().close();
  await fetch(`${PROVEEDOR}/crecida?si=1`);
  await fetch(`${APP}/api/refresh`, { method: 'POST' });
  const cats = await (await fetch(`${APP}/api/categories?section=movie`)).json();
  check('categorías: el servidor da las carátulas de las películas de cada una', cats.categories[0].logos.join() === `${PROVEEDOR}/no-existe.png`);
  const rotas = await abrir(APP);
  await rotas.click('.home-tile-movie');
  check('categorías: si ninguna carátula vale, se ven las iniciales',
    await si(rotas.waitForSelector('.cats li .cat-img[data-i="CE"]', { timeout: 5000 })));
  await rotas.context().close();
  await fetch(`${PROVEEDOR}/crecida?si=0`);
  await fetch(`${APP}/api/refresh`, { method: 'POST' });

  // Los proveedores ponen nombres largos: tienen que leerse enteros en cualquier pantalla.
  const LARGOS = ['ES | PELÍCULAS ESTRENO 4K', 'ES | SERIES NETFLIX ESPAÑA CASTELLANO Y LATINO HD', 'VOD_MULTI_SUBS_ACCION_AVENTURA_CIENCIA_FICCION', 'Cine'];
  const largos = (page) => page.route('**/api/categories?section=movie', (r) =>
    r.fulfill({ json: { total: 4, totals: { live: 3, movie: 4, series: 1 }, categories: LARGOS.map((name) => ({ name, count: 12345 })) } }));
  const cortados = [];
  for (const [donde, viewport, guardado] of [
    ['móvil', { width: 360, height: 740 }, {}],
    ['móvil viendo algo', { width: 360, height: 740 }, { 'iptv.current': media(uno) }],
    ['ordenador viendo algo', { width: 1280, height: 720 }, { 'iptv.current': media(uno) }],
    ['tele', { width: 960, height: 540 }, { 'iptv.tv': '1' }],
  ]) {
    const p = await abrir(APP, { viewport, guardado, antes: largos });
    await p.click('.home-tile-movie');
    await p.waitForSelector('.cats li >> nth=6');
    const mal = await p.evaluate(() => [...document.querySelectorAll('.cats .name')]
      .filter((n) => n.scrollWidth > n.clientWidth + 1 || n.scrollHeight > n.clientHeight + 1 || n.clientWidth < 100).map((n) => n.textContent));
    if (mal.length) cortados.push(`${donde}: ${mal.join(', ')}`);
    if (process.env.CAPTURAS) await p.screenshot({ path: `${process.env.CAPTURAS}/categorias-${donde.replace(/ /g, '-')}.png` });
    if (donde === 'móvil') {
      const x = await p.evaluate(() => [...document.querySelectorAll('.cats li')].map((l) => l.getBoundingClientRect().left));
      if (new Set(x).size > 1) cortados.push('móvil: salen en más de una columna');
    }
    await p.context().close();
  }
  check('categorías: los nombres largos se leen enteros en el móvil, el ordenador y la tele', !cortados.length);
  if (cortados.length) console.log(cortados.join('\n'));

  // ---- «TV en directo» empieza en el último canal ----
  const vuelve = await abrir(APP, { guardado: { 'iptv.recientes': [media(peli), media(dos), media(uno)], 'iptv.current': media(peli) } });
  await vuelve.click('.home-tile-live');
  check('último canal: al entrar en TV en directo se pone el último canal, aunque después se viera una película',
    await si(vuelve.waitForFunction(() => /Canal Dos/.test(document.querySelector('header .now').textContent), null, { timeout: 5000 })) && (await seVe(vuelve)));
  await vuelve.context().close();
  const bloqueado = await abrir(APP, {
    guardado: { 'iptv.recientes': [media(dos)], 'iptv.current': media(dos), 'iptv.parental': { sal: 'x', pin: 'y', cats: [`live|${dos.category}`] } },
  });
  await bloqueado.click('.home-tile-live');
  await bloqueado.waitForSelector('.channels li');
  await bloqueado.waitForTimeout(1500);
  check('último canal: si es de una categoría con control parental, no se pone',
    (await bloqueado.locator('video').count()) === 0 || !/Canal Dos/.test(await bloqueado.textContent('header .now')));
  await bloqueado.context().close();

  // ---- Primera vez, sin lista ----
  const nuevo = await abrir(VACIA);
  await nuevo.waitForSelector('.bienvenida');
  check('primera vez: sin lista, el inicio explica cómo empezar con un solo botón enfocado',
    (await nuevo.locator('.home-tile').count()) === 0 && (await nuevo.locator('.home-search').count()) === 0
    && (await nuevo.evaluate(() => document.activeElement.textContent)) === 'Añadir tu lista');
  await nuevo.click('.bienvenida-boton');
  await nuevo.fill('dialog input[type=password]', 'adminadmin');
  await nuevo.click('dialog button[type=submit]');
  await nuevo.waitForSelector('dialog input[name=host]');
  await nuevo.fill('dialog input[name=host]', `${PROVEEDOR}/get.php?username=u&password=p&type=m3u_plus`);
  await nuevo.click('dialog.source button[type=submit]');
  check('primera vez: al guardar la lista se ve el inicio con sus secciones, sin cerrar nada a mano',
    await si(nuevo.waitForFunction(() => document.querySelectorAll('.home-tile').length === 4 && !document.querySelector('dialog[open]'), null, { timeout: 10000 })));
  await nuevo.context().close();

  // ---- Lo ya emitido ----
  const aunDos = { 'iptv.recientes': [media(uno)] };
  const guia = await abrir(APP);
  await guia.click('.home-guia');
  await guia.waitForSelector('.pa-prog');
  await guia.click('.pa-barra button >> nth=0');
  const filaDe = (p, nombre) => p.locator('.pa-fila', { hasText: nombre });
  check('ya emitido: la guía enseña lo de antes solo en los canales que lo guardan',
    (await filaDe(guia, 'Canal Uno HD').locator('.pa-prog.emitido').count()) >= 1
    && (await filaDe(guia, 'Canal Dos').locator('.pa-prog.emitido').count()) === 0);
  await filaDe(guia, 'Canal Uno HD').locator('.pa-prog.emitido').last().click();
  await guia.click('.pa-detalle .prog-emitido');
  check('ya emitido: se ve desde la guía de todos los canales', await seVe(guia));
  const pedidos = async () => (await fetch(`${PROVEEDOR}/emitidos`)).json();
  const [primero] = await pedidos();
  // Empezó hace 90 minutos y duró 60; el proveedor va dos horas por delante de la hora universal.
  const hace = primero ? (Date.now() + 2 * 3_600_000 - Date.parse(`${primero.slice(3, 13)}T${primero.slice(14).replace('-', ':')}:00Z`)) / 60_000 : 0;
  check('ya emitido: se pide la hora del programa en la zona del proveedor', /^60 /.test(primero || '') && hace > 89 && hace < 94);
  const antesDeSaltar = (await pedidos()).length;
  await guia.waitForSelector('.video-area, video');
  await guia.evaluate(() => document.activeElement && document.activeElement.blur());
  const barra = guia.locator('input[type=range]').first();
  await guia.mouse.move(640, 360);
  if (await barra.count()) await barra.evaluate((el) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, '1500');
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
  let salto = [];
  for (let i = 0; i < 20 && !salto.length; i++) { await guia.waitForTimeout(300); salto = (await pedidos()).slice(antesDeSaltar); }
  check('ya emitido: al saltar en la barra se pide desde ese minuto', /^35 /.test(salto[0] || ''));
  check('ya emitido: no se queda en «Seguir viendo»',
    (await guia.evaluate(() => localStorage.getItem('iptv.recientes') || '')).indexOf('@') < 0);
  const urls = JSON.stringify([await lista('live'), await (await fetch(`${APP}/api/epg?ids=${uno.id}&limit=50&desde=1`)).json()]);
  check('ya emitido: la dirección del proveedor no sale del servidor', urls.indexOf('timeshift') < 0 && urls.indexOf('4020/') < 0);
  check('ya emitido: lo que el canal no guarda no se da',
    (await fetch(`${APP}/api/archivo/${dos.id}?desde=${Date.now() - 3_600_000}&hasta=${Date.now()}`)).status === 404
    && (await fetch(`${APP}/api/archivo/${uno.id}?desde=${Date.now() - 9 * 86_400_000}&hasta=${Date.now() - 8 * 86_400_000}`)).status === 404);
  await guia.context().close();
  const delCanal = await abrir(APP, { guardado: aunDos });
  await delCanal.click('.home-tile-live');
  await delCanal.click('header >> text=Guía');
  await delCanal.click('dialog.guide .guide-pasados');
  const pasados = await delCanal.locator('dialog.guide .prog-row').allTextContents();
  check('ya emitido: la guía del canal lo enseña del más nuevo al más viejo, con su día',
    pasados.length === 2 && /Hoy|Ayer/.test(pasados[0]) && /Ya terminado/.test(pasados[0]) && /Lo de ayer/.test(pasados[1]));
  await delCanal.click('dialog.guide .prog-row >> nth=1');
  await delCanal.click('dialog.guide .prog-emitido');
  check('ya emitido: también se ve desde la guía del canal', await si(delCanal.waitForFunction(() => /Lo de ayer/.test(document.querySelector('header .now').textContent), null, { timeout: 5000 })) && (await seVe(delCanal)));
  await delCanal.context().close();

  // ---- Avisos de programas ----
  const avisa = await abrir(APP);
  await avisa.click('.home-guia');
  await filaDe(avisa, 'Canal Dos').locator('.pa-prog', { hasText: 'Documental' }).click();
  await avisa.click('.pa-detalle .prog-aviso');
  check('avisos: al ponerlo se explica cuándo avisará y se puede quitar',
    /app abierta/.test(await avisa.textContent('.prog-dicho')) && (await avisa.textContent('.pa-detalle .prog-aviso')) === 'Quitar el aviso');
  await avisa.keyboard.press('Escape');
  check('avisos: el programa queda marcado en la guía', await si(avisa.waitForSelector('.pa-prog >> text=🔔', { timeout: 3000 })));
  await avisa.click('.home-btn');
  await avisa.waitForSelector('.home-avisos .home-card');
  check('avisos: el inicio enseña los próximos', /Documental/.test(await avisa.textContent('.home-avisos .home-card')));
  await avisa.click('.home-avisos .home-card');
  await avisa.click('.home-avisos .home-card');
  check('avisos: se quitan desde el inicio pulsando dos veces', await si(avisa.waitForSelector('.home-avisos', { state: 'detached', timeout: 3000 })));
  await avisa.context().close();
  const yaEmpieza = (ch) => ({ 'iptv.avisos': [{ id: ch.id, canal: ch.name, titulo: 'Final de copa', start: Date.now() + 40_000, stop: Date.now() + 3_600_000 }] });
  const suena = await abrir(APP, { guardado: { ...yaEmpieza(dos), 'iptv.tv': '1' } });
  await suena.waitForSelector('.aviso-programa', { timeout: 8000 });
  check('avisos: cuando va a empezar sale encima de lo que se esté viendo, con «Ver ahora» enfocado en la tele',
    /Final de copa.*Empieza a las .* en Canal Dos/.test(await suena.textContent('.aviso-programa'))
    && (await suena.evaluate(() => document.activeElement.className)) === 'aviso-ver');
  await suena.keyboard.press('Enter');
  check('avisos: «Ver ahora» pone el canal', await si(suena.waitForFunction(() => {
    const v = document.querySelector('video');
    return v && /Canal Dos/.test(document.body.textContent) && !document.querySelector('.aviso-programa');
  }, null, { timeout: 8000 })) && (await seVe(suena)));
  await suena.context().close();
  const callado = await abrir(APP, { guardado: { ...yaEmpieza(dos), 'iptv.parental': { sal: 'x', pin: 'y', cats: [`live|${dos.category}`] } } });
  await callado.waitForSelector('.home-tile');
  await callado.waitForTimeout(6500);
  check('avisos: lo bloqueado con el control parental no se anuncia', (await callado.locator('.aviso-programa').count()) === 0);
  await callado.context().close();

  // ---- En inglés ----
  // Se recorre la app y no debe quedar ningún texto suyo en español. Lo del proveedor no cuenta.
  const DEL_PROVEEDOR = /Canal (Uno HD|Dos|Roto)|Deportes|Noticias|Cine español|Dramas|Película de Prueba|Serie de Prueba|Una (película|serie) inventad[^<]*|El (comienzo|regreso)|Nueva temporada|Gran Premio|Tertulia deportiva|Debate & actualidad|Documental|Descripción de [^.]*\.|Ana López|Ya terminado|Lo de ayer|Actor Uno, Actriz Dos|Actriz Tres|Drama, Comedia|Lista 1|Español/g;
  const ESPANOL = /[¿¡«ñáéíóú]|\b(el|la|los|las|de|que|para|con|una|tu|en|más|ver|no se|sin|canal|canales|series? nuevas?|guía|ajustes|inicio|todas?|todos|cerrar|buscar|ahora|después|película|capítulo)\b/i;
  const enIngles = await abrir(APP, { locale: 'en-US', guardado: { 'iptv.recientes': [media(dos), media(peli)], 'iptv.favs': [uno.id] } });
  const restos = [];
  const mirar = async (donde) => {
    await enIngles.waitForTimeout(500);
    const textos = await enIngles.evaluate(() => {
      const raiz = document.querySelector('dialog[open]') || document.body;
      const out = [];
      const w = document.createTreeWalker(raiz, NodeFilter.SHOW_TEXT);
      while (w.nextNode()) if (w.currentNode.parentElement.closest('script,style') === null) out.push(w.currentNode.textContent);
      raiz.querySelectorAll('[title],[placeholder],[aria-label]').forEach((e) => ['title', 'placeholder', 'aria-label'].forEach((a) => out.push(e.getAttribute(a) || '')));
      return out;
    });
    for (const x of textos) if (ESPANOL.test(x.replace(DEL_PROVEEDOR, ''))) restos.push(`${donde}: ${x}`);
  };
  await enIngles.waitForSelector('.home-novedades');
  await mirar('inicio');
  check('inglés: con el aparato en inglés, la app sale en inglés', (await enIngles.textContent('.home h1')) === 'What do you want to watch?'
    && (await enIngles.evaluate(() => document.documentElement.lang)) === 'en');
  await enIngles.click('.ajustes-btn');
  await mirar('ajustes');
  await enIngles.click('dialog.ajustes .parental-abrir');
  await mirar('control parental');
  await enIngles.click('dialog.parental-config .close');
  await enIngles.click('dialog.ajustes > .close');
  await enIngles.click('.perfil-btn');
  await mirar('perfiles');
  await enIngles.click('.perfil-card');
  await enIngles.click('.home-search');
  await enIngles.fill('.buscar input', 'zzz');
  await mirar('buscador');
  await enIngles.click('.home-btn');
  await enIngles.click('.home-guia');
  await enIngles.waitForSelector('.pa-prog');
  await mirar('guía');
  await enIngles.click('.home-btn');
  await enIngles.click('.home-tile-live');
  await enIngles.waitForSelector('.channels li');
  await mirar('en directo');
  await enIngles.click('.sections .tab >> nth=1');
  await enIngles.waitForSelector('.cats li');
  await mirar('películas');
  await enIngles.click('.cats li >> nth=0');
  await enIngles.click('.carteles .channel');
  await enIngles.waitForSelector('dialog.ficha[open]');
  await mirar('ficha');
  await enIngles.click('dialog.ficha .ficha-cerrar');
  await enIngles.click('header >> text=My list');
  await mirar('enlace');
  await enIngles.fill('dialog input[type=password]', 'mala');
  await enIngles.click('dialog button[type=submit]');
  check('inglés: los errores del servidor también salen en inglés', await si(enIngles.waitForSelector('dialog .error >> text=Wrong password. Enter it again.', { timeout: 4000 })));
  await enIngles.fill('dialog input[type=password]', 'adminadmin');
  await enIngles.click('dialog button[type=submit]');
  await enIngles.waitForSelector('dialog input[name=host]');
  await mirar('datos del proveedor');
  await enIngles.click('dialog .close');
  check('inglés: no queda ningún texto en español', restos.length === 0);
  if (restos.length) console.log([...new Set(restos)].join('\n'));
  await enIngles.click('.home-btn');
  await enIngles.click('.ajustes-btn');
  await Promise.all([enIngles.waitForNavigation(), enIngles.selectOption('dialog.ajustes select[name=idioma]', 'es')]);
  check('idioma: en Ajustes se puede elegir español aunque el aparato esté en inglés',
    await si(enIngles.waitForFunction(() => /¿Qué quieres ver?/.test((document.querySelector('.home h1') || {}).textContent), null, { timeout: 5000 })));
  await enIngles.context().close();

  check('sin errores de JavaScript en la página', errors.length === 0);
  if (errors.length) console.log(errors.join('\n'));
  await browser.close();
  const mal = checks.filter((x) => !x).length;
  console.log(`mejoras: ${checks.length - mal}/${checks.length}`);
  process.exit(mal ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
