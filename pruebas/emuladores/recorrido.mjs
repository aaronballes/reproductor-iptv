// Recorre la app de verdad en un emulador (móvil o tele), con el proveedor falso, y comprueba que
// responde, que no se va de la pantalla y que sigue viva. Lo lanza ejecutar.sh.
// La página se mira por las herramientas de desarrollo del WebView (solo en los APK de prueba);
// en la tele, todo lo que se pulsa es con las teclas del mando.
import { execFileSync, execSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const { ADB, SALIDA } = process.env;
const APP = 'es.teleteca.app';
const MINUTOS = Number(process.env.MINUTOS || 2);
const zz = (ms) => new Promise((ok) => setTimeout(ok, ms));
const t0 = Date.now();
const log = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(1).padStart(6), ...a);
let fallos = 0;
let bien = 0;
const check = (que, ok, detalle = '') => {
  if (ok) bien++;
  else fallos++;
  log(ok ? '✔' : '✘', que, ok ? '' : detalle);
};

/** La página de dentro de la app. */
class Pagina {
  static async abrir(puerto) {
    for (let i = 0; i < 60; i++) {
      try {
        const lista = await (await fetch(`http://127.0.0.1:${puerto}/json`)).json();
        const p = lista.find((x) => x.type === 'page' && x.url.includes('index.html'));
        if (p) {
          const ws = new WebSocket(p.webSocketDebuggerUrl);
          await new Promise((ok, mal) => { ws.onopen = ok; ws.onerror = mal; });
          return new Pagina(ws);
        }
      } catch {
        // Aún no ha abierto.
      }
      await zz(500);
    }
    throw new Error('La página de la app no responde');
  }

  constructor(ws) {
    this.n = 0;
    this.esperan = new Map();
    this.ws = ws;
    ws.onmessage = (m) => {
      const o = JSON.parse(m.data);
      this.esperan.get(o.id)?.(o);
      this.esperan.delete(o.id);
    };
  }

