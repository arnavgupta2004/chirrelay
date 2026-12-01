import { useEffect, useState } from 'react';

export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL }).catch(() => {
      /* Offline readiness is only reported when verified, so a failure just means "not ready". */
    });
  });
}

/** URLs of the files this page needs to start: the page itself plus its scripts and stylesheets. */
function shellUrls(): string[] {
  const urls = new Set<string>([new URL(import.meta.env.BASE_URL, window.location.origin).href]);
  document
    .querySelectorAll<HTMLScriptElement>('script[src]')
    .forEach((s) => urls.add(s.src));
  document
    .querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"], link[rel="manifest"]')
    .forEach((l) => urls.add(l.href));
  return [...urls];
}

/**
 * True only when a service worker controls this page AND every shell file the page
 * loaded is present in Cache Storage.
 */
export async function isOfflineReady(): Promise<boolean> {
  if (!('serviceWorker' in navigator) || !('caches' in window)) return false;
  if (!navigator.serviceWorker.controller) return false;
  try {
    const complete = await new Promise<boolean>((resolve) => {
      const channel = new MessageChannel();
      const timer = window.setTimeout(() => { channel.port1.close(); resolve(false); }, 3000);
      channel.port1.onmessage = (event) => {
        window.clearTimeout(timer);
        channel.port1.close();
        resolve(event.data === true);
      };
      navigator.serviceWorker.controller!.postMessage({ type: 'CHECK_OFFLINE_READY' }, [channel.port2]);
    });
    if (!complete) return false;
    const hits = await Promise.all(shellUrls().map((u) => caches.match(u, { ignoreVary: true })));
    return hits.every(Boolean);
  } catch {
    return false;
  }
}

export function useOfflineReady(): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    let alive = true;
    const check = () => void isOfflineReady().then((r) => alive && setReady(r));
    check();
    navigator.serviceWorker.addEventListener('controllerchange', check);
    document.addEventListener('visibilitychange', check);
    const timer = window.setInterval(check, 30_000);
    navigator.serviceWorker.ready.then(check).catch(() => undefined);
    return () => {
      alive = false;
      navigator.serviceWorker.removeEventListener('controllerchange', check);
      document.removeEventListener('visibilitychange', check);
      window.clearInterval(timer);
    };
  }, []);
  return ready;
}

export function useOnline(): boolean {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}
