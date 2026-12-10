// Drains the outbox (pending offline changes) against Supabase once there is
// connectivity. Runs ops in the order they were created (FIFO), remapping
// temporary ("local-...") ids to the real ids returned by the server as
// inserts succeed, so later ops that reference a just-created row (e.g. an
// "entrada" for a product that was itself created offline) resolve correctly.
//
// Only once every pending change has been confirmed synced does it refresh
// the local cache from the server and clear the outbox — this is the
// "confirming full sync, then erase local data" behavior.

import { supabase } from './supabase';
import { connectivity } from './connectivity';
import {
  getOutbox,
  removeOutboxOp,
  updateOutboxOp,
  putCacheRow,
  deleteCacheRow,
  subscribeOffline,
  emitOfflineChange,
  type OutboxOp,
} from './offlineCache';
import { prefetchAll } from './db';

export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'error' | 'offline';

interface SyncState {
  status: SyncStatus;
  pendingOps: OutboxOp[];
  lastSyncAt: string | null;
  lastError: string | null;
}

let state: SyncState = { status: 'idle', pendingOps: [], lastSyncAt: null, lastError: null };
let running = false;

type Listener = (s: SyncState) => void;
const listeners = new Set<Listener>();

function notify() { listeners.forEach((l) => l(state)); }

async function refreshPendingOps() {
  state = { ...state, pendingOps: await getOutbox() };
  notify();
}

export function subscribeSync(listener: Listener): () => void {
  listeners.add(listener);
  listener(state);
  return () => listeners.delete(listener);
}

export function getSyncState(): SyncState {
  return state;
}

function remapValue(v: unknown, idMap: Map<string, string>): unknown {
  return typeof v === 'string' && idMap.has(v) ? idMap.get(v) : v;
}

function remapRecord(rec: Record<string, unknown> | undefined, idMap: Map<string, string>): Record<string, unknown> | undefined {
  if (!rec) return rec;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(rec)) out[k] = remapValue(v, idMap);
  return out;
}

async function runOne(op: OutboxOp, idMap: Map<string, string>): Promise<{ ok: boolean; networkError?: boolean; message?: string }> {
  const targetId = op.targetId ? (remapValue(op.targetId, idMap) as string) : undefined;
  try {
    if (op.type === 'insert') {
      const payload = remapRecord(op.payload, idMap) ?? {};
      const { data, error } = await supabase.from(op.entity).insert(payload).select().maybeSingle();
      if (error) return { ok: false, message: error.message };
      if (data && op.localId) {
        idMap.set(op.localId, (data as { id: string }).id);
        await deleteCacheRow(op.entity, op.localId);
        await putCacheRow(op.entity, data as Record<string, unknown>);
      }
      return { ok: true };
    }
    if (op.type === 'update') {
      const payload = remapRecord(op.payload, idMap) ?? {};
      const { error } = await supabase.from(op.entity).update(payload).eq('id', targetId);
      if (error) return { ok: false, message: error.message };
      return { ok: true };
    }
    if (op.type === 'delete') {
      const { error } = await supabase.from(op.entity).delete().eq('id', targetId);
      if (error) return { ok: false, message: error.message };
      return { ok: true };
    }
    if (op.type === 'rpc') {
      const params = remapRecord(op.rpcParams, idMap) ?? {};
      const { data, error } = await supabase.rpc(op.rpcName as string, params);
      if (error) return { ok: false, message: error.message };
      if (data && (data as { success?: boolean }).success === false) {
        return { ok: false, message: (data as { message?: string }).message || 'Falha ao sincronizar.' };
      }
      if (op.localId) await deleteCacheRow('movimentacoes', op.localId);
      return { ok: true };
    }
    return { ok: false, message: 'Tipo de operação desconhecido.' };
  } catch (e) {
    return { ok: false, networkError: true, message: e instanceof Error ? e.message : 'Erro de rede.' };
  }
}

export async function runSync(): Promise<void> {
  if (running) return;
  const isOnline = await connectivity.checkNow();
  if (!isOnline) {
    state = { ...state, status: 'offline' };
    notify();
    return;
  }

  running = true;
  state = { ...state, status: 'syncing', lastError: null };
  notify();

  const idMap = new Map<string, string>();
  const ops = await getOutbox();

  for (const op of ops) {
    if (op.status !== 'pending') continue;
    const result = await runOne(op, idMap);
    if (result.ok) {
      await removeOutboxOp(op.opId);
      continue;
    }
    if (result.networkError) {
      state = { ...state, status: 'offline' };
      await refreshPendingOps();
      running = false;
      return;
    }
    await updateOutboxOp(op.opId, { status: 'error', error: result.message });
    state = { ...state, status: 'error', lastError: `${op.description}: ${result.message}` };
    await refreshPendingOps();
    running = false;
    return;
  }

  // Every pending change was confirmed synced: refresh the local cache from
  // the server (authoritative data) and the outbox is now empty.
  await prefetchAll();
  state = { ...state, status: 'synced', lastSyncAt: new Date().toISOString(), lastError: null };
  await refreshPendingOps();
  running = false;
}

/** Discards a single errored pending op so it stops blocking the queue. */
export async function discardOp(opId: string): Promise<void> {
  await removeOutboxOp(opId);
  await refreshPendingOps();
  if (connectivity.getStatus()) {
    await prefetchAll();
    emitOfflineChange();
  }
}

export function startSyncEngine() {
  refreshPendingOps();
  connectivity.subscribe((online) => {
    if (online) runSync();
    else {
      state = { ...state, status: 'offline' };
      notify();
    }
  });
  subscribeOffline(() => { refreshPendingOps(); });
  setTimeout(() => { if (connectivity.getStatus()) runSync(); }, 1500);
}
