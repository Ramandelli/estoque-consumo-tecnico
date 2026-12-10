import { useEffect, useState } from 'react';
import { db } from '@/lib/db';
import { PageHeader } from '@/components/Layout';
import { SearchableSelect } from '@/components/FormControls';
import { Modal } from '@/components/Modal';
import { useToast } from '@/components/Toast';
import { useAuth } from '@/context/AuthContext';
import { Spinner } from '@/components/Spinner';
import { formatDateTime } from '@/lib/date';
import type { Produto, Colaborador } from '@/types';
import { ArrowUpFromLine, Plus, Trash2, Save, ShoppingCart, AlertTriangle, AlertCircle } from 'lucide-react';

interface CarrinhoItem {
  produto_id: string;
  descricao: string;
  unidade: string;
  quantidade: number;
  colaborador_id: string;
  colaborador_nome: string;
  observacao: string;
}

export function SaidaProdutos() {
  const toast = useToast();
  const { user } = useAuth();
  const [produtos, setProdutos] = useState<Produto[]>([]);
  const [colaboradores, setColaboradores] = useState<Colaborador[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [produtoSel, setProdutoSel] = useState('');
  const [quantidade, setQuantidade] = useState('');
  const [colaboradorSel, setColaboradorSel] = useState('');
  const [observacao, setObservacao] = useState('');
  const [carrinho, setCarrinho] = useState<CarrinhoItem[]>([]);

  const [alertaModal, setAlertaModal] = useState<{ tipo: 'minimo' | 'critico'; produto: string } | null>(null);

  useEffect(() => {
    async function load() {
      setLoading(true);
      const [pRes, cRes] = await Promise.all([
        db.from('produtos').select('*').order('descricao'),
        db.from('colaboradores').select('*').eq('ativo', true).order('nome'),
      ]);
      setProdutos((pRes.data as Produto[]) ?? []);
      setColaboradores((cRes.data as Colaborador[]) ?? []);
      setLoading(false);
    }
    load();
  }, []);

  // Compute reserved quantities per product (in cart)
  const reservado = new Map<string, number>();
  carrinho.forEach((item) => {
    reservado.set(item.produto_id, (reservado.get(item.produto_id) ?? 0) + item.quantidade);
  });

  // Available stock = current - reserved
  function saldoDisponivel(produtoId: string): number {
    const produto = produtos.find((p) => p.id === produtoId);
    if (!produto) return 0;
    return produto.estoque_atual - (reservado.get(produtoId) ?? 0);
  }

  function addToCart() {
    if (!produtoSel) {
      toast.warning('Selecione um produto.');
      return;
    }
    if (!colaboradorSel) {
      toast.warning('Selecione um colaborador.');
      return;
    }
    const q = parseInt(quantidade, 10);
    if (!q || q <= 0) {
      toast.warning('Informe uma quantidade válida.');
      return;
    }

    const saldo = saldoDisponivel(produtoSel);
    if (q > saldo) {
      toast.error('Quantidade maior que o estoque disponível.');
      return;
    }

    const produto = produtos.find((p) => p.id === produtoSel);
    const colaborador = colaboradores.find((c) => c.id === colaboradorSel);
    if (!produto || !colaborador) return;

    setCarrinho([...carrinho, {
      produto_id: produto.id,
      descricao: produto.descricao,
      unidade: produto.unidade,
      quantidade: q,
      colaborador_id: colaborador.id,
      colaborador_nome: colaborador.nome,
      observacao: observacao.trim(),
    }]);
    setProdutoSel('');
    setQuantidade('');
    setColaboradorSel('');
    setObservacao('');
    toast.success('Item adicionado ao carrinho.');
  }

  function removeFromCart(idx: number) {
    setCarrinho(carrinho.filter((_, i) => i !== idx));
    toast.info('Item removido do carrinho. Saldo devolvido.');
  }

  async function salvarSaida() {
    if (carrinho.length === 0) {
      toast.warning('Adicione pelo menos um item ao carrinho.');
      return;
    }
    setSaving(true);
    let allOk = true;
    const alertas: { tipo: 'minimo' | 'critico'; produto: string }[] = [];

    for (const item of carrinho) {
      const { data, error } = await db.rpc('registrar_saida', {
        p_produto_id: item.produto_id,
        p_quantidade: item.quantidade,
        p_colaborador_id: item.colaborador_id,
        p_usuario_id: user?.id,
        p_usuario_nome: user?.nome ?? user?.username,
        p_observacao: item.observacao || null,
      });

      if (error) {
        allOk = false;
        toast.error(`Erro ao registrar saída de ${item.descricao}.`);
      } else if (data && !data.success) {
        allOk = false;
        toast.error(data.message || `Erro ao registrar saída de ${item.descricao}.`);
      } else if (data && data.success) {
        // Check stock alert
        const novoEstoque = data.novo_estoque as number;
        const minimo = data.estoque_minimo as number;
        if (novoEstoque < minimo) {
          alertas.push({ tipo: 'critico', produto: item.descricao });
        } else if (novoEstoque === minimo) {
          alertas.push({ tipo: 'minimo', produto: item.descricao });
        }
      }
    }

    setSaving(false);

    if (allOk) {
      toast.success('Saída(s) registrada(s) com sucesso!');
      setCarrinho([]);
      // Reload products to update stock
      const { data } = await db.from('produtos').select('*').order('descricao');
      setProdutos((data as Produto[]) ?? []);

      // Show first alert if any
      if (alertas.length > 0) {
        setAlertaModal(alertas[0]);
      }
    }
  }

  const produtoOptions = produtos.map((p) => ({
    value: p.id,
    label: p.descricao,
    sublabel: `${p.codigo ?? 'Sem código'} • Disponível: ${saldoDisponivel(p.id)} ${p.unidade}`,
  }));

  const colaboradorOptions = colaboradores.map((c) => ({
    value: c.id,
    label: c.nome,
    sublabel: c.setor ?? '',
  }));

  if (loading) {
    return <div className="flex items-center justify-center h-64"><Spinner size="lg" /></div>;
  }

  return (
    <div>
      <PageHeader title="Saída de Produtos" subtitle="Registre saídas de produtos por colaborador" />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Form */}
        <div className="lg:col-span-1">
          <div className="bg-white rounded-xl border border-gray-200 p-5">
            <div className="flex items-center gap-2 mb-4">
              <ArrowUpFromLine className="w-5 h-5 text-rose-600" />
              <h3 className="text-sm font-semibold text-gray-700">Adicionar ao Carrinho</h3>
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
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1.5">
                  Quantidade *
                  {produtoSel && (
                    <span className="ml-2 text-xs text-gray-400">
                      Disponível: <span className="font-bold text-gray-600">{saldoDisponivel(produtoSel)}</span>
                    </span>
                  )}
                </label>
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
                <label className="block text-sm font-medium text-gray-700 mb-1.5">Colaborador *</label>
                <SearchableSelect
                  options={colaboradorOptions}
                  value={colaboradorSel}
                  onChange={setColaboradorSel}
                  placeholder="Selecione um colaborador"
                  emptyMessage="Nenhum colaborador ativo"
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
                onClick={addToCart}
                className="w-full flex items-center justify-center gap-2 bg-rose-600 hover:bg-rose-700 text-white text-sm font-medium py-2.5 rounded-lg transition"
              >
                <Plus className="w-4 h-4" />
                Adicionar ao Carrinho
              </button>
            </div>
          </div>
        </div>

        {/* Cart */}
        <div className="lg:col-span-2">
          <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
              <div className="flex items-center gap-2">
                <ShoppingCart className="w-5 h-5 text-gray-600" />
                <h3 className="text-sm font-semibold text-gray-700">Carrinho de Saída</h3>
                {carrinho.length > 0 && (
                  <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-rose-100 text-rose-700">{carrinho.length}</span>
                )}
              </div>
              {carrinho.length > 0 && (
                <button
                  onClick={salvarSaida}
                  disabled={saving}
                  className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium px-4 py-2 rounded-lg transition disabled:opacity-60"
                >
                  {saving ? <Spinner size="sm" /> : <Save className="w-4 h-4" />}
                  Salvar Saída
                </button>
              )}
            </div>

            {carrinho.length === 0 ? (
              <p className="px-5 py-12 text-center text-sm text-gray-400">
                Nenhum item no carrinho. Selecione um produto, colaborador e quantidade.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr className="border-b border-gray-200 bg-gray-50">
                      <th className="text-left px-4 py-3 text-xs font-semibold text-gray-600 uppercase">Produto</th>
                      <th className="text-left px-4 py-3 text-xs font-semibold text-gray-600 uppercase">Qtd</th>
                      <th className="text-left px-4 py-3 text-xs font-semibold text-gray-600 uppercase">Colaborador</th>
                      <th className="text-left px-4 py-3 text-xs font-semibold text-gray-600 uppercase">Obs.</th>
                      <th className="px-4 py-3"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {carrinho.map((item, idx) => (
                      <tr key={idx} className="border-b border-gray-50">
                        <td className="px-4 py-3 text-sm text-gray-800 font-medium">{item.descricao}</td>
                        <td className="px-4 py-3 text-sm text-gray-800 font-semibold">{item.quantidade}</td>
                        <td className="px-4 py-3 text-sm text-gray-600">{item.colaborador_nome}</td>
                        <td className="px-4 py-3 text-sm text-gray-500">{item.observacao || '—'}</td>
                        <td className="px-4 py-3 text-right">
                          <button onClick={() => removeFromCart(idx)} className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-md transition">
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {carrinho.length > 0 && (
              <div className="px-5 py-3 bg-gray-50 border-t border-gray-100 text-xs text-gray-500">
                Total de itens: {carrinho.length} • Quantidade total: {carrinho.reduce((s, i) => s + i.quantidade, 0)}
                <br />
                <span className="text-gray-400">A saída será baixada do estoque com usuário e data/hora ({formatDateTime(new Date().toISOString())}) ao salvar.</span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Stock alert modal */}
      <Modal
        isOpen={!!alertaModal}
        onClose={() => setAlertaModal(null)}
        title={alertaModal?.tipo === 'critico' ? 'Alerta Crítico de Estoque' : 'Atenção: Estoque Mínimo'}
        size="sm"
        variant={alertaModal?.tipo === 'critico' ? 'danger' : 'warning'}
      >
        <div className="flex flex-col items-center text-center py-4">
          {alertaModal?.tipo === 'critico' ? (
            <AlertCircle className="w-14 h-14 text-red-500 mb-4" />
          ) : (
            <AlertTriangle className="w-14 h-14 text-orange-500 mb-4" />
          )}
          <p className="text-gray-700 leading-relaxed">
            {alertaModal?.tipo === 'critico'
              ? `Alerta crítico: o produto "${alertaModal?.produto}" está abaixo do estoque mínimo.`
              : `Atenção: o produto "${alertaModal?.produto}" atingiu o estoque mínimo.`}
          </p>
          <button
            onClick={() => setAlertaModal(null)}
            className="mt-6 px-6 py-2 rounded-lg bg-gray-800 hover:bg-gray-900 text-white text-sm font-medium transition"
          >
            Entendi
          </button>
        </div>
      </Modal>
    </div>
  );
}
