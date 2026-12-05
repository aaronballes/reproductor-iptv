// Botón «Instalar app»: Chrome (Android, Windows…) avisa con «beforeinstallprompt» cuando la
// app se puede instalar. Guardamos ese aviso para lanzarlo al pulsar el botón.

interface InstallPrompt extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let pending: InstallPrompt | null = null;
const listeners = new Set<(available: boolean) => void>();
const notify = () => listeners.forEach((fn) => fn(pending !== null));

export function startInstall() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    pending = e as InstallPrompt;
    notify();
  });
  window.addEventListener('appinstalled', () => {
    pending = null;
    notify();
  });
  // Solo en la versión compilada y con conexión segura (HTTPS o localhost), que es donde
  // el navegador permite service workers.
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(() => undefined);
    });
  }
}

export function onInstallChange(fn: (available: boolean) => void) {
  listeners.add(fn);
  fn(pending !== null);
  return () => {
    listeners.delete(fn);
  };
}

export function install() {
  const p = pending;
  if (!p) return;
  pending = null;
  notify();
  p.prompt().catch(() => undefined);
}