  /** Lo que vale esa expresión en la página, o 'ERR …'. */
  js(expression) {
    const id = ++this.n;
    return new Promise((ok) => {
      const tarde = setTimeout(() => this.esperan.delete(id) && ok('ERR la página no contesta'), 8000);
      this.esperan.set(id, (r) => {
        clearTimeout(tarde);
        ok(r.error || r.result.exceptionDetails ? `ERR ${JSON.stringify(r).slice(0, 200)}` : r.result.result.value);
      });
      this.ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, returnByValue: true, awaitPromise: true, userGesture: true } }));
    });
  }

  async hasta(expr, ms = 15000) {
    for (const fin = Date.now() + ms; Date.now() < fin; await zz(250)) {
      const v = await this.js(expr);
      if (v && !String(v).startsWith('ERR')) return true;
    }
    return false;
  }

  toca(sel, texto = '') {
    return this.js(`(()=>{const e=[...document.querySelectorAll(${JSON.stringify(sel)})].find(x=>x.textContent.includes(${JSON.stringify(texto)})&&x.offsetParent);if(!e)return false;e.click();return true})()`);
  }

  escribe(sel, valor) {
    return this.js(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});const s=e.tagName==='SELECT';Object.getOwnPropertyDescriptor((s?HTMLSelectElement:HTMLInputElement).prototype,'value').set.call(e,${JSON.stringify(valor)});e.dispatchEvent(new Event(s?'change':'input',{bubbles:true}));return true})()`);
  }
}

const adb = (...a) => execFileSync(ADB, a, { maxBuffer: 5e7, stdio: ['ignore', 'pipe', 'pipe'] });
const sh = (c) => {
  try {
    return adb('shell', c).toString().trim();
  } catch (e) {
    return `ERR ${e.message.slice(0, 200)}`;
  }
};
mkdirSync(`${SALIDA}/fotos`, { recursive: true });
let nFoto = 0;
function foto(nombre) {
  const f = `${SALIDA}/fotos/${String(++nFoto).padStart(2, '0')}-${nombre}`;
  try {
    writeFileSync('/tmp/f.png', adb('exec-out', 'screencap', '-p'));
    execSync(`ffmpeg -loglevel error -y -i /tmp/f.png -vf "scale='if(gt(iw,ih),960,-2)':'if(gt(iw,ih),-2,960)'" -q:v 6 ${f}.jpg`);
    // Para poder verlas sin descargar nada, también en el registro.
    if (process.env.FOTOS_EN_REGISTRO) console.log(`FOTO ${f.split('/').pop()} ${readFileSync(`${f}.jpg`).toString('base64')}`);
  } catch (e) {
    log('sin foto', nombre, e.message.slice(0, 100));
  }
}
/** Pantalla que está delante: «es.teleteca.app/….MainActivity». */
const delante = () => (sh('dumpsys activity activities').match(/(?:topResumedActivity|mResumedActivity)[^\n]*? (\S+\/\S+?)[ }]/) || [])[1] || '(ninguna)';
const pid = () => sh(`pidof ${APP}`).split(' ')[0];
const tecla = async (k, ms = 1200) => {
  sh(`input keyevent KEYCODE_${k}`);
  await zz(ms);
};
async function hasta(ok, ms) {
  for (const fin = Date.now() + ms; Date.now() < fin; await zz(400)) if (ok()) return true;
  return false;
}
const enGrande = () => delante().includes('PlayerActivity');
const enApp = () => delante().startsWith(APP);
/** ¿Avanza el vídeo? (Android apunta cuánto lleva cada decodificador; aquí basta con dos fotos distintas.) */
async function seMueve() {
  const a = adb('exec-out', 'screencap');
  await zz(1500);
  return !a.equals(adb('exec-out', 'screencap'));
}

const android = sh('getprop ro.build.version.release');
const esTele = sh('pm list features').includes('android.software.leanback');
log(`Android ${android}, ${esTele ? 'tele' : 'móvil'}, WebView ${(sh('dumpsys webviewupdate').match(/Current WebView package[^\n]*/) || [''])[0]}, delante: ${delante()}`);

let P;
let miPid = '';
async function abrir() {
  const categoria = esTele ? 'LEANBACK_LAUNCHER' : 'LAUNCHER';
  log(sh(`am start -W -a android.intent.action.MAIN -c android.intent.category.${categoria} -n ${APP}/es.reproductor.iptv.MainActivity`).replace(/\s+/g, ' ').slice(0, 300));
  miPid = pid();
  adb('forward', 'tcp:9300', `localabstract:webview_devtools_remote_${miPid}`);
  P = await Pagina.abrir(9300);
}
/** La app sigue delante y es la misma que se abrió: no se ha cerrado y vuelto a abrir. */
const viva = (cuando) => check(`${cuando}: la app sigue abierta y delante`, enApp() && pid() === miPid, `delante ${delante()}, proceso ${pid()} (era ${miPid})`);

/**
 * Con qué proveedores de datos de otras apps está enganchada la app. Si una de ellas se cierra (los
 * servicios de Google, al actualizarse solos), Android cierra también a las enganchadas.
 */
const enganches = () => {
  const lineas = sh(`dumpsys activity providers | grep -E '^  \\* ContentProviderRecord|-> [0-9]+:${APP}/'`).split('\n');
  const r = [];
  let de = '';
  for (const l of lineas) {
    if (l.includes('ContentProviderRecord')) de = (l.match(/u0 (\S+?)\}?$/) || [])[1] || l;
    else if (/ s[1-9]/.test(l) && !/com\.android\.providers\.(settings|media)/.test(de)) r.push(`${de} ${l.trim().replace(/^.*?-> \d+:/, '')}`);
  }
  return r;
};

await abrir();
if (process.env.MIRAR_ENGANCHES) {
  for (let i = 0; i < 40; i++) {
    log('enganches', JSON.stringify(enganches()), pid() === miPid ? '' : 'LA APP YA NO ESTÁ');
    await zz(300);
  }
}
check('se abre y pide la lista', await P.hasta("!!document.querySelector('.bienvenida-boton')", 30000));
foto('bienvenida');
await zz(Number(process.env.QUIETA || 0) * 1000);
viva('nada más abrir');

await P.toca('.bienvenida-boton');
await P.hasta("!!document.querySelector('dialog.source input[name=host]')");
await P.escribe('dialog.source input[name=host]', 'http://127.0.0.1:4010');
await P.escribe('dialog.source input[name=user]', 'u');
await P.escribe('dialog.source input[name=pass]', 'p');
await zz(500);
await P.js("document.querySelector('dialog.source button[type=submit]').click()");
check('carga la lista', await P.hasta("!!document.querySelector('.home-tile-live')", 40000), await P.js("(document.querySelector('dialog.source')||document.body).innerText.slice(0,500)"));
await zz(1500);
foto('inicio');
viva('con la lista cargada');

/**
 * Pasar de capítulo con ⏭ cuando el proveedor solo deja una conexión y tarda en soltar la anterior: tiene
 * que acabar viéndose el siguiente sin tocar nada, y también otro que se elija al volver a la lista.
 */
async function saltarCapitulos() {
  const falso = async (ruta) => (await fetch(`http://127.0.0.1:4010${ruta}`)).json().catch(() => null);
  const capitulo = (n) => P.toca('.episodes .channel', n);
  /** Espera a que el proveedor esté dando ese capítulo. Dice los segundos, o -1. */
  const dando = async (id, segundos, desde = 0) => {
    for (let i = 0; i <= segundos; i++, await zz(1000)) {
      const { pedidos } = await falso('/pedidos');
      if (pedidos.slice(desde).some((p) => p.id === id && p.dado)) return i;
    }
    return -1;
  };
  const cuantos = async () => (await falso('/pedidos')).pedidos.length;
  const resumen = async (desde) => (await falso('/pedidos')).pedidos.slice(desde).map((p) => p.id + (p.dado ? '✔' : '✘')).join(' ');
  // ⏭ como lo pulsa una persona: en la tele, OK saca los controles con la pausa enfocada y ⏭ está dos a la derecha.
  const siguiente = async () => {
    if (!esTele) return tecla('MEDIA_NEXT', 500);
    await tecla('DPAD_CENTER', 700);
    await tecla('DPAD_RIGHT', 300);
    await tecla('DPAD_RIGHT', 300);
    foto('en-siguiente');
    await tecla('DPAD_CENTER', 500);
  };
  const lista = async () => {
    for (let i = 0; i < 4 && enGrande(); i++) await tecla('BACK', 1500);
    await P.hasta("!!document.querySelector('.episodes .channel')", 8000);
  };
  await P.toca('.home-tile-series');
  await P.hasta("!!document.querySelector('.cats')");
  await P.toca('.cats .channel', 'Dramas');
  await P.hasta("[...document.querySelectorAll('.channels .channel')].some(x=>x.textContent.includes('Serie de Prueba'))");
  await P.toca('.channels .channel', 'Serie de Prueba');
  await P.hasta("!!document.querySelector('dialog.ficha[open] .ficha-ver')");
  await P.toca('dialog.ficha[open] .ficha-ver');
  check('serie: se ven los capítulos', await P.hasta("!!document.querySelector('.episodes .channel')"));

  for (const tarda of [6, 45]) {
    await falso('/unica?si=0');
    await zz(1000);
    await falso(`/unica?si=${tarda}`);
    let n = await cuantos();
    await capitulo('El comienzo');
    check(`serie (suelta a los ${tarda} s): se abre el primer capítulo`, await dando('301', 10, n) >= 0, await resumen(n));
    await zz(4000);
    n = await cuantos();
    await siguiente();
    await zz(2500);
    foto(`esperando-${tarda}`);
    const s = await dando('302', tarda + 45, n);
    await zz(3000);
    log(`  el siguiente, a los ${s} s: ${await resumen(n)}`);
    foto(`siguiente-${tarda}`);
    check(`serie (suelta a los ${tarda} s): ⏭ acaba poniendo el siguiente solo`, s >= 0 && enGrande() && await seMueve(), await resumen(n));
    n = await cuantos();
    await lista();
    await capitulo('El comienzo');
    const o = await dando('301', tarda + 45, n);
    await zz(3000);
    log(`  otro desde la lista, a los ${o} s: ${await resumen(n)}`);
    check(`serie (suelta a los ${tarda} s): y otro elegido en la lista también arranca`, o >= 0 && enGrande() && await seMueve(), await resumen(n));
    foto(`otro-${tarda}`);
    await lista();
    await falso('/unica?si=0');
    await zz(tarda * 1000);
  }
  await falso('/unica?si=no');
  viva('tras pasar de capítulo');
  for (let i = 0; i < 6 && !(await P.js("!!document.querySelector('.home-tile-live')")); i++) await tecla('BACK', 1500);
}
await saltarCapitulos();
if (process.env.SOLO === 'serie') {
  log(`Android ${android}, ${esTele ? 'tele' : 'móvil'}: ${bien}/${bien + fallos}`);
  process.exit(fallos ? 1 : 0);
}

