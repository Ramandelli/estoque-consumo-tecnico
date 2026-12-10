// Offline-first data facade.
//
// Exposes an API shaped like the small subset of the supabase-js query
// builder actually used across the app (`.from(table).select().order()...`,
// `.rpc(name, params)`), so pages barely change (`supabase.` -> `db.`).
//
// Behavior:
//  - Reads: try Supabase when online, cache the result locally, and fall
//    back to the local cache when offline or when the network call fails.
//  - Writes (insert/update/delete/rpc): try Supabase when online; if that
//    fails at the network level (not a normal validation error), or if the
//    app is offline, apply the change to the local cache immediately and
//    queue it in the outbox to be replayed once connectivity returns.

import { supabase } from './supabase';
import { connectivity } from './connectivity';
import {
  type EntityName,
  getCache,
  getCacheRow,
  putCacheRow,
  deleteCacheRow,
  replaceCache,
  genLocalId,
  isLocalId,
  addOutboxOp,
  updateOutboxOp,
  removeOutboxOp,
  findPendingInsert,
  findPendingUpdate,
  findPendingRpcByLocalMovimentacao,
  getOutbox,
} from './offlineCache';

type Row = Record<string, unknown>;
type FilterType = 'eq' | 'gte' | 'lte';
interface Filter { col: string; type: FilterType; val: unknown }

const ENTITY_LABEL: Record<EntityName, string> = {
  produtos: 'produto',
  colaboradores: 'colaborador',
  usuarios: 'usuário',
  movimentacoes: 'movimentação',
};

function displayName(entity: EntityName, row: Row): string {
  if (entity === 'produtos') return String(row.descricao ?? '');
  if (entity === 'colaboradores') return String(row.nome ?? '');
  if (entity === 'usuarios') return String(row.username ?? '');
  return '';
}

function buildDescription(entity: EntityName, type: 'insert' | 'update' | 'delete', row: Row): string {
  const verb = type === 'insert' ? 'Novo(a)' : type === 'update' ? 'Alteração em' : 'Exclusão de';
  const name = displayName(entity, row);
  return `${verb} ${ENTITY_LABEL[entity]}${name ? ': ' + name : ''}`;
}

async function mergePutCacheRow(entity: EntityName, row: Row) {
  if (!row || row.id == null) return;
  const existing = await getCacheRow<Row>(entity, String(row.id));
  await putCacheRow(entity, { ...(existing ?? {}), ...row });
}

function applyFilter(row: Row, f: Filter): boolean {
  const v = row[f.col];
  if (f.type === 'eq') return v === f.val;
  if (f.type === 'gte') return v != null && (v as never) >= (f.val as never);
  if (f.type === 'lte') return v != null && (v as never) <= (f.val as never);
  return true;
}

function sortRows(rows: Row[], col: string, asc: boolean): Row[] {
  return [...rows].sort((a, b) => {
    const av = a[col] as never;
    const bv = b[col] as never;
    if (av == null && bv == null) return 0;
    if (av == null) return asc ? -1 : 1;
    if (bv == null) return asc ? 1 : -1;
    if (av < bv) return asc ? -1 : 1;
    if (av > bv) return asc ? 1 : -1;
    return 0;
  });
}

const VALID_TABLES: EntityName[] = ['produtos', 'colaboradores', 'usuarios', 'movimentacoes'];

