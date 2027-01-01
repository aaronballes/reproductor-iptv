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

  // ---- Filtro por categoría dentro de la lista de películas ----
  const conFiltro = async (page) => {
    await largos(page);
    await page.route('**/api/channels?*section=movie*', (r) => {
      const u = new URL(r.request().url());
      const cat = u.searchParams.get('category') || 'Todas';
      const q = u.searchParams.get('q') || '';
      const items = [1, 2, 3, 4, 5, 6].map((n) => ({ ...peli, id: `p${n}${LARGOS.indexOf(cat)}`, name: `${q || 'Peli'} ${n} de ${cat}`, category: cat }));
      return r.fulfill({ json: { total: items.length, items } });
    });
  };
  const primera = (page, texto) =>
    si(page.waitForFunction((x) => (document.querySelector('.carteles .name') || {}).textContent === x, texto, { timeout: 5000 }));
  const entero = (page, sel) => page.evaluate((x) => [...document.querySelectorAll(x)].every((n) =>
    n.scrollWidth <= n.clientWidth + 1 && n.getBoundingClientRect().right <= innerWidth && n.getBoundingClientRect().height > 0), sel);
  const LARGA = LARGOS[1];
  let filtroBien = true;
  for (const [donde, viewport, guardado] of [
    ['móvil', { width: 360, height: 740 }, {}],
    ['ordenador viendo algo', { width: 1280, height: 720 }, { 'iptv.current': media(uno) }],
    ['ordenador', { width: 1280, height: 720 }, {}],
  ]) {
    const p = await abrir(APP, { viewport, guardado, antes: conFiltro });
    await p.click('.home-tile-movie');
    await p.click('.cats li >> text="Cine"');
    const antes = await primera(p, 'Peli 1 de Cine');
    await p.click('.filtro-cat');
    await p.waitForSelector('dialog.filtro-cats[open]');
    const lista = await p.evaluate(() => ({
      n: document.querySelectorAll('.filtro-op').length,
      on: document.querySelector('.filtro-op.on .name').textContent,
      columnas: new Set([...document.querySelectorAll('.filtro-op')].map((b) => b.getBoundingClientRect().left)).size,
    }));
    const enteros = await entero(p, '.filtro-op .name');
    if (process.env.CAPTURAS) await p.screenshot({ path: `${process.env.CAPTURAS}/filtro-abierto-${donde.replace(/ /g, '-')}.png` });
    await p.click(`.filtro-op >> text="${LARGA}"`);
    const despues = await primera(p, `Peli 1 de ${LARGA}`);
    const boton = (await p.textContent('.filtro-cat strong')) === LARGA && (await entero(p, '.filtro-cat strong, .filtro-cat, .orden'));
    if (process.env.CAPTURAS) await p.screenshot({ path: `${process.env.CAPTURAS}/filtro-${donde.replace(/ /g, '-')}.png` });
    // Lo escrito en el buscador se queda al cambiar de categoría.
    await p.fill('input[type=search]', 'Luna');
    await p.click('.filtro-cat');
    await p.click('.filtro-op >> text="Todas"');
    const buscando = await primera(p, 'Luna 1 de Todas');
    const bien = antes && lista.n === 7 && lista.on === 'Cine' && (donde !== 'móvil' || lista.columnas === 1) && enteros && despues && boton && buscando;
    if (!bien) console.log(`filtro, ${donde}:`, JSON.stringify({ antes, lista, enteros, despues, boton, buscando }));
    filtroBien = filtroBien && bien;
    await p.context().close();
  }
  check('filtro por categoría: se cambia sin salir de la lista, con los nombres enteros y sin perder la búsqueda', filtroBien);

  const mando = await abrir(APP, { viewport: { width: 960, height: 540 }, guardado: { 'iptv.tv': '1' }, antes: conFiltro });
  await mando.click('.home-tile-movie');
  await mando.click('.cats li >> text="Cine"');
  await primera(mando, 'Peli 1 de Cine');
  const foco = () => mando.evaluate(() => { const a = document.activeElement; return a ? `${a.className}|${a.textContent}` : ''; });
  const tecla = async (k) => { await mando.keyboard.press(k); await mando.waitForTimeout(80); };
  const hasta = async (k, x) => { for (let i = 0; i < 6 && !(await foco()).includes(x); i++) await tecla(k); return (await foco()).includes(x); };
  await si(mando.waitForFunction(() => /Peli 1/.test(document.activeElement.textContent), null, { timeout: 3000 }));
  await tecla('ArrowUp');
  const llega = await hasta('ArrowRight', 'filtro-cat');
  await tecla('Enter');
  const enLaSuya = (await foco()).startsWith('filtro-op on|Cine');
  if (process.env.CAPTURAS) await mando.screenshot({ path: `${process.env.CAPTURAS}/filtro-abierto-tele.png` });
  await tecla('Escape');
  const cierra = (await mando.locator('dialog[open]').count()) === 0 && (await foco()).startsWith('filtro-cat');
  await tecla('Enter');
  const sube = await hasta('ArrowUp', LARGA);
  await tecla('Enter');
  const cambia = await primera(mando, `Peli 1 de ${LARGA}`);
  const enPrimera = await si(mando.waitForFunction((x) => document.activeElement.textContent.includes(x), `Peli 1 de ${LARGA}`, { timeout: 3000 }));
  if (process.env.CAPTURAS) await mando.screenshot({ path: `${process.env.CAPTURAS}/filtro-tele.png` });
  await tecla('Escape');
  await mando.waitForSelector('.cats');
  await mando.waitForTimeout(200);
  const alVolver = (await foco()).includes(LARGA);
  check('filtro por categoría, con el mando: se abre en la que se ve, «atrás» lo cierra y OK lleva a la primera película',
    llega && enLaSuya && cierra && sube && cambia && enPrimera && alVolver);
  if (!(llega && enLaSuya && cierra && sube && cambia && enPrimera && alVolver))
    console.log(JSON.stringify({ llega, enLaSuya, cierra, sube, cambia, enPrimera, alVolver }));
  await mando.context().close();

  // ---- Las flechas por una lista grande de películas ----
  const muchas = async (page) => {
    await largos(page);
    await page.route('**/api/channels?*section=movie*', async (r) => {
      const desde = Number(new URL(r.request().url()).searchParams.get('offset') || 0);
      const todas = Array.from({ length: 250 }, (_, i) => ({ ...peli, id: `g${i}`, name: `Peli ${i}${i % 3 ? '' : ' con un título bastante más largo'}` }));
      if (desde) await new Promise((ok) => setTimeout(ok, 150));
      return r.fulfill({ json: { total: 250, items: todas.slice(desde, desde + 100) } });
    });
  };
  const grande = await abrir(APP, { viewport: { width: 960, height: 540 }, guardado: { 'iptv.tv': '1' }, antes: muchas });
  await grande.click('.home-tile-movie');
  await grande.locator('.cats .channel', { hasText: /^Cine/ }).focus();
  await grande.keyboard.press('Enter');
  await si(grande.waitForFunction(() => /^(★.*)?Peli 0 /.test(document.activeElement.textContent) && document.activeElement !== document.body, null, { timeout: 5000 }));
  const dondeEsta = () => grande.evaluate(() => {
    const m = /Peli (\d+)/.exec(document.activeElement.textContent);
    return m ? Number(m[1]) : document.activeElement.className || document.activeElement.type;
  });
  const pulsa = async (k, veces = 1) => {
    const sitios = [];
    for (let i = 0; i < veces; i++) { await grande.keyboard.press(k); await grande.waitForTimeout(40); sitios.push(await dondeEsta()); }
    return sitios.join();
  };
  const porFila = await grande.evaluate(() => {
    const li = [...document.querySelectorAll('.carteles li')];
    return li.filter((x) => x.getBoundingClientRect().top === li[0].getBoundingClientRect().top).length;
  });
  await pulsa('ArrowRight', 3);
  const bajar = await pulsa('ArrowDown', 6);
  const derecha = await pulsa('ArrowRight', 2);
  const izquierda = await pulsa('ArrowLeft', 2);
  const subir = await pulsa('ArrowUp', 6);
  const recto = [1, 2, 3, 4, 5, 6].map((n) => 3 + n * porFila);
  check('tele: ▲▼ por las carátulas van rectos, sin irse a la de al lado',
    porFila > 3 && bajar === recto.join() && subir === recto.slice(0, 5).reverse().concat([3]).join());
  const abajo = 3 + 6 * porFila;
  check('tele: ◀▶ pasan a la carátula de al lado también en las filas de abajo',
    derecha === [abajo + 1, abajo + 2].join() && izquierda === [abajo + 1, abajo].join());
  // Las 250 están en tres tandas: llegan solas y no se pasa por «Ver más» ni se vuelve arriba.
  await pulsa('ArrowDown', Math.ceil(250 / porFila) + 6);
  const alFinal = await dondeEsta();
  check('tele: al bajar llegan más películas solas, hasta la última', alFinal >= 250 - porFila && (await grande.locator('.carteles > li').count()) === 250);
  console.log('recorrido:', porFila, '|', bajar, '|', derecha, '|', izquierda, '|', subir, '|', alFinal);
  await grande.focus('input[type=search]');
  const sale = await pulsa('ArrowLeft');
  await grande.focus('input[type=search]');
  await grande.keyboard.type('ab');
  const dentro = await pulsa('ArrowLeft');
  check('tele: con ◀ se sale del buscador si no hay texto por el que moverse', /^tab/.test(sale) && dentro === 'search');
  await grande.context().close();

  const conPin = await abrir(APP, { guardado: { 'iptv.parental': { sal: 'x', pin: 'y', cats: [`movie|${LARGA}`] } }, antes: conFiltro });
  await conPin.click('.home-tile-movie');
  await conPin.click('.cats li >> text="Cine"');
  await conPin.click('.filtro-cat');
  await conPin.click(`.filtro-op >> text=${LARGA}`);
  check('filtro por categoría: una bloqueada con el control parental pide el PIN',
    (await si(conPin.waitForSelector('dialog.pin[open]', { timeout: 3000 }))) && (await conPin.textContent('.filtro-cat strong')) === 'Cine');
  await conPin.context().close();

  // ---- Listas enormes, volver a donde se estaba y fallos del proveedor, con el mando ----
  const TELE = { viewport: { width: 960, height: 540 }, guardado: { 'iptv.tv': '1' } };
  const MIL = { live: 1000, movie: 300, series: 300 };
  const enormes = async (page) => {
    page.pedidas = [];
    await page.route('**/api/categories?*', (r) => {
      const s = new URL(r.request().url()).searchParams.get('section');
      return r.fulfill({ json: { total: MIL[s], totals: MIL, categories: [{ name: `Grupo ${s}`, count: MIL[s] }] } });
    });
    await page.route('**/api/channels?*', (r) => {
      const q = new URL(r.request().url()).searchParams;
      const s = q.get('section');
      if (q.get('ids')) return r.fulfill({ json: { total: 0, items: [] } });
      const desde = Number(q.get('offset') || 0);
      const n = Number(q.get('limit') || 100);
      if (s === 'live') page.pedidas.push(desde);
      const base = s === 'movie' ? peli : s === 'live' ? uno : { ...peli, section: 'series' };
      const items = Array.from({ length: Math.min(n, MIL[s] - desde) }, (_, i) => ({ ...base, id: `${s}${desde + i}`, name: `${s} ${desde + i}` }));
      return r.fulfill({ json: { total: MIL[s], items } });
    });
    await page.route('**/api/series/*', (r) =>
      r.fulfill({ json: { episodes: [1, 2, 3].map((n) => ({ id: `e${n}`, name: `Capítulo ${n}`, season: 1, episode: n, kind: 'file' })) } }));
  };
  const mill = await abrir(APP, { ...TELE, antes: enormes });
  const enfocado = (p) => p.evaluate(() => {
    const a = document.activeElement;
    return ((a.querySelector('.name, .home-label, .home-card-name') || a).textContent || '').trim() || a.nodeName;
  });
  const queEste = (p, texto) => si(p.waitForFunction((x) => {
    const a = document.activeElement;
    return ((a.querySelector('.name, .home-label, .home-card-name') || a).textContent || '').trim() === x;
  }, texto, { timeout: 4000 }));
  await mill.waitForSelector('.home-novedades');
  await mill.focus('.home-tile-series');
  await mill.keyboard.press('Enter');
  await mill.waitForSelector('.cats li');
  await mill.keyboard.press('Enter');
  await queEste(mill, 'series 0');
  for (const k of ['ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowRight']) { await mill.keyboard.press(k); await mill.waitForTimeout(40); }
  const serieElegida = await enfocado(mill);
  await mill.keyboard.press('Enter');
  await mill.waitForSelector('dialog.ficha[open]');
  await mill.keyboard.press('Enter');
  const enCapitulos = await queEste(mill, 'Capítulo 1');
  await mill.keyboard.press('Escape');
  check('tele: al volver de los capítulos se sigue en la serie en la que se estaba, no en la primera',
    enCapitulos && serieElegida !== 'series 0' && (await queEste(mill, serieElegida)));
  await mill.keyboard.press('Escape');
  await mill.waitForSelector('.cats li');
  await mill.keyboard.press('Escape');
  check('tele: al volver al inicio el foco está en lo que se había elegido, no siempre en «TV en directo»', await queEste(mill, 'Series'));
  await mill.focus('.home-novedades .home-card >> nth=3');
  const novedad = await enfocado(mill);
  await mill.keyboard.press('Enter');
  await mill.waitForSelector('dialog.ficha[open]');
  await mill.keyboard.press('Escape');
  for (let i = 0; i < 4 && !(await mill.locator('.home-tile').count()); i++) { await mill.keyboard.press('Escape'); await mill.waitForTimeout(150); }
  check('tele: también al volver de una novedad del inicio', await queEste(mill, novedad));
  // La lista de canales sigue sola y las flechas solo miran lo de alrededor.
  await mill.focus('.home-tile-live');
  await mill.keyboard.press('Enter');
  await queEste(mill, 'live 0');
  for (let i = 0; i < 250; i++) await mill.keyboard.press('ArrowDown');
  const alBajar = await enfocado(mill);
  check('tele: en una lista larga de canales llegan más solos al bajar, sin pararse en «Ver más»',
    alBajar === 'live 250' && (await mill.locator('.channels > li').count()) >= 300);
  if (alBajar !== 'live 250') console.log('  al bajar:', alBajar);
  const miradas = await mill.evaluate(() => {
    const de = Element.prototype.getBoundingClientRect;
    let n = 0;
    Element.prototype.getBoundingClientRect = function () { n++; return de.call(this); };
    document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    Element.prototype.getBoundingClientRect = de;
    return n;
  });
  check('tele: con cientos de canales, una flecha no mide la lista entera', miradas < 220 && (await enfocado(mill)) === 'live 251');
  const vista = await mill.evaluate(() => {
    const a = document.activeElement;
    const ayuda = document.querySelector('aside .hint');
    const r = document.createRange();
    r.selectNodeContents(ayuda);
    const lista = [...document.querySelectorAll('aside .channels, aside .more')].pop().getBoundingClientRect();
    return { numero: getComputedStyle(a.querySelector('.num')).color === getComputedStyle(a).color, hueco: r.getBoundingClientRect().top - lista.bottom };
  });
  check('tele: el número del canal enfocado se lee como su nombre, y la ayuda de abajo no va pegada a la lista', vista.numero && vista.hueco >= 6);
  if (!vista.numero || vista.hueco < 6) console.log('  vista:', JSON.stringify(vista));
  await mill.context().close();

  // Todo botón enfocado tiene que distinguirse de los demás, también los naranjas.
  const marcados = await abrir(APP, { ...TELE, guardado: { 'iptv.tv': '1' } });
  await marcados.click('.ajustes-btn');
  const sinMarca = () => marcados.evaluate(() => [...document.querySelectorAll('dialog[open] button')].filter((b) => {
    b.blur();
    const fondo = getComputedStyle(b).backgroundColor;
    b.focus();
    const s = getComputedStyle(b);
    const borde = s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2 && s.outlineColor !== s.backgroundColor;
    return s.backgroundColor === fondo && !borde && s.boxShadow === 'none';
  }).map((b) => b.textContent));
  const enAjustes = await sinMarca();
  await marcados.keyboard.press('Escape');
  await marcados.click('.home-tile-movie');
  await marcados.click('.cats li >> nth=0');
  await marcados.click('.carteles .channel');
  await marcados.waitForSelector('dialog.ficha[open]');
  const enFicha = await sinMarca();
  check('tele: el botón enfocado siempre se distingue, también en los de color', !enAjustes.length && !enFicha.length);
  if (enAjustes.length + enFicha.length) console.log('  sin marca:', enAjustes.join(), '|', enFicha.join());
  await marcados.context().close();

  // El proveedor no responde: se dice, el mando tiene dónde estar y se puede reintentar.
  let caido = true;
  const cae = (page) => page.route(/\/api\/(channels|categories)\?/, (r) => (caido ? r.fulfill({ status: 502, json: { error: 'El proveedor no responde' } }) : r.fallback()));
  const fallo = await abrir(APP, { ...TELE, antes: cae });
  for (const [donde, boton, bien] of [['la lista', '.home-tile-live', '.channels li'], ['la guía', '.home-guia', '.pa-fila']]) {
    caido = true;
    await fallo.click(boton);
    const ofrece = await si(fallo.waitForFunction(() => document.activeElement.classList.contains('reintentar'), null, { timeout: 4000 }));
    caido = false;
    await fallo.keyboard.press('Enter');
    check(`fallo del proveedor: en ${donde} el foco está en «Reintentar» y al pulsarlo carga`, ofrece && (await si(fallo.waitForSelector(bien, { timeout: 5000 }))));
    await fallo.keyboard.press('Escape');
    await fallo.keyboard.press('Escape');
    await fallo.waitForSelector('.home-tile');
  }
  await fallo.context().close();

  const estrecho = await abrir(APP, { viewport: { width: 360, height: 640 }, guardado: { 'iptv.recientes': [media(dos)] } });
  await estrecho.click('.home-tile-live');
  await estrecho.waitForSelector('.channels li');
  check('móvil: en la cabecera se lee el nombre de lo que se ve, no solo su primera letra',
    await si(estrecho.waitForFunction(() => {
      const n = document.querySelector('.app > header .now');
      return /Canal Dos/.test(n.textContent) && n.clientWidth >= 80;
    }, null, { timeout: 4000 })));
  await estrecho.context().close();

  // Respuestas que llegan tarde, cuando ya se ha pasado a otra sección.
  const tarde = async (page) => {
    await page.route('**/api/categories?section=live', async (r) => { await new Promise((ok) => setTimeout(ok, 1200)); await r.continue().catch(() => {}); });
    await page.route('**/api/series/*', async (r) => { await new Promise((ok) => setTimeout(ok, 1200)); await r.continue().catch(() => {}); });
  };
  const lenta = await abrir(APP, { antes: tarde });
  await lenta.click('.home-tile-live');
  await lenta.click('.sections .tab >> nth=1');
  await lenta.waitForSelector('.cats li >> text=Cine español');
  await lenta.waitForTimeout(1500);
  check('secciones: las categorías que llegan tarde no se ponen en la sección de ahora',
    /Cine español/.test(await lenta.textContent('.cats')) && !/Deportes/.test(await lenta.textContent('.cats')));
  await lenta.click('.sections .tab >> nth=2');
  await lenta.click('.cats li >> nth=0');
  await lenta.click('.carteles .channel');
  await lenta.click('dialog.ficha .ficha-ver');
  const avisaCarga = await si(lenta.waitForSelector('.abriendo', { timeout: 1000 }));
  await lenta.click('.sections .tab >> nth=0');
  await lenta.waitForTimeout(1600);
  check('series: mientras llegan los capítulos se dice, y si se ha ido a otra sección no se abren encima',
    avisaCarga && (await lenta.locator('.episodes').count()) === 0);
  const sinNombre = await lenta.evaluate(() => [...document.querySelectorAll('aside input, aside select')].filter((e) => !e.getAttribute('aria-label')).length);
  check('accesibilidad: el buscador y los desplegables de la lista tienen nombre', sinNombre === 0);
  await lenta.context().close();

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