const foco = () => P.js("(()=>{const e=document.activeElement;return (e.closest('.channels')?'canal: ':'')+e.className+' '+e.innerText.replace(/\\s+/g,' ').slice(0,60)})()");
const enLista = "!!document.querySelector('.channels .channel')&&!document.querySelector('.home-tile-live')";

if (esTele) {
  check('el inicio tiene el foco en «TV en directo»', /home-tile-live/.test(await foco()), await foco());
  await tecla('DPAD_CENTER');
  check('OK entra en la lista', await P.hasta(enLista));
  check('la lista tiene el foco en un canal', await P.hasta("!!document.activeElement.closest('.channels')", 8000), await foco());
  foto('lista');
  await tecla('DPAD_CENTER', 7000);
  check('OK pone el canal en pequeño, sin salir de la lista', enApp() && !enGrande(), delante());
  check('el canal en pequeño se ve', await seMueve());
  foto('pequeno');
  await tecla('DPAD_CENTER');
  check('OK otra vez lo pone en grande', await hasta(enGrande, 8000), delante());
} else {
  await P.toca('.home-tile-live');
  check('entra en la lista', await P.hasta(enLista));
  foto('lista');
  await P.toca('.channels .channel');
  check('al tocar un canal se abre en grande', await hasta(enGrande, 10000), delante());
}
await zz(7000);
check('en grande se ve', await seMueve());
foto('grande');
viva('en grande');

