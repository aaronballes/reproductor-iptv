// Teles cuyo mando mueve una flecha por la pantalla en vez de mandar teclas (el navegador de las
// Hisense con VIDAA lo hace siempre y ninguna página puede cambiarlo). Para que se maneje como
// una app:
// - lo que hay debajo de la flecha se ilumina igual que con el foco de las flechas;
// - al dejar la flecha cerca del borde de una lista, la lista se mueve sola;
// - el botón «atrás» del mando (que en el navegador vuelve a la página anterior) hace lo mismo
//   que la tecla Atrás de la app.
// Todo solo en modo tele y fuera de la app de Android (que sí recibe las flechas).

import { isBack, isTextInput } from './tv';

const enTele = () => document.documentElement.classList.contains('tv');
const ENFOCABLE = 'button, select, input';

/** Elemento que se puede mover arriba/abajo (o a los lados) y que aún tiene por dónde. */
function desplazable(el: Element | null, eje: 'y' | 'x'): HTMLElement | null {
  for (let n = el; n && n !== document.documentElement; n = n.parentElement) {
    const h = n as HTMLElement;
    const estilo = getComputedStyle(h);
    const ov = eje === 'y' ? estilo.overflowY : estilo.overflowX;
    const cabe = eje === 'y' ? h.scrollHeight > h.clientHeight + 2 : h.scrollWidth > h.clientWidth + 2;
    if (cabe && (ov === 'auto' || ov === 'scroll')) return h;
  }
  const raiz = (document.scrollingElement || document.documentElement) as HTMLElement;
  const cabe = eje === 'y' ? raiz.scrollHeight > window.innerHeight + 2 : raiz.scrollWidth > window.innerWidth + 2;
  return cabe ? raiz : null;
}

/** Caja visible de un elemento que se desplaza (la página entera ocupa la ventana). */
function caja(el: HTMLElement) {
  if (el === document.scrollingElement || el === document.documentElement || el === document.body) {
    return { top: 0, bottom: window.innerHeight, left: 0, right: window.innerWidth };
  }
  return el.getBoundingClientRect();
}

