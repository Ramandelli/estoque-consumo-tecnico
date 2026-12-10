// Generic infrastructure for the offline-first data layer:
//  - a local mirror ("cache") of each Supabase table, stored in IndexedDB
//  - an "outbox" queue of changes made while offline, replayed once online
//
// This module has no business logic; see `db.ts` for the Supabase-like
// facade and `syncEngine.ts` for the queue-draining logic.

import { STORES, getAll, putOne, deleteOne, replaceAll, getOne, putMany } from './localdb';

export type EntityName = 'produtos' | 'colaboradores' | 'usuarios' | 'movimentacoes';

export type OutboxOpType = 'insert' | 'update' | 'delete' | 'rpc';

export interface OutboxOp {
  opId: string;
  seq: number;
  entity: EntityName;
  type: OutboxOpType;
  /** id of the row being changed (update/delete), or the temp id assigned on insert */
  targetId?: string;
  /** temp id assigned locally when this op created a new row */
  localId?: string;
  payload?: Record<string, unknown>;
  rpcName?: string;
  rpcParams?: Record<string, unknown>;
  /** human readable description shown in the sync details modal */
  description: string;
  createdAt: string;
  status: 'pending' | 'error';
  error?: string;
}

type Listener = () => void;
const listeners = new Set<Listener>();

export function subscribeOffline(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function emitOfflineChange() {
  listeners.forEach((l) => l());
}

export function genLocalId(): string {
  return `local-${crypto.randomUUID()}`;
}

export function isLocalId(id: string | null | undefined): boolean {
  return !!id && id.startsWith('local-');
}

function storeFor(entity: EntityName): string {
  return STORES[entity];
}

// ---------------------------------------------------------------------------
// Cache (mirror of remote tables)
// ---------------------------------------------------------------------------

export async function getCache<T = Record<string, unknown>>(entity: EntityName): Promise<T[]> {
  return getAll<T>(storeFor(entity));
}

export async function getCacheRow<T = Record<string, unknown>>(entity: EntityName, id: string): Promise<T | undefined> {
  return getOne<T>(storeFor(entity), id);
}

export async function putCacheRow(entity: EntityName, row: Record<string, unknown>): Promise<void> {
  await putOne(storeFor(entity), row);
}

export async function putCacheRows(entity: EntityName, rows: Record<string, unknown>[]): Promise<void> {
  await putMany(storeFor(entity), rows);
}

export async function deleteCacheRow(entity: EntityName, id: string): Promise<void> {
  await deleteOne(storeFor(entity), id);
}

export async function replaceCache(entity: EntityName, rows: Record<string, unknown>[]): Promise<void> {
  await replaceAll(storeFor(entity), rows);
}

// ---------------------------------------------------------------------------
// Outbox (pending changes queue)
// ---------------------------------------------------------------------------

let seqCounter: number | null = null;

async function nextSeq(): Promise<number> {
  if (seqCounter === null) {
    const ops = await getAll<OutboxOp>(STORES.outbox);
    seqCounter = ops.reduce((max, o) => Math.max(max, o.seq ?? 0), 0);
  }
  seqCounter += 1;
  return seqCounter;
}

export async function getOutbox(): Promise<OutboxOp[]> {
  const ops = await getAll<OutboxOp>(STORES.outbox);
  return ops.sort((a, b) => a.seq - b.seq);
}

export async function addOutboxOp(op: Omit<OutboxOp, 'opId' | 'seq' | 'createdAt' | 'status'>): Promise<OutboxOp> {
  const fullOp: OutboxOp = {
    ...op,
    opId: crypto.randomUUID(),
    seq: await nextSeq(),
    createdAt: new Date().toISOString(),
    status: 'pending',
  };
  await putOne(STORES.outbox, fullOp);
  emitOfflineChange();
  return fullOp;
}

export async function updateOutboxOp(opId: string, patch: Partial<OutboxOp>): Promise<void> {
  const existing = await getOne<OutboxOp>(STORES.outbox, opId);
  if (!existing) return;
  await putOne(STORES.outbox, { ...existing, ...patch });
  emitOfflineChange();
}

export async function removeOutboxOp(opId: string): Promise<void> {
  await deleteOne(STORES.outbox, opId);
  emitOfflineChange();
}

/** Finds a still-pending 'insert' op that created the given (temp) id. */
export async function findPendingInsert(entity: EntityName, id: string): Promise<OutboxOp | undefined> {
  const ops = await getOutbox();
  return ops.find((o) => o.entity === entity && o.type === 'insert' && o.localId === id);
}

/** Finds an existing pending 'update' op targeting the given id, for coalescing. */
export async function findPendingUpdate(entity: EntityName, id: string): Promise<OutboxOp | undefined> {
  const ops = await getOutbox();
  return ops.find((o) => o.entity === entity && o.type === 'update' && o.targetId === id && o.status === 'pending');
}

/** Finds any pending rpc op referencing a given movimentacao's local id (used for estorno cancellation). */
export async function findPendingRpcByLocalMovimentacao(localId: string): Promise<OutboxOp | undefined> {
  const ops = await getOutbox();
  return ops.find((o) => o.entity === 'movimentacoes' && o.type === 'rpc' && o.localId === localId);
}

export async function countPending(): Promise<number> {
  const ops = await getOutbox();
  return ops.length;
}
