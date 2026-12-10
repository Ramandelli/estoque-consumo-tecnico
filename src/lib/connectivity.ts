// Tracks whether the app currently has a working connection to Supabase.
// `navigator.onLine` alone is unreliable (it only reflects a network
// interface, not actual internet/Supabase reachability), so this module
// actively verifies connectivity with a lightweight request and keeps
// re-checking periodically and on browser online/offline events.

import { supabase } from './supabase';

type Listener = (online: boolean) => void;

let online = navigator.onLine;
const listeners = new Set<Listener>();
let checking = false;
let started = false;

function notify() {
  listeners.forEach((l) => l(online));
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then(
      (v) => { clearTimeout(timer); resolve(v); },
      (e) => { clearTimeout(timer); reject(e); }
    );
  });
}

export async function checkNow(): Promise<boolean> {
  if (checking) return online;
  checking = true;
  try {
    if (!navigator.onLine) {
      setOnline(false);
      return false;
    }
    const { error } = await withTimeout(
      supabase.from('produtos').select('id').limit(1),
      6000
    );
    setOnline(!error);
    return !error;
  } catch {
    setOnline(false);
    return false;
  } finally {
    checking = false;
  }
}

function setOnline(value: boolean) {
  if (value !== online) {
    online = value;
    notify();
  }
}

export function getStatus(): boolean {
  return online;
}

export function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function start() {
  if (started) return;
  started = true;

  window.addEventListener('online', () => { checkNow(); });
  window.addEventListener('offline', () => { setOnline(false); });

  // Periodic verification in case connectivity drops silently (Wi-Fi
  // connected but no internet, DNS issues, Supabase outage, etc).
  setInterval(() => { checkNow(); }, 20000);

  checkNow();
}

export const connectivity = { checkNow, getStatus, subscribe, start };
