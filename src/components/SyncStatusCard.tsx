import { useState } from 'react';
import { Modal } from '@/components/Modal';
import { Spinner } from '@/components/Spinner';
import { useSyncStatus } from '@/hooks/useSyncStatus';
import { formatDateTime } from '@/lib/date';
import {
  Wifi, WifiOff, RefreshCw, CheckCircle2, CloudOff, AlertTriangle, Trash2, Clock,
} from 'lucide-react';

const ENTITY_LABEL: Record<string, string> = {
  produtos: 'Produto',
  colaboradores: 'Colaborador',
  usuarios: 'Usuário',
  movimentacoes: 'Movimentação',
};

const TYPE_LABEL: Record<string, string> = {
  insert: 'Inclusão',
  update: 'Alteração',
  delete: 'Exclusão',
  rpc: 'Lançamento',
};

export function SyncStatusCard() {
  const { online, status, pendingOps, pendingCount, lastSyncAt, lastError, runSync, discardOp } = useSyncStatus();
  const [modalOpen, setModalOpen] = useState(false);

  const hasPending = pendingCount > 0;
  const hasError = status === 'error';

  const dotColor = !online ? 'bg-gray-400' : hasError ? 'bg-red-500' : hasPending ? 'bg-orange-500' : 'bg-emerald-500';
  const cardBorder = !online ? 'border-gray-200' : hasError ? 'border-red-200' : hasPending ? 'border-orange-200' : 'border-emerald-200';
  const cardBg = !online ? 'bg-gray-50' : hasError ? 'bg-red-50' : hasPending ? 'bg-orange-50' : 'bg-emerald-50';

  function statusText(): string {
    if (status === 'syncing') return 'Sincronizando...';
    if (!online) return hasPending ? `Offline — ${pendingCount} alteração(ões) aguardando sincronização` : 'Offline — trabalhando com dados locais';
    if (hasError) return 'Erro na sincronização — verifique os detalhes';
    if (hasPending) return `Online — ${pendingCount} alteração(ões) pendente(s) de sincronização`;
    return 'Online — tudo sincronizado';
  }

  return (
    <>
      <button
        onClick={() => setModalOpen(true)}
        className={`w-full flex items-center gap-3 rounded-xl border px-4 py-3 mb-6 text-left transition hover:brightness-95 ${cardBorder} ${cardBg}`}
      >
        <span className="relative flex h-3 w-3 flex-shrink-0">
          {(hasPending || hasError) && <span className={`animate-ping absolute inline-flex h-full w-full rounded-full ${dotColor} opacity-60`} />}
          <span className={`relative inline-flex rounded-full h-3 w-3 ${dotColor}`} />
        </span>

        <div className="flex items-center gap-2 flex-shrink-0">
          {online ? <Wifi className="w-4 h-4 text-gray-500" /> : <WifiOff className="w-4 h-4 text-gray-500" />}
          <span className="text-sm font-semibold text-gray-800">{online ? 'Online' : 'Offline'}</span>
        </div>

        <span className="text-sm text-gray-600 truncate flex-1">{statusText()}</span>

        {status === 'syncing' && <Spinner size="sm" />}

        {hasPending && status !== 'syncing' && (
          <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-white border border-gray-200 text-gray-700 flex-shrink-0">
            {pendingCount} pendente{pendingCount > 1 ? 's' : ''}
          </span>
        )}
      </button>

      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Sincronização"
        size="lg"
        variant={hasError ? 'danger' : 'default'}
      >
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2 text-sm text-gray-600">
              {online ? <CheckCircle2 className="w-4 h-4 text-emerald-600" /> : <CloudOff className="w-4 h-4 text-gray-400" />}
              <span>{online ? 'Conectado à internet' : 'Sem conexão com a internet'}</span>
            </div>
            {lastSyncAt && (
              <div className="flex items-center gap-1.5 text-xs text-gray-400">
                <Clock className="w-3.5 h-3.5" />
                Última sincronização: {formatDateTime(lastSyncAt)}
              </div>
            )}
          </div>

          {lastError && (
            <div className="flex items-start gap-2 bg-red-50 border border-red-200 text-red-700 text-sm rounded-lg px-3 py-2.5">
              <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" />
              <span>{lastError}</span>
            </div>
          )}

          {pendingOps.length === 0 ? (
            <div className="flex flex-col items-center py-10 text-center">
              <CheckCircle2 className="w-10 h-10 text-emerald-400 mb-3" />
              <p className="text-sm text-gray-500">Nenhuma alteração pendente. Tudo sincronizado com o servidor.</p>
            </div>
          ) : (
            <div className="border border-gray-200 rounded-lg overflow-hidden divide-y divide-gray-100 max-h-80 overflow-y-auto">
              {pendingOps.map((op) => (
                <div key={op.opId} className="flex items-center justify-between gap-3 px-3 py-2.5">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 mb-0.5">
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-bold uppercase bg-gray-100 text-gray-600">
                        {TYPE_LABEL[op.type] ?? op.type}
                      </span>
                      <span className="text-xs text-gray-400">{ENTITY_LABEL[op.entity] ?? op.entity}</span>
                      {op.status === 'error' && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-bold uppercase bg-red-100 text-red-700">Erro</span>
                      )}
                    </div>
                    <p className="text-sm text-gray-800 truncate">{op.description}</p>
                    {op.error && <p className="text-xs text-red-600 mt-0.5">{op.error}</p>}
                    <p className="text-xs text-gray-400 mt-0.5">{formatDateTime(op.createdAt)}</p>
                  </div>
                  {op.status === 'error' && (
                    <button
                      onClick={() => discardOp(op.opId)}
                      title="Descartar esta alteração (não será enviada ao servidor)"
                      className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-md transition flex-shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          <div className="flex justify-end gap-3 pt-2">
            <button
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50 transition font-medium text-sm"
            >
              Fechar
            </button>
            <button
              onClick={() => runSync()}
              disabled={!online || status === 'syncing'}
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition font-medium text-sm disabled:opacity-50"
            >
              {status === 'syncing' ? <Spinner size="sm" /> : <RefreshCw className="w-4 h-4" />}
              Sincronizar agora
            </button>
          </div>
        </div>
      </Modal>
    </>
  );
}