if (esTele) {
  await tecla('DPAD_DOWN', 6000);
  check('▼ cambia de canal sin salir', enGrande(), delante());
  foto('abajo');
  await tecla('DPAD_UP', 6000);
  check('▲ vuelve al de antes', enGrande(), delante());
  check('tras cambiar de canal se ve', await seMueve());
  foto('arriba');
}

// Un rato viendo la tele sin tocar nada: que no se vaya ni se pare, aunque el aparato apague la pantalla a los 15 s.
const pantalla = () => (sh('dumpsys power').match(/mWakefulness=(\w+)/) || [])[1];
const ajuste = 'settings put global stay_on_while_plugged_in';
const antesApagado = sh('settings get system screen_off_timeout');
sh(`${ajuste} 0; settings put system screen_off_timeout 15000`);
for (const fin = Date.now() + MINUTOS * 60000; Date.now() < fin && enGrande() && pid() === miPid; ) await zz(5000);
check(`${MINUTOS} min después sigue en grande`, enGrande() && pid() === miPid, `delante ${delante()}, proceso ${pid()} (era ${miPid})`);
check(`${MINUTOS} min después se sigue viendo`, await seMueve());
foto('rato-despues');

// El proveedor deja de mandar sin cortar: la app tiene que darse cuenta y volver sola.
const proveedor = (senal) => process.kill(Number(process.env.PROVEEDOR), senal);
proveedor('SIGSTOP');
await zz(30000);
foto('proveedor-parado');
proveedor('SIGCONT');
await zz(30000);
check('tras 30 s sin recibir nada, el canal vuelve solo', enGrande() && await seMueve(), delante());
foto('proveedor-vuelve');
check('sin tocar nada, también tras reconectar, la pantalla sigue encendida', pantalla() === 'Awake', pantalla());
// En la tele, con el mando; en el móvil, tocando: sale la pausa en el centro y se pulsa.
const pausa = async (k, ms) => {
  if (esTele) return tecla(k, ms);
  const [, w, h] = sh('dumpsys window displays').match(/cur=(\d+)x(\d+)/);
  const toque = `input tap ${w / 2} ${h / 2}`;
  // En pausa los botones ya están a la vista: con un toque basta.
  sh(k === 'MEDIA_PLAY' ? toque : `${toque}; sleep 1; ${toque}`);
  await zz(ms);
};
await pausa('MEDIA_PAUSE', 45000);
check('en pausa tampoco se apaga ni se cierra', pantalla() === 'Awake' && enGrande(), `${pantalla()}, ${delante()}`);
check('y está en pausa de verdad', !(await seMueve()));
foto('pausa-larga');
await pausa('MEDIA_PLAY', 12000);
check('al seguir, se ve', enGrande() && await seMueve(), delante());
sh(`${ajuste} 7; settings put system screen_off_timeout ${antesApagado}`);