export function iniciarPuntero() {
  let x = -1;
  let y = -1;
  let timer = 0;
  // Última vez que la flecha se movió de verdad (con una tecla deja de contar).
  let movida = 0;
  // Lo que se está moviendo solo y hacia dónde (px por paso).
  let mover: { el: HTMLElement; dy: number; dx: number } | null = null;

  const parar = () => {
    window.clearInterval(timer);
    timer = 0;
    mover = null;
  };

  const paso = () => {
    if (!mover) return parar();
    const { el, dx, dy } = mover;
    const antesY = el.scrollTop;
    const antesX = el.scrollLeft;
    el.scrollTop += dy;
    el.scrollLeft += dx;
    // Ya no hay más: se para.
    if (el.scrollTop === antesY && el.scrollLeft === antesX) parar();
  };

  /** Velocidad según lo cerca que esté la flecha del borde (0 si no está cerca). */
  const cerca = (p: number, ini: number, fin: number) => {
    const zona = Math.min(90, (fin - ini) * 0.18);
    if (zona < 12) return 0;
    if (p < ini + zona) return -Math.ceil(((ini + zona - p) / zona) * 22);
    if (p > fin - zona) return Math.ceil(((p - (fin - zona)) / zona) * 22);
    return 0;
  };

  const revisarBordes = (objetivo: Element | null) => {
    // Viendo un vídeo no se mueve nada solo.
    if (document.querySelector('.app.watching') && !document.querySelector('dialog[open]')) return parar();
    let dy = 0;
    let dx = 0;
    let el: HTMLElement | null = null;
    const vertical = desplazable(objetivo, 'y');
    if (vertical) {
      const c = caja(vertical);
      dy = cerca(y, c.top, c.bottom);
      if (dy && x >= c.left && x <= c.right) el = vertical;
      else dy = 0;
    }
    if (!el) {
      const lado = desplazable(objetivo, 'x');
      if (lado) {
        const c = caja(lado);
        dx = cerca(x, c.left, c.right);
        if (dx && y >= c.top && y <= c.bottom) el = lado;
        else dx = 0;
      }
    }
    if (!el) return parar();
    mover = { el, dx, dy };
    if (!timer) timer = window.setInterval(paso, 30);
  };

  document.addEventListener('mousemove', (e) => {
    if (!enTele()) return;
    // El navegador avisa también cuando lo de debajo cambia con la flecha quieta: no cuenta.
    if (Math.abs(e.clientX - x) < 2 && Math.abs(e.clientY - y) < 2) return;
    const primera = x < 0;
    x = e.clientX;
    y = e.clientY;
    if (primera) return;
    movida = Date.now();
    revisarBordes(e.target as Element);
  });
  // Al usar teclas, la flecha quieta no le quita el foco a lo que se elige con ellas.
  document.addEventListener(
    'keydown',
    () => {
      movida = 0;
      parar();
    },
    true,
  );
  document.addEventListener('mouseleave', parar);

  // Lo que queda debajo de la flecha se enfoca: se ve igual de marcado que con las flechas y, si
  // luego llega alguna tecla, se sigue desde ahí. Los campos de texto no, porque en la tele
  // sacarían el teclado de la pantalla.
  document.addEventListener('mouseover', (e) => {
    // Solo si la flecha se acaba de mover: si lo que cambia es la pantalla debajo de una flecha
    // quieta, el foco se queda donde estaba.
    if (!enTele() || !(e.target instanceof Element) || Date.now() - movida > 500) return;
    const el = e.target.closest(ENFOCABLE) as (HTMLElement & { disabled?: boolean }) | null;
    if (!el || el.disabled || isTextInput(el) || el === document.activeElement) return;
    // Si se está escribiendo, la flecha no le quita el foco al campo.
    if (isTextInput(document.activeElement)) return;
    const dialogo = document.querySelector('dialog[open]');
    if (dialogo && !dialogo.contains(el)) return;
    // Si está a medio asomar, enfocarlo movería la lista debajo de la flecha (en teles
    // antiguas no se puede pedir que no se mueva): se espera a que se vea entero.
    const r = el.getBoundingClientRect();
    const cont = desplazable(el.parentElement, 'y');
    const c = cont ? caja(cont) : { top: 0, bottom: window.innerHeight };
    if (r.top < c.top - 1 || r.bottom > c.bottom + 1) return;
    try {
      el.focus({ preventScroll: true });
    } catch {
      el.focus();
    }
  });

  iniciarAtrasNavegador();
}

/**
 * En el navegador, el botón «atrás» del mando vuelve a la página anterior (y saldría de la app).
 * Se deja una entrada de más en el historial: al volver, se hace lo mismo que la tecla Atrás y se
 * vuelve a poner. En el inicio sí se sale.
 */
function iniciarAtrasNavegador() {
  if (!window.history || typeof window.history.pushState !== 'function') return;
  // Si el mando ya mandó su tecla de atrás, el navegador no tiene que hacer nada más.
  let ultimaTecla = 0;
  document.addEventListener(
    'keydown',
    (e) => {
      if (isBack(e)) ultimaTecla = Date.now();
    },
    true,
  );
  let puesta = false;
  const poner = () => {
    if (puesta || !enTele()) return;
    history.pushState({ iptvAtras: true }, '');
    puesta = true;
  };
  // Se pone al primer toque o tecla (algunos navegadores no guardan entradas sin uno).
  const alTocar = () => poner();
  document.addEventListener('mousedown', alTocar, true);
  document.addEventListener('keydown', alTocar, true);
  window.addEventListener('popstate', () => {
    if (!puesta) return;
    puesta = false;
    if (!enTele()) return;
    if (Date.now() - ultimaTecla < 600) return poner();
    const dialogo = document.querySelector('dialog[open]') as HTMLDialogElement | null;
    if (dialogo) {
      dialogo.close();
      return poner();
    }
    // En el inicio, «atrás» sale de verdad.
    if (document.querySelector('[data-salir]')) {
      history.back();
      return;
    }
    const destino = document.activeElement || document.body;
    destino.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    poner();
  });
}
