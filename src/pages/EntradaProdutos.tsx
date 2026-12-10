import { useEffect, useState } from 'react';
import { db } from '@/lib/db';
import { PageHeader } from '@/components/Layout';
import { SearchableSelect } from '@/components/FormControls';
import { useToast } from '@/components/Toast';
import { useAuth } from '@/context/AuthContext';
import { Spinner } from '@/components/Spinner';
import { formatDateTime } from '@/lib/date';
import type { Produto } from '@/types';
import { ArrowDownToLine, Plus, Trash2, Save } from 'lucide-react';

interface EntradaItem {
  produto_id: string;
  descricao: string;
  unidade: string;
  quantidade: number;
  observacao: string;
}

export function EntradaProdutos() {
  const toast = useToast();
  const { user } = useAuth();
  const [produtos, setProdutos] = useState<Produto[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [produtoSel, setProdutoSel] = useState('');
  const [quantidade, setQuantidade] = useState('');
  const [observacao, setObservacao] = useState('');
  const [itens, setItens] = useState<EntradaItem[]>([]);

  useEffect(() => {
    async function load() {
      setLoading(true);
      const { data } = await db.from('produtos').select('*').order('descricao');
      setProdutos((data as Produto[]) ?? []);
      setLoading(false);
    }
    load();
  }, []);

  function addItem() {
    if (!produtoSel) {
      toast.warning('Selecione um produto.');
      return;
    }
    const q = parseInt(quantidade, 10);
    if (!q || q <= 0) {
      toast.warning('Informe uma quantidade válida.');
      return;
    }
    const produto = produtos.find((p) => p.id === produtoSel);
    if (!produto) return;

    const existing = itens.findIndex((i) => i.produto_id === produtoSel);
    if (existing >= 0) {
      setItens(itens.map((i, idx) => idx === existing ? { ...i, quantidade: i.quantidade + q } : i));
    } else {
      setItens([...itens, {
        produto_id: produto.id,
        descricao: produto.descricao,
        unidade: produto.unidade,
        quantidade: q,
        observacao: observacao.trim(),
      }]);
    }
    setProdutoSel('');
    setQuantidade('');
    setObservacao('');
    toast.success('Item adicionado à grade.');
  }

  function removeItem(idx: number) {
    setItens(itens.filter((_, i) => i !== idx));
  }

  async function salvarEntrada() {
    if (itens.length === 0) {
      toast.warning('Adicione pelo menos um item à grade.');
      return;
    }
    setSaving(true);
    let allOk = true;
    for (const item of itens) {
      const { data, error } = await db.rpc('registrar_entrada', {
        p_produto_id: item.produto_id,
        p_quantidade: item.quantidade,
        p_usuario_id: user?.id,
        p_usuario_nome: user?.nome ?? user?.username,
        p_observacao: item.observacao || null,
      });
      if (error || (data && !data.success)) {
        allOk = false;
        toast.error(`Erro ao registrar entrada de ${item.descricao}.`);
      }
    }
    setSaving(false);
    if (allOk) {
      toast.success('Entrada(s) registrada(s) com sucesso!');
      setItens([]);
    }
  }

  const produtoOptions = produtos.map((p) => ({
    value: p.id,
    label: p.descricao,
    sublabel: `${p.codigo ?? 'Sem código'} • Estoque: ${p.estoque_atual} ${p.unidade}`,
  }));

  if (loading) {
    return <div className="flex items-center justify-center h-64"><Spinner size="lg" /></div>;
  }

  return (
    <div>
      <PageHeader title="Entrada de Produtos" subtitle="Registre entradas de produtos no estoque" />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Form */}
        <div className="lg:col-span-1">
          <div className="bg-white rounded-xl border border-gray-200 p-5">
            <div className="flex items-center gap-2 mb-4">
              <ArrowDownToLine className="w-5 h-5 text-emerald-600" />
              <h3 className="text-sm font-semibold text-gray-700">Adicionar Produto</h3>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1.5">Produto *</label>
                <SearchableSelect
                  options={produtoOptions}
                  value={produtoSel}
                  onChange={setProdutoSel}
                  placeholder="Selecione um produto"
                  emptyMessage="Nenhum produto encontrado"
                />
                <p className="text-xs text-amber-600 mt-1">Selecione um produto já cadastrado. Não é permitido digitar livremente.</p>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1.5">Quantidade *</label>
                <input
                  type="number"
                  min={1}
                  value={quantidade}
                  onChange={(e) => setQuantidade(e.target.value)}
                  placeholder="Quantidade"
                  className="w-full px-3 py-2.5 border border-gray-300 rounded-lg focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1.5">Observação</label>
                <textarea
                  value={observacao}
                  onChange={(e) => setObservacao(e.target.value)}
                  rows={2}
                  className="w-full px-3 py-2.5 border border-gray-300 rounded-lg focus:outline-none focus:border-blue-500 resize-none"
                />
              </div>

              <button
                onClick={addItem}
                className="w-full flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium py-2.5 rounded-lg transition"
              >
                <Plus className="w-4 h-4" />
                Adicionar à Grade
              </button>
            </div>
          </div>
        </div>

        {/* Grid */}
        <div className="lg:col-span-2">
          <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
              <h3 className="text-sm font-semibold text-gray-700">Grade Temporária de Entrada</h3>
              {itens.length > 0 && (
                <button
                  onClick={salvarEntrada}
                  disabled={saving}
                  className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium px-4 py-2 rounded-lg transition disabled:opacity-60"
                >
                  {saving ? <Spinner size="sm" /> : <Save className="w-4 h-4" />}
                  Salvar Entrada
                </button>
              )}
            </div>

            {itens.length === 0 ? (
              <p className="px-5 py-12 text-center text-sm text-gray-400">
                Nenhum item adicionado. Selecione um produto e clique em "Adicionar à Grade".
              </p>
            ) : (
              <table className="w-full">
                <thead>
                  <tr className="border-b border-gray-200 bg-gray-50">
                    <th className="text-left px-4 py-3 text-xs font-semibold text-gray-600 uppercase">Produto</th>
                    <th className="text-left px-4 py-3 text-xs font-semibold text-gray-600 uppercase">Un.</th>
                    <th className="text-left px-4 py-3 text-xs font-semibold text-gray-600 uppercase">Qtd</th>
                    <th className="text-left px-4 py-3 text-xs font-semibold text-gray-600 uppercase">Observação</th>
                    <th className="px-4 py-3"></th>
                  </tr>
                </thead>
                <tbody>
                  {itens.map((item, idx) => (
                    <tr key={idx} className="border-b border-gray-50">
                      <td className="px-4 py-3 text-sm text-gray-800 font-medium">{item.descricao}</td>
                      <td className="px-4 py-3 text-sm text-gray-500">{item.unidade}</td>
                      <td className="px-4 py-3 text-sm text-gray-800 font-semibold">{item.quantidade}</td>
                      <td className="px-4 py-3 text-sm text-gray-500">{item.observacao || '—'}</td>
                      <td className="px-4 py-3 text-right">
                        <button onClick={() => removeItem(idx)} className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-md transition">
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {itens.length > 0 && (
              <div className="px-5 py-3 bg-gray-50 border-t border-gray-100 text-xs text-gray-500">
                Total de itens: {itens.length} • Quantidade total: {itens.reduce((s, i) => s + i.quantidade, 0)}
                <br />
                <span className="text-gray-400">A entrada será registrada com usuário e data/hora ({formatDateTime(new Date().toISOString())}) ao salvar.</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