await tecla('BACK', 3000);
check('«atrás» vuelve a la lista', enApp() && !enGrande() && await P.js(enLista) === true, delante());
if (esTele) check('al volver, el foco está en un canal', await P.hasta("!!document.activeElement.closest('.channels')", 6000), await foco());
foto('vuelta');
if (esTele) {
  await tecla('BACK', 1500);
  check('«atrás» otra vez sube a los grupos', await P.js(enLista) === true && !/^canal/.test(await foco()), await foco());
}
await tecla('BACK', 1500);
check('y otra, al inicio', await P.hasta("!!document.querySelector('.home-tile-live')", 5000), await foco());
foto('inicio-otra-vez');
viva('al volver al inicio');

if (esTele) {
  // Atrás y ▲ seguidos, mientras el vídeo se está cerrando.
  await tecla('DPAD_CENTER');
  await P.hasta("!!document.activeElement.closest('.channels')", 6000);
  await tecla('DPAD_CENTER', 4000);
  for (let i = 0; i < 6; i++) {
    await tecla('DPAD_CENTER', 1500);
    sh('input keyevent KEYCODE_BACK KEYCODE_DPAD_UP');
    await zz(2500);
  }
  viva('«atrás» y ▲ muy seguidos, seis veces');
  for (let i = 0; i < 5 && !(await P.js("!!document.querySelector('.home-tile-live')")); i++) await tecla('BACK', 1500);
  check('y se llega al inicio', enApp() && await P.js("!!document.querySelector('.home-tile-live')") === true, delante());
}
const suena = () => sh('dumpsys audio').split('\n').some((l) => l.includes(`/${pid()} `) && l.includes('state:started'));
check('al salir del vídeo no se queda sonando', !suena());

// Al menú del aparato y de vuelta.
await tecla('HOME', 3000);
check('con el botón de inicio del aparato sale al menú', !enApp(), delante());
foto('menu-del-aparato');
const antes = miPid;
await abrir();
await zz(1500);
check('al volver a abrirla sigue donde estaba, sin empezar de cero', miPid === antes && await P.js("!!document.querySelector('.home-tile-live')") === true, `proceso ${miPid} (era ${antes})`);
foto('reabierta');
if (esTele) {
  await tecla('DPAD_CENTER');
  check('y el mando responde', await P.hasta(enLista, 6000), await foco());
  foto('reabierta-lista');
}

// Los servicios de Google se actualizan solos y se reinician cuando quieren, también al poco de abrir la app.
if (process.env.ROOT === '1') {
  for (const s of [1, 2, 4]) {
    sh(`am force-stop ${APP}`);
    await abrir();
    await zz(s * 1000);
    log('enganches', JSON.stringify(enganches()));
    sh('kill -9 $(pidof com.google.android.gms.persistent com.google.android.gms)');
    await zz(3000);
    viva(`se reinician los servicios de Google a los ${s} s de abrir`);
  }
  if (pid() !== miPid) await abrir();
}

