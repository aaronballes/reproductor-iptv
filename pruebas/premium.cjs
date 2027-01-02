// Premium en el navegador, con la app de Android y la tienda de mentira: la ventana de compra en Google
// Play y en Amazon, lo que dice en cada caso y qué pasa cuando se acaba la prueba. No compra nada.
// Lo lanza probar.sh. Los dos Premium.java se prueban aparte (premium.sh).
const zlib = require('zlib');
const { chromium } = require('playwright');
const APP = process.env.PREMIUM_APP || 'http://127.0.0.1:3111';
const PROVEEDOR = process.env.PREMIUM_PROVEEDOR || 'http://127.0.0.1:4020';
const CAPTURAS = process.env.CAPTURAS;
const DIA = 86400000;

const checks = [];
const check = (name, ok) => { checks.push(ok); console.log(`${ok ? '✔' : '✘'} ${name}`); };
const si = (promesa) => promesa.then(() => true, () => false);
const TELE = { width: 960, height: 540 };
const MOVIL = { width: 360, height: 640 };

(async () => {
  const browser = await chromium.launch({ args: ['--no-proxy-server'] });
  const errors = [];

  const abrir = async (premium, { tele = true, idioma = 'es', guardado = {}, compartiendo = false } = {}) => {
    const ctx = await browser.newContext({ viewport: tele ? TELE : MOVIL, serviceWorkers: 'block', hasTouch: !tele, locale: idioma === 'en' ? 'en-GB' : 'es-ES' });
    const p = await ctx.newPage();
    p.setDefaultTimeout(10000);
    p.on('pageerror', (e) => errors.push(String(e)));
    await p.addInitScript(({ inicial, tele, guardado, compartiendo, host }) => {
      window.__premium = inicial;
      window.__pedido = [];
      window.__compartir = compartiendo;
      const wifi = () => JSON.stringify({ pedido: window.__compartir, activo: window.__compartir, direccion: 'http://192.168.1.40:8088', pin: '1234', error: '' });
      const pedir = (que) => {
        window.__pedido.push(que);
        window.__tienda({ ocupado: que, error: '', aviso: '' });
      };
      // Como Premium.java: guarda el estado y avisa a la página.
      window.__tienda = (cambio) => {
        window.__premium = { ...window.__premium, ...cambio };
        window.iptvPremium(JSON.stringify(window.__premium));
      };
      window.IPTVNativo = {
        reproducir: () => {}, actualizacion: () => '', actualizar: () => {}, esTele: () => tele, tienda: () => true,
        premium: () => JSON.stringify(window.__premium),
        comprarPremium: () => pedir('comprar'),
        restaurarPremium: () => pedir('restaurar'),
        estadoCompartir: wifi,
        compartir: (v) => { window.__compartir = v === true || v === 'true'; return wifi(); },
        nuevoPin: wifi,
      };
      localStorage.setItem('iptv.fuente', JSON.stringify({ kind: 'xtream', host, user: 'u', pass: 'p', m3u: '' }));
      if (!localStorage.getItem('puesto')) for (const k in guardado) localStorage.setItem(k, JSON.stringify(guardado[k]));
      localStorage.setItem('puesto', '1');
    }, {
      inicial: { tienda: 'google', comprado: false, hasta: Date.now() - DIA, precio: '4,99 €', pendiente: false, ocupado: '', aviso: '', error: '', ...premium },
      tele, guardado, compartiendo, host: PROVEEDOR,
    });
    await p.route('**/nativo/get?**', async (route) => {
      const res = await fetch(new URL(route.request().url()).searchParams.get('u')).catch(() => null);
      if (!res) return route.fulfill({ status: 502, body: '' });
      let body = Buffer.from(await res.arrayBuffer());
      if (body[0] === 0x1f && body[1] === 0x8b) body = zlib.gunzipSync(body);
      return route.fulfill({ status: res.status, body, headers: { 'content-type': res.headers.get('content-type') || 'text/plain' } });
    });
    await p.goto(APP);
    return p;
  };
  const ventana = async (premium, opciones) => {
    const p = await abrir(premium, opciones);
    await p.waitForSelector('.home-tile');
    await p.click('.premium-btn');
    await p.waitForSelector('dialog.premium[open]');
    return p;
  };
  const foto = async (p, nombre) => CAPTURAS && p.screenshot({ path: `${CAPTURAS}/${nombre}.png` });
  const texto = (p) => p.textContent('dialog.premium');
  const tienda = (p, cambio) => p.evaluate((c) => window.__tienda(c), cambio);
  const enfocado = (p) => p.evaluate(() => document.activeElement.className);
  /** Nada se sale por los lados, no hay letra diminuta y lo de comprar se ve entero sin moverse. */
  const cabe = (p) => p.evaluate(() => {
    const d = document.querySelector('dialog.premium');
    const r = d.getBoundingClientRect();
    const b = document.querySelector('.premium-comprar').getBoundingClientRect();
    const letra = Math.min(...Array.prototype.map.call(d.querySelectorAll('p, li, button'), (e) => parseFloat(getComputedStyle(e).fontSize)));
    return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight && d.scrollWidth <= d.clientWidth
      && b.top >= r.top && b.bottom <= r.bottom && letra >= 12;
  });
  const entera = (p) => p.evaluate(() => { const d = document.querySelector('dialog.premium'); return d.scrollHeight <= d.clientHeight + 1; });

  for (const [id, nombre, otra] of [['google', 'Google Play', /Amazon/], ['amazon', 'Amazon', /Google|Chromecast/]]) {
    for (const [tele, donde] of [[true, 'tele 960x540'], [false, 'móvil 360x640']]) {
      for (const idioma of ['es', 'en']) {
        const p = await ventana({ tienda: id }, { tele, idioma });
        const d = await texto(p);
        check(`${nombre}, ${donde}, ${idioma}: cabe, se lee y el botón de comprar queda a la vista y enfocado`,
          await cabe(p) && /premium-comprar/.test(await enfocado(p)) && (!tele || await entera(p)));
        check(`${nombre}, ${donde}, ${idioma}: dice el precio, que es un solo pago y que vuelve en otros aparatos, sin nombrar la otra tienda`,
          (idioma === 'es'
            ? /Comprar por 4,99 €/.test(d) && /Un solo pago, sin suscripción/.test(d) && /vuelve sola en tus otros aparatos/.test(d) && /Ya lo he comprado/.test(d)
            : /Buy for 4,99 €/.test(d) && /One-time payment/.test(d) && /comes back by itself/.test(d) && /I already bought it/.test(d) && !/Comprar|prueba|cuenta/.test(d))
          && !otra.test(d));
        await foto(p, `premium-${id}-${tele ? 'tele' : 'movil'}-${idioma}`);
        await p.context().close();
      }
    }

    const p = await ventana({ tienda: id, precio: '' });
    check(`${nombre}: sin precio todavía, se puede comprar y dice que se verá antes de pagar`,
      new RegExp(`Comprar en ${nombre}`).test(await p.textContent('.premium-comprar')) && /Verás el precio antes de pagar/.test(await texto(p)));
    await tienda(p, { precio: '5,99 US$' });
    check(`${nombre}: cuando llega el precio se pone solo, tal como lo da la tienda`,
      await si(p.waitForSelector('.premium-comprar >> text=Comprar por 5,99 US$')));

    await p.keyboard.press('Enter');
    await p.keyboard.press('Enter');
    check(`${nombre}: «Comprar» dos veces seguidas pide un solo pago, dice que se abre y no pierde el foco`,
      await si(p.waitForSelector('.premium-comprar >> text=Abriendo el pago…'))
      && (await p.evaluate(() => window.__pedido.join())) === 'comprar' && /premium-comprar/.test(await enfocado(p)));
    await tienda(p, { ocupado: '' });
    check(`${nombre}: al cancelar vuelve el botón, sin ningún mensaje de error`,
      await si(p.waitForSelector('.premium-comprar >> text=Comprar por')) && (await p.locator('dialog.premium .premium-mensajes p').count()) === 0);

    await p.keyboard.press('Enter');
    // El más largo de los que da Premium.java.
    const ERROR = 'Google Play no puede cobrar en este aparato. Abre Play Store, mira que tengas una cuenta puesta, un método de pago y la tienda al día, y vuelve a intentarlo.';
    await tienda(p, { ocupado: '', error: ERROR });
    check(`${nombre}: si falla, lo dice a la vista y se puede repetir`,
      await si(p.waitForSelector('dialog.premium .error >> text=vuelve a intentarlo')) && await entera(p)
      && /premium-comprar/.test(await enfocado(p)));
    await foto(p, `premium-${id}-error`);

    await p.keyboard.press('ArrowDown');
    check(`${nombre}: con el mando, abajo se llega a «Ya lo he comprado» y a su derecha, a «Cerrar»`,
      /premium-restaurar/.test(await enfocado(p))
      && await p.keyboard.press('ArrowRight').then(() => enfocado(p)).then((c) => /close/.test(c))
      && await p.keyboard.press('ArrowLeft').then(() => enfocado(p)).then((c) => /premium-restaurar/.test(c)));
    await p.keyboard.press('Enter');
    check(`${nombre}: «Ya lo he comprado» dice que está mirando y quita el error de antes`,
      await si(p.waitForSelector('.premium-restaurar >> text=Mirando tu cuenta…')) && (await p.locator('dialog.premium .error').count()) === 0
      && (await p.evaluate(() => window.__pedido.join())) === 'comprar,comprar,restaurar');
    await tienda(p, { ocupado: '', aviso: 'No hay ninguna compra de Premium en la cuenta de este aparato.' });
    check(`${nombre}: y si no hay compra, lo explica sin ponerlo como un error`,
      await si(p.waitForSelector('dialog.premium .premium-aviso >> text=No hay ninguna compra')) && (await p.locator('dialog.premium .error').count()) === 0);
    await foto(p, `premium-${id}-restaurar`);

    await p.evaluate(() => window.iptvAtras());
    await p.click('.premium-btn');
    check(`${nombre}: al abrir la ventana otra vez no sale el mensaje de la anterior`,
      await si(p.waitForSelector('dialog.premium[open]')) && (await p.locator('dialog.premium .premium-mensajes p').count()) === 0);

    await tienda(p, { pendiente: true });
    check(`${nombre}: pago pendiente: lo dice y no da Premium por activado`,
      await si(p.waitForSelector('dialog.premium .notice >> text=Premium se activará solo')) && !/Ya tienes Premium/.test(await texto(p)));
    await foto(p, `premium-${id}-pendiente`);
    await tienda(p, { pendiente: false, comprado: true });
    check(`${nombre}: al aprobarse da las gracias, quita los botones de compra y el foco pasa a «Cerrar»`,
      await si(p.waitForFunction(() => /Ya tienes Premium/.test(document.querySelector('dialog.premium').textContent)
        && !document.querySelector('.premium-comprar, .premium-restaurar') && /close/.test(document.activeElement.className))));
    await foto(p, `premium-${id}-comprado`);
    await p.evaluate(() => window.iptvAtras());
    check(`${nombre}: y el botón de Premium desaparece del inicio`, (await p.locator('.premium-btn').count()) === 0);
    await p.context().close();
  }

  const movil = await ventana({}, { tele: false });
  for (const que of ['.premium-restaurar', '.premium-comprar']) {
    await movil.click(que);
    await tienda(movil, { ocupado: '', error: `No se ha podido conectar (${que}). Revisa la conexión.` });
    await movil.waitForSelector(`dialog.premium .error >> text=${que}`);
    check(`en el móvil, el mensaje queda a la vista al pulsar ${que}`, await si(movil.waitForFunction(() => {
      const d = document.querySelector('dialog.premium').getBoundingClientRect();
      const e = document.querySelector('dialog.premium .error').getBoundingClientRect();
      return e.top >= d.top && e.bottom <= d.bottom;
    })));
  }
  await foto(movil, 'premium-google-movil-error');
  await movil.context().close();

  // Reloj del aparato mal puesto.
  const reloj = await abrir({ hasta: Date.now() + 3000 * DIA });
  await reloj.waitForSelector('.home-tile');
  check('con el reloj mal puesto no promete miles de días de prueba', /prueba, 7 d/.test(await reloj.textContent('.premium-btn')));
  await reloj.context().close();

  // Aviso antes de acabar: una línea en el inicio, solo al final y sin tapar nada.
  const pronto = await abrir({ hasta: Date.now() + 5 * DIA });
  await pronto.waitForSelector('.home-tile');
  check('con días de sobra, el inicio no avisa de que la prueba se acaba', (await pronto.locator('.premium-acaba').count()) === 0);
  await pronto.context().close();
  for (const tele of [true, false]) {
    const fin = await abrir({ hasta: Date.now() + 0.5 * DIA }, { tele });
    await fin.waitForSelector('.home-tile');
    check(`el último día el inicio lo avisa en una línea, sin ventana ni robar el foco (${tele ? 'tele' : 'móvil'})`,
      /menos de un día. No se cobra nada/.test(await fin.textContent('.premium-acaba')) && (await fin.locator('dialog[open]').count()) === 0
      && /home-tile/.test(await enfocado(fin)) && await fin.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await foto(fin, `premium-ultimo-dia-${tele ? 'tele' : 'movil'}`);
    await fin.context().close();
  }

  // Se acaba la prueba con la app abierta, con perfiles, lo guardado, el PIN y la wifi compartida puestos.
  const guardado = {
    'iptv.perfiles': [{ id: 'principal', nombre: 'Ana', color: 0 }, { id: 'p2', nombre: 'Luis', color: 1 }],
    'iptv.favs': ['1'], 'iptv.p.p2.favs': ['2'], 'iptv.despues': ['m1'],
    'iptv.parental': { sal: 'x', pin: 'resumen', cats: ['movie|Estrenos', 'live|Generales'] },
  };
  const acaba = await abrir({ hasta: Date.now() + DIA / 2 }, { guardado, compartiendo: true });
  await acaba.click('.perfil-card >> text=Luis');
  await acaba.waitForSelector('.home-tile');
  const lo = () => acaba.evaluate((ks) => JSON.stringify(ks.map((k) => JSON.parse(localStorage.getItem(k)))), Object.keys(guardado));
  const antes = await lo();
  await tienda(acaba, { hasta: Date.now() - 1000 });
  check('al acabar la prueba con la app abierta, el inicio se entera sin cerrar lo que se está viendo',
    await si(acaba.waitForFunction(() => document.querySelector('.premium-btn').textContent === 'Premium' && !document.querySelector('.premium-acaba')))
    && (await acaba.locator('dialog[open]').count()) === 0);
  check('no se borra nada: perfiles, favoritos, «ver más tarde» y control parental siguen guardados', (await lo()) === antes);
  await acaba.click('.ajustes-btn');
  await acaba.click('.parental-abrir');
  check('el control parental sigue puesto y pide el PIN, no que se compre Premium',
    /Activado/.test(await acaba.textContent('.parental')) && await si(acaba.waitForSelector('dialog.pin[open]')) && (await acaba.locator('dialog.premium').count()) === 0);
  await acaba.click('dialog.pin .close');
  await acaba.click('dialog.ajustes .close');
  await acaba.click('.compartir-btn');
  check('lo que se compartía en la wifi se puede apagar sin pagar',
    await si(acaba.waitForSelector('dialog.compartir[open]'))
    && await acaba.click('.compartir-boton').then(() => acaba.evaluate(() => window.__compartir === false)));
  await acaba.click('dialog.compartir .close');
  await acaba.click('.compartir-btn');
  check('pero no volver a encenderlo', await si(acaba.waitForSelector('dialog.premium .premium-motivo >> text=Ver en la tele')));
  check('y la ventana dice que lo guardado no se ha borrado', /no se ha borrado/.test(await texto(acaba)));
  await acaba.evaluate(() => window.iptvAtras());
  await acaba.click('.perfil-btn');
  await acaba.click('.perfil-card >> text=Luis');
  check('el segundo perfil se ve, pero explica que es de Premium', await si(acaba.waitForSelector('dialog.premium .premium-motivo >> text=varios perfiles')));
  await tienda(acaba, { comprado: true });
  await acaba.waitForSelector('dialog.premium .notice');
  await acaba.evaluate(() => window.iptvAtras());
  await acaba.click('.perfil-card >> text=Luis');
  check('y al comprar vuelve tal como estaba', await si(acaba.waitForSelector('.home-tile')) && (await lo()) === antes);
  await acaba.context().close();

  // Con una app de Android que aún no sabe restaurar, no se ofrece un botón que no hace nada.
  const vieja = await abrir({});
  await vieja.waitForSelector('.home-tile');
  await vieja.evaluate(() => { delete window.IPTVNativo.restaurarPremium; });
  await vieja.click('.premium-btn');
  check('sin la parte de Android para restaurar, el botón no sale', (await vieja.locator('.premium-restaurar').count()) === 0);
  await vieja.context().close();

  check('sin errores en la página', errors.length === 0);
  if (errors.length) console.log(errors.join('\n'));
  await browser.close();
  console.log(`Premium: ${checks.filter(Boolean).length}/${checks.length}`);
  process.exit(checks.every(Boolean) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
