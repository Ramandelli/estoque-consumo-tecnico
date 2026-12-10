import { useEffect, useState } from 'react';
import { db } from '@/lib/db';
import { PageHeader } from '@/components/Layout';
import { useToast } from '@/components/Toast';
import { Spinner } from '@/components/Spinner';
import { matchesSearchTerms } from '@/lib/search';
import type { Produto } from '@/types';
import { Search, ClipboardList, AlertTriangle } from 'lucide-react';

export function ControleEstoque() {
  const toast = useToast();
  const [produtos, setProdutos] = useState<Produto[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'todos' | 'critico'>('todos');
  const [search, setSearch] = useState('');

  useEffect(() => {
    async function load() {
      setLoading(true);
      const { data, error } = await db.from('produtos').select('*').order('descricao');
      if (error) {
        toast.error('Erro ao carregar estoque.');
      } else {
        setProdutos((data as Produto[]) ?? []);
      }
      setLoading(false);
    }
    load();
  }, []);

  const todosFiltrados = produtos
    .filter((p) => matchesSearchTerms([p.descricao, p.codigo], search))
    .sort((a, b) => a.descricao.localeCompare(b.descricao));

  const criticos = produtos
    .filter((p) => p.estoque_atual <= p.estoque_minimo)
    .sort((a, b) => a.estoque_atual - b.estoque_atual);

  function statusInfo(p: Produto) {
    if (p.estoque_atual < p.estoque_minimo) {
      return { label: 'Abaixo do mínimo', bg: 'bg-red-50', text: 'text-red-700', border: 'border-l-red-500', dot: 'bg-red-500' };
    }
    if (p.estoque_atual === p.estoque_minimo) {
      return { label: 'No mínimo', bg: 'bg-orange-50', text: 'text-orange-700', border: 'border-l-orange-500', dot: 'bg-orange-500' };
    }
    return { label: 'Normal', bg: 'bg-emerald-50', text: 'text-emerald-700', border: 'border-l-emerald-500', dot: 'bg-emerald-500' };
  }

  if (loading) {
    return <div className="flex items-center justify-center h-64"><Spinner size="lg" /></div>;
  }

  return (
    <div>
      <PageHeader title="Controle de Estoque" subtitle="Acompanhe o saldo e status dos produtos" />

      {/* Tabs */}
      <div className="flex gap-1 mb-4">
        <button
          onClick={() => setTab('todos')}
          className={`px-4 py-2 text-sm font-medium rounded-t-lg transition ${
            tab === 'todos' ? 'bg-white border border-gray-200 border-b-white text-blue-600' : 'bg-gray-100 text-gray-500 hover:bg-gray-200'
          }`}
        >
          Todos os Produtos
        </button>
        <button
          onClick={() => setTab('critico')}
          className={`px-4 py-2 text-sm font-medium rounded-t-lg transition ${
            tab === 'critico' ? 'bg-white border border-gray-200 border-b-white text-red-600' : 'bg-gray-100 text-gray-500 hover:bg-gray-200'
          }`}
        >
          Estoque Crítico
        </button>
      </div>

      {tab === 'todos' ? (
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
          <div className="p-4 border-b border-gray-100">
            <div className="relative max-w-xs">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Busca instantânea por descrição..."
                className="w-full pl-9 pr-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-gray-200 bg-gray-50">
                  <th className="text-left px-4 py-3 text-xs font-semibold text-gray-600 uppercase">Produto</th>
                  <th className="text-left px-4 py-3 text-xs font-semibold text-gray-600 uppercase">Código</th>
                  <th className="text-left px-4 py-3 text-xs font-semibold text-gray-600 uppercase">Un.</th>
                  <th className="text-left px-4 py-3 text-xs font-semibold text-gray-600 uppercase">Estoque Atual</th>
                  <th className="text-left px-4 py-3 text-xs font-semibold text-gray-600 uppercase">Mínimo</th>
                  <th className="text-left px-4 py-3 text-xs font-semibold text-gray-600 uppercase">Status</th>
                </tr>
              </thead>
              <tbody>
                {todosFiltrados.length === 0 ? (
                  <tr><td colSpan={6} className="px-4 py-12 text-center text-sm text-gray-400">Nenhum produto encontrado.</td></tr>
                ) : (
                  todosFiltrados.map((p) => {
                    const s = statusInfo(p);
                    return (
                      <tr key={p.id} className={`border-b border-gray-50 border-l-4 ${s.border} ${s.bg}`}>
                        <td className="px-4 py-3 text-sm text-gray-800 font-medium">{p.descricao}</td>
                        <td className="px-4 py-3 text-sm text-gray-500">{p.codigo ?? '—'}</td>
                        <td className="px-4 py-3 text-sm text-gray-500">{p.unidade}</td>
                        <td className="px-4 py-3 text-sm text-gray-800 font-bold">{p.estoque_atual}</td>
                        <td className="px-4 py-3 text-sm text-gray-500">{p.estoque_minimo}</td>
                        <td className="px-4 py-3">
                          <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium ${s.text} bg-white border border-gray-200`}>
                            <span className={`w-2 h-2 rounded-full ${s.dot}`} />
                            {s.label}
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
          <div className="px-5 py-4 border-b border-gray-100 flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-red-500" />
            <h3 className="text-sm font-semibold text-gray-700">Estoque Crítico</h3>
            <span className="ml-auto px-3 py-1 rounded-full text-xs font-bold bg-red-100 text-red-700">
              {criticos.length} {criticos.length === 1 ? 'produto precisa' : 'produtos precisam'} de reposição
            </span>
          </div>

          {criticos.length === 0 ? (
            <div className="flex flex-col items-center py-12 text-center">
              <ClipboardList className="w-12 h-12 text-gray-300 mb-3" />
              <p className="text-sm text-gray-400">Nenhum produto em estado crítico. Tudo sob controle!</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-gray-200 bg-gray-50">
                    <th className="text-left px-4 py-3 text-xs font-semibold text-gray-600 uppercase">Produto</th>
                    <th className="text-left px-4 py-3 text-xs font-semibold text-gray-600 uppercase">Estoque Atual</th>
                    <th className="text-left px-4 py-3 text-xs font-semibold text-gray-600 uppercase">Mínimo</th>
                    <th className="text-left px-4 py-3 text-xs font-semibold text-gray-600 uppercase">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {criticos.map((p) => {
                    const s = statusInfo(p);
                    return (
                      <tr key={p.id} className={`border-b border-gray-50 border-l-4 ${s.border} ${s.bg}`}>
                        <td className="px-4 py-3 text-sm text-gray-800 font-medium">{p.descricao}</td>
                        <td className="px-4 py-3 text-sm text-gray-800 font-bold">{p.estoque_atual}</td>
                        <td className="px-4 py-3 text-sm text-gray-500">{p.estoque_minimo}</td>
                        <td className="px-4 py-3">
                          <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium ${s.text} bg-white border border-gray-200`}>
                            <span className={`w-2 h-2 rounded-full ${s.dot}`} />
                            {s.label}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