// Con poca memoria, Android puede cerrar la página de dentro de la app (es un proceso aparte). La app
// no se tiene que ir con ella: la vuelve a cargar, y si se está viendo algo, se sigue viendo.
const caePagina = async () => {
  // Recién abierta, a propósito, no se recupera: acabaría igual una y otra vez.
  await zz(11000);
  P.ws.send(JSON.stringify({ id: 0, method: 'Page.crash' }));
  await zz(5000);
};
await caePagina();
viva('se cae la página');
if (pid() !== miPid) await abrir();
else P = await Pagina.abrir(9300).catch(() => P);
check('la página vuelve sola, con la lista puesta', await P.hasta("!!document.querySelector('.home-tile-live')||!!document.querySelector('.channels .channel')", 20000));
foto('pagina-recuperada');
if (await P.js("!!document.querySelector('.home-tile-live')")) await P.toca('.home-tile-live');
await P.hasta(enLista);
await zz(1500);
if (esTele) {
  await tecla('DPAD_CENTER', 6000);
  await tecla('DPAD_CENTER');
} else await P.toca('.channels .channel');
check('se pone otra vez un canal en grande', await hasta(enGrande, 10000), delante());
await zz(5000);
await caePagina();
viva('se cae la página viendo un canal');
check('y el canal se sigue viendo', enGrande() && await seMueve(), delante());
foto('pagina-caida-en-grande');
await tecla('BACK', 4000);
viva('«atrás» tras caerse la página');
P = await Pagina.abrir(9300).catch(() => P);
check('y la página vuelve', await P.hasta("!!document.querySelector('.home-tile-live')||!!document.querySelector('.channels .channel')", 20000));
foto('final');
viva('al final');
if (!esTele) {
  // «Compartir en la wifi» encendido y la app se cierra por un fallo: no puede entrar en un bucle de cierres.
  for (let i = 0; i < 5 && !(await P.js("!!document.querySelector('.home-tile-live')")); i++) await tecla('BACK', 1500);
  await P.toca('.compartir-btn');
  await zz(1500);
  await P.toca('.compartir-boton');
  check('se enciende «Compartir en la wifi»', await P.hasta("!!document.querySelector('.compartir-boton.encendido')", 8000));
  check('y su servicio queda en marcha', /isForeground=true/.test(sh(`dumpsys activity services ${APP}`)));
  foto('compartir');
  sh('logcat -b crash -c');
  sh(`am crash ${APP}`);
  await zz(15000);
  const cierres = (sh('logcat -b crash -d').match(new RegExp(`Process: ${APP}`, 'g')) || []).length;
  check('tras un cierre no se cierra una y otra vez', cierres <= 1, `${cierres} cierres`);
  await abrir();
  check('y se vuelve a abrir con la lista', await P.hasta("!!document.querySelector('.home-tile-live')", 20000));
  await zz(3000);
  viva('después del fallo');
}
// Para saber que lo de arriba vale: sin vídeo, este aparato sí se apaga con ese mismo ajuste. (Mientras se mira
// la página por dentro, Android no apaga la pantalla: se deja de mirar.)
P.ws.close();
sh(`${ajuste} 0; settings put system screen_off_timeout 15000`);
await zz(45000);
check('sin vídeo, la pantalla sí se apaga sola (control)', pantalla() !== 'Awake', pantalla());

// Con 5 minutos en pausa se deja apagar la pantalla y se cierra el vídeo, para soltar la conexión.
sh('input keyevent KEYCODE_WAKEUP; wm dismiss-keyguard');
await zz(3000);
await abrir();
await P.hasta("!!document.querySelector('.home-tile-live')||!!document.querySelector('.channels .channel')", 20000);
await P.toca('.home-tile-live');
await P.hasta(enLista);
await zz(1500);
if (esTele) {
  await tecla('DPAD_CENTER', 6000);
  await tecla('DPAD_CENTER');
} else await P.toca('.channels .channel');
await hasta(enGrande, 10000);
P.ws.close();
await zz(8000);
await pausa('MEDIA_PAUSE', 4 * 60000);
check('a los 4 min en pausa sigue encendida y abierto', pantalla() === 'Awake' && enGrande(), `${pantalla()}, ${delante()}`);
await zz(110000);
check('pasados 5 min en pausa, la pantalla se apaga', pantalla() !== 'Awake', pantalla());
sh('input keyevent KEYCODE_WAKEUP; wm dismiss-keyguard');
await zz(3000);
check('y el vídeo se ha cerrado', !enGrande(), delante());
log(`Android ${android}, ${esTele ? 'tele' : 'móvil'}: ${bien}/${bien + fallos}`);
process.exitCode = fallos ? 1 : 0;
// La conexión con la página sigue abierta.
setTimeout(() => process.exit(), 1000);