async function attachJoins(rows: Row[], selectCols: string): Promise<Row[]> {
  const matches = [...selectCols.matchAll(/(\w+):(\w+)\(/g)];
  if (matches.length === 0) return rows;
  const joinTables: Partial<Record<string, Row[]>> = {};
  for (const m of matches) {
    const table = m[2];
    if ((VALID_TABLES as string[]).includes(table) && !joinTables[table]) {
      joinTables[table] = await getCache(table as EntityName);
    }
  }
  return rows.map((row) => {
    const enriched: Row = { ...row };
    for (const m of matches) {
      const alias = m[1];
      const table = m[2];
      const list = joinTables[table];
      if (!list) continue;
      const fk = row[`${alias}_id`];
      enriched[alias] = fk ? (list.find((r) => r.id === fk) ?? null) : null;
    }
    return enriched;
  });
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
interface ExecResult<T = any> { data: T | null; error: { message: string } | null }

// eslint-disable-next-line @typescript-eslint/no-explicit-any
class QueryBuilder<T = any> implements PromiseLike<ExecResult<T>> {
  private entity: EntityName;
  private opType: 'select' | 'insert' | 'update' | 'delete' = 'select';
  private selectCols = '*';
  private filters: Filter[] = [];
  private orderCol?: string;
  private orderAsc = true;
  private limitN?: number;
  private single = false;
  private insertPayload?: Row;
  private updatePayload?: Row;

  constructor(entity: EntityName) {
    this.entity = entity;
  }

  select(cols = '*') {
    this.selectCols = cols;
    return this;
  }
  eq(col: string, val: unknown) { this.filters.push({ col, type: 'eq', val }); return this; }
  gte(col: string, val: unknown) { this.filters.push({ col, type: 'gte', val }); return this; }
  lte(col: string, val: unknown) { this.filters.push({ col, type: 'lte', val }); return this; }
  order(col: string, opts?: { ascending?: boolean }) { this.orderCol = col; this.orderAsc = opts?.ascending !== false; return this; }
  limit(n: number) { this.limitN = n; return this; }
  maybeSingle() { this.single = true; return this; }
  insert(payload: Row) { this.opType = 'insert'; this.insertPayload = payload; return this; }
  update(payload: Row) { this.opType = 'update'; this.updatePayload = payload; return this; }
  delete() { this.opType = 'delete'; return this; }

  then<TResult1 = ExecResult<T>, TResult2 = never>(
    onfulfilled?: ((value: ExecResult<T>) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
  ): PromiseLike<TResult1 | TResult2> {
    return this.execute().then(onfulfilled, onrejected);
  }

  private async execute(): Promise<ExecResult<T>> {
    if (this.opType === 'select') return this.executeSelect();
    if (this.opType === 'insert') return this.executeInsert();
    if (this.opType === 'update') return this.executeUpdate();
    return this.executeDelete();
  }

  private async executeSelect(): Promise<ExecResult<T>> {
    if (connectivity.getStatus()) {
      try {
        let q = supabase.from(this.entity).select(this.selectCols) as any; // eslint-disable-line @typescript-eslint/no-explicit-any
        for (const f of this.filters) q = q[f.type](f.col, f.val);
        if (this.orderCol) q = q.order(this.orderCol, { ascending: this.orderAsc });
        if (this.limitN != null) q = q.limit(this.limitN);
        const result = this.single ? await q.maybeSingle() : await q;
        if (!result.error) {
          const fullRowSelect = this.selectCols.trim() === '*' && this.filters.length === 0 && !this.single;
          if (fullRowSelect) {
            await replaceCache(this.entity, (result.data ?? []) as Row[]);
          } else if (Array.isArray(result.data)) {
            for (const row of result.data as Row[]) await mergePutCacheRow(this.entity, row);
          } else if (result.data) {
            await mergePutCacheRow(this.entity, result.data as Row);
          }
          return result as ExecResult<T>;
        }
        return result as ExecResult<T>;
      } catch {
        // network-level failure: fall through to local cache
      }
    }
    return this.executeLocalSelect();
  }

  private async executeLocalSelect(): Promise<ExecResult<T>> {
    let rows = await getCache<Row>(this.entity);
    for (const f of this.filters) rows = rows.filter((r) => applyFilter(r, f));
    if (this.orderCol) rows = sortRows(rows, this.orderCol, this.orderAsc);
    if (this.limitN != null) rows = rows.slice(0, this.limitN);
    rows = await attachJoins(rows, this.selectCols);
    if (this.single) {
      return { data: (rows[0] ?? null) as T | null, error: null };
    }
    return { data: rows as unknown as T, error: null };
  }

  private async executeInsert(): Promise<ExecResult<T>> {
    const payload = this.insertPayload ?? {};
    if (connectivity.getStatus()) {
      try {
        const { data, error } = await supabase.from(this.entity).insert(payload).select().maybeSingle();
        if (!error) {
          if (data) await putCacheRow(this.entity, data as Row);
          return { data: data as T, error: null };
        }
        return { data: null, error };
      } catch {
        // network-level failure: fall through to offline insert
      }
    }
    return this.executeLocalInsert(payload);
  }

  private async executeLocalInsert(payload: Row): Promise<ExecResult<T>> {
    const id = genLocalId();
    const now = new Date().toISOString();
    const record: Row = { id, created_at: now, updated_at: now, ...payload };
    await putCacheRow(this.entity, record);
    await addOutboxOp({
      entity: this.entity,
      type: 'insert',
      localId: id,
      targetId: id,
      payload,
      description: buildDescription(this.entity, 'insert', record),
    });
    return { data: record as T, error: null };
  }

  private getIdFilter(): string | undefined {
    return this.filters.find((f) => f.col === 'id' && f.type === 'eq')?.val as string | undefined;
  }

  private async executeUpdate(): Promise<ExecResult<T>> {
    const targetId = this.getIdFilter();
    if (!targetId) return { data: null, error: { message: 'update sem filtro de id' } };
    const payload = this.updatePayload ?? {};
    if (connectivity.getStatus()) {
      try {
        const { error } = await supabase.from(this.entity).update(payload).eq('id', targetId);
        if (!error) {
          const cached = await getCacheRow<Row>(this.entity, targetId);
          await putCacheRow(this.entity, { ...(cached ?? { id: targetId }), ...payload });
          return { data: null, error: null };
        }
        return { data: null, error };
      } catch {
        // network-level failure: fall through to offline update
      }
    }
    return this.executeLocalUpdate(targetId, payload);
  }

  private async executeLocalUpdate(targetId: string, payload: Row): Promise<ExecResult<T>> {
    const cached = await getCacheRow<Row>(this.entity, targetId);
    const merged = { ...(cached ?? { id: targetId }), ...payload };
    await putCacheRow(this.entity, merged);

    if (isLocalId(targetId)) {
      const pendingInsert = await findPendingInsert(this.entity, targetId);
      if (pendingInsert) {
        await updateOutboxOp(pendingInsert.opId, {
          payload: { ...pendingInsert.payload, ...payload },
          description: buildDescription(this.entity, 'insert', merged),
        });
        return { data: null, error: null };
      }
    }

    const pendingUpdate = await findPendingUpdate(this.entity, targetId);
    if (pendingUpdate) {
      await updateOutboxOp(pendingUpdate.opId, {
        payload: { ...pendingUpdate.payload, ...payload },
        description: buildDescription(this.entity, 'update', merged),
      });
    } else {
      await addOutboxOp({
        entity: this.entity,
        type: 'update',
        targetId,
        payload,
        description: buildDescription(this.entity, 'update', merged),
      });
    }
    return { data: null, error: null };
  }

  private async executeDelete(): Promise<ExecResult<T>> {
    const targetId = this.getIdFilter();
    if (!targetId) return { data: null, error: { message: 'delete sem filtro de id' } };
    if (connectivity.getStatus()) {
      try {
        const { error } = await supabase.from(this.entity).delete().eq('id', targetId);
        if (!error) {
          await deleteCacheRow(this.entity, targetId);
          return { data: null, error: null };
        }
        return { data: null, error };
      } catch {
        // network-level failure: fall through to offline delete
      }
    }
    return this.executeLocalDelete(targetId);
  }

  private async executeLocalDelete(targetId: string): Promise<ExecResult<T>> {
    const cached = await getCacheRow<Row>(this.entity, targetId);

    if (isLocalId(targetId)) {
      const pendingInsert = await findPendingInsert(this.entity, targetId);
      if (pendingInsert) {
        await removeOutboxOp(pendingInsert.opId);
        const ops = await getOutbox();
        for (const o of ops) {
          if (o.entity === this.entity && o.targetId === targetId) await removeOutboxOp(o.opId);
        }
        await deleteCacheRow(this.entity, targetId);
        return { data: null, error: null };
      }
    }

    await deleteCacheRow(this.entity, targetId);
    const ops = await getOutbox();
    for (const o of ops) {
      if (o.entity === this.entity && o.type === 'update' && o.targetId === targetId) await removeOutboxOp(o.opId);
    }
    await addOutboxOp({
      entity: this.entity,
      type: 'delete',
      targetId,
      description: buildDescription(this.entity, 'delete', cached ?? { id: targetId }),
    });
    return { data: null, error: null };
  }
}

// ---------------------------------------------------------------------------
// RPC (registrar_entrada / registrar_saida / estornar_movimentacao)
// ---------------------------------------------------------------------------

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type RpcResult = { data: any; error: { message: string } | null };

async function reconcileRpcOnline(name: string, params: Row, data: Row | null) {
  if (!data || typeof data !== 'object') return;
  if (name === 'registrar_entrada' || name === 'registrar_saida') {
    if (data.success && typeof data.novo_estoque === 'number') {
      const produtoId = params.p_produto_id as string;
      const produto = await getCacheRow<Row>('produtos', produtoId);
      if (produto) {
        await putCacheRow('produtos', { ...produto, estoque_atual: data.novo_estoque, updated_at: new Date().toISOString() });
      }
    }
  } else if (name === 'estornar_movimentacao') {
    if (data.success) {
      const movId = params.p_movimentacao_id as string;
      const mov = await getCacheRow<Row>('movimentacoes', movId);
      if (mov) {
        await putCacheRow('movimentacoes', {
          ...mov,
          estornada: true,
          estornada_at: new Date().toISOString(),
          estornada_usuario_id: params.p_usuario_id ?? null,
          estornada_usuario_nome: params.p_usuario_nome ?? null,
          estornada_motivo: params.p_motivo ?? null,
        });
        if (typeof data.novo_estoque === 'number') {
          const produto = await getCacheRow<Row>('produtos', mov.produto_id as string);
          if (produto) {
            await putCacheRow('produtos', { ...produto, estoque_atual: data.novo_estoque, updated_at: new Date().toISOString() });
          }
        }
      }
    }
  }
}

async function offlineRegistrarEntrada(params: Row): Promise<RpcResult> {
  const produtoId = params.p_produto_id as string;
  const produto = await getCacheRow<Row>('produtos', produtoId);
  if (!produto) {
    return { data: { success: false, message: 'Produto não encontrado no cache offline. Conecte-se à internet e tente novamente.' }, error: null };
  }
  const quantidade = Number(params.p_quantidade);
  const novoEstoque = Number(produto.estoque_atual ?? 0) + quantidade;
  await putCacheRow('produtos', { ...produto, estoque_atual: novoEstoque, updated_at: new Date().toISOString() });

  const movId = genLocalId();
  const now = new Date().toISOString();
  const mov: Row = {
    id: movId, produto_id: produtoId, tipo: 'ENTRADA', quantidade,
    colaborador_id: null, usuario_id: params.p_usuario_id ?? null, usuario_nome: params.p_usuario_nome ?? null,
    observacao: params.p_observacao ?? null, estornada: false, estornada_de: null,
    estornada_at: null, estornada_usuario_id: null, estornada_usuario_nome: null, estornada_motivo: null,
    created_at: now,
    produto: { descricao: produto.descricao, unidade: produto.unidade },
    colaborador: null,
  };
  await putCacheRow('movimentacoes', mov);

  await addOutboxOp({
    entity: 'movimentacoes', type: 'rpc', rpcName: 'registrar_entrada', localId: movId, targetId: movId,
    rpcParams: params,
    description: `Entrada (offline): ${quantidade} ${produto.unidade} de ${produto.descricao}`,
  });

  return { data: { success: true, message: 'Entrada registrada offline. Será sincronizada automaticamente.', novo_estoque: novoEstoque, produto_descricao: produto.descricao }, error: null };
}

async function offlineRegistrarSaida(params: Row): Promise<RpcResult> {
  const produtoId = params.p_produto_id as string;
  const produto = await getCacheRow<Row>('produtos', produtoId);
  if (!produto) {
    return { data: { success: false, message: 'Produto não encontrado no cache offline. Conecte-se à internet e tente novamente.' }, error: null };
  }
  const quantidade = Number(params.p_quantidade);
  const estoqueAtual = Number(produto.estoque_atual ?? 0);
  if (quantidade > estoqueAtual) {
    return { data: { success: false, message: 'Quantidade maior que o estoque disponível (verificação local, offline).', estoque_atual: estoqueAtual }, error: null };
  }
  const novoEstoque = estoqueAtual - quantidade;
  await putCacheRow('produtos', { ...produto, estoque_atual: novoEstoque, updated_at: new Date().toISOString() });

  let colaboradorNome: string | null = null;
  let colaboradorSetor: string | null = null;
  if (params.p_colaborador_id) {
    const colaborador = await getCacheRow<Row>('colaboradores', params.p_colaborador_id as string);
    colaboradorNome = (colaborador?.nome as string) ?? null;
    colaboradorSetor = (colaborador?.setor as string) ?? null;
  }

  const movId = genLocalId();
  const now = new Date().toISOString();
  const mov: Row = {
    id: movId, produto_id: produtoId, tipo: 'SAIDA', quantidade,
    colaborador_id: params.p_colaborador_id ?? null, usuario_id: params.p_usuario_id ?? null,
    usuario_nome: params.p_usuario_nome ?? null, observacao: params.p_observacao ?? null,
    estornada: false, estornada_de: null, estornada_at: null, estornada_usuario_id: null,
    estornada_usuario_nome: null, estornada_motivo: null, created_at: now,
    produto: { descricao: produto.descricao, unidade: produto.unidade },
    colaborador: colaboradorNome ? { nome: colaboradorNome, setor: colaboradorSetor } : null,
  };
  await putCacheRow('movimentacoes', mov);

  await addOutboxOp({
    entity: 'movimentacoes', type: 'rpc', rpcName: 'registrar_saida', localId: movId, targetId: movId,
    rpcParams: params,
    description: `Saída (offline): ${quantidade} ${produto.unidade} de ${produto.descricao}${colaboradorNome ? ' — ' + colaboradorNome : ''}`,
  });

  return {
    data: { success: true, message: 'Saída registrada offline. Será sincronizada automaticamente.', novo_estoque: novoEstoque, estoque_minimo: produto.estoque_minimo, produto_descricao: produto.descricao },
    error: null,
  };
}

async function offlineEstornar(params: Row): Promise<RpcResult> {
  const movId = params.p_movimentacao_id as string;
  const mov = await getCacheRow<Row>('movimentacoes', movId);
  if (!mov) return { data: { success: false, message: 'Movimentação não encontrada no cache offline.' }, error: null };
  if (mov.estornada) return { data: { success: false, message: 'Esta movimentação já foi estornada.' }, error: null };
  if (mov.tipo !== 'ENTRADA' && mov.tipo !== 'SAIDA') {
    return { data: { success: false, message: 'Apenas entradas e saídas podem ser estornadas.' }, error: null };
  }
  if (!params.p_motivo || !String(params.p_motivo).trim()) {
    return { data: { success: false, message: 'Informe o motivo do estorno.' }, error: null };
  }

  const produto = await getCacheRow<Row>('produtos', mov.produto_id as string);
  if (!produto) return { data: { success: false, message: 'Produto não encontrado no cache offline.' }, error: null };

  let novoEstoque = Number(produto.estoque_atual ?? 0);
  novoEstoque = mov.tipo === 'ENTRADA' ? novoEstoque - Number(mov.quantidade) : novoEstoque + Number(mov.quantidade);
  if (novoEstoque < 0) {
    return { data: { success: false, message: 'Estoque insuficiente para estornar esta movimentação (ficaria negativo).' }, error: null };
  }

  await putCacheRow('produtos', { ...produto, estoque_atual: novoEstoque, updated_at: new Date().toISOString() });

  const now = new Date().toISOString();
  const updatedMov: Row = {
    ...mov, estornada: true, estornada_at: now,
    estornada_usuario_id: params.p_usuario_id ?? null,
    estornada_usuario_nome: params.p_usuario_nome ?? null,
    estornada_motivo: String(params.p_motivo).trim(),
  };
  await putCacheRow('movimentacoes', updatedMov);

  if (isLocalId(movId)) {
    const pendingRpc = await findPendingRpcByLocalMovimentacao(movId);
    if (pendingRpc) {
      // The reversed record was itself created offline and never synced —
      // just cancel its creation instead of queueing a new reversal.
      await removeOutboxOp(pendingRpc.opId);
      await deleteCacheRow('movimentacoes', movId);
      return { data: { success: true, message: 'Lançamento cancelado (ainda não havia sido sincronizado).', novo_estoque: novoEstoque }, error: null };
    }
  }

  await addOutboxOp({
    entity: 'movimentacoes', type: 'rpc', rpcName: 'estornar_movimentacao', targetId: movId,
    rpcParams: params,
    description: `Estorno (offline) de ${mov.tipo === 'ENTRADA' ? 'entrada' : 'saída'}: ${mov.quantidade} ${produto.unidade} de ${produto.descricao}`,
  });

  return { data: { success: true, message: 'Estorno registrado offline. Será sincronizado automaticamente.', novo_estoque: novoEstoque }, error: null };
}

async function rpc(name: string, params: Row): Promise<RpcResult> {
  if (connectivity.getStatus()) {
    try {
      const { data, error } = await supabase.rpc(name, params);
      if (!error) {
        await reconcileRpcOnline(name, params, data as Row);
        return { data, error: null };
      }
      return { data, error };
    } catch {
      // network-level failure: fall through to offline emulation
    }
  }
  if (name === 'registrar_entrada') return offlineRegistrarEntrada(params);
  if (name === 'registrar_saida') return offlineRegistrarSaida(params);
  if (name === 'estornar_movimentacao') return offlineEstornar(params);
  return { data: { success: false, message: 'Operação não suportada offline.' }, error: null };
}

// ---------------------------------------------------------------------------
// Cache warm-up
// ---------------------------------------------------------------------------

/** Warms up the local cache right after an online login so the app keeps working if connectivity drops later. */
export async function prefetchAll(): Promise<void> {
  if (!connectivity.getStatus()) return;
  try {
    const [prod, colab, users] = await Promise.all([
      supabase.from('produtos').select('*').order('descricao'),
      supabase.from('colaboradores').select('*').order('nome'),
      supabase.from('usuarios').select('*').order('username'),
    ]);
    if (!prod.error) await replaceCache('produtos', prod.data ?? []);
    if (!colab.error) await replaceCache('colaboradores', colab.data ?? []);
    if (!users.error) await replaceCache('usuarios', users.data ?? []);

    const sixMonthsAgo = new Date();
    sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 6);
    const mov = await supabase
      .from('movimentacoes')
      .select('*, produto:produtos(descricao, unidade), colaborador:colaboradores(nome, setor)')
      .gte('created_at', sixMonthsAgo.toISOString())
      .order('created_at', { ascending: false });
    if (!mov.error) await replaceCache('movimentacoes', mov.data ?? []);
  } catch {
    // best-effort warm-up; safe to ignore failures here
  }
}

export const db = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  from<T = any>(table: EntityName) {
    return new QueryBuilder<T>(table);
  },
  rpc,
};
