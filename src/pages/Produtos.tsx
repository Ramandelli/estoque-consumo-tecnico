import { useEffect, useState } from 'react';
import { db } from '@/lib/db';
import { PageHeader } from '@/components/Layout';
import { DataTable } from '@/components/FormControls';
import { Modal, ConfirmModal } from '@/components/Modal';
import { useToast } from '@/components/Toast';
import { Spinner } from '@/components/Spinner';
import { matchesSearchTerms } from '@/lib/search';
import type { Produto, Unidade } from '@/types';
import { Plus, Pencil, Trash2, Search, Package } from 'lucide-react';

const UNIDADES: Unidade[] = ['UN', 'CX', 'PCT', 'LT', 'KG'];

export function Produtos() {
  const toast = useToast();
  const [produtos, setProdutos] = useState<Produto[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Produto | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    descricao: '',
    unidade: 'UN' as Unidade,
    estoque_minimo: '0',
    observacoes: '',
  });

  async function load() {
    setLoading(true);
    const { data, error } = await db.from('produtos').select('*').order('descricao');
    if (error) {
      toast.error('Erro ao carregar produtos.');
    } else {
      setProdutos((data as Produto[]) ?? []);
    }
    setLoading(false);
  }

  useEffect(() => { load(); }, []);

  function openNew() {
    setEditing(null);
    setForm({ descricao: '', unidade: 'UN', estoque_minimo: '0', observacoes: '' });
    setModalOpen(true);
  }

  function openEdit(p: Produto) {
    setEditing(p);
    setForm({
      descricao: p.descricao,
      unidade: p.unidade,
      estoque_minimo: String(p.estoque_minimo),
      observacoes: p.observacoes ?? '',
    });
    setModalOpen(true);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const descricao = form.descricao.trim().toUpperCase();
    if (!descricao) {
      toast.warning('Descrição é obrigatória.');
      return;
    }
    const minimo = parseInt(form.estoque_minimo, 10);
    if (isNaN(minimo) || minimo < 0) {
      toast.warning('Estoque mínimo deve ser um número positivo.');
      return;
    }

    // Check duplicate
    const dup = produtos.find((p) => p.descricao.toUpperCase() === descricao && p.id !== editing?.id);
    if (dup) {
      toast.warning('Já existe um produto com esta descrição.');
      return;
    }

    setSaving(true);
    if (editing) {
      const { error } = await db
        .from('produtos')
        .update({
          descricao,
          unidade: form.unidade,
          estoque_minimo: minimo,
          observacoes: form.observacoes.trim() || null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', editing.id);
      if (error) {
        toast.error('Erro ao atualizar produto.');
      } else {
        toast.success('Produto atualizado com sucesso!');
        setModalOpen(false);
        load();
      }
    } else {
      // Generate auto code
      const count = produtos.length + 1;
      const codigo = `PROD${String(count).padStart(4, '0')}`;
      const { error } = await db.from('produtos').insert({
        codigo,
        descricao,
        unidade: form.unidade,
        estoque_minimo: minimo,
        estoque_atual: 0,
        observacoes: form.observacoes.trim() || null,
      });
      if (error) {
        toast.error('Erro ao cadastrar produto.');
      } else {
        toast.success('Produto cadastrado com sucesso!');
        setModalOpen(false);
        load();
      }
    }
    setSaving(false);
  }

  async function confirmDelete() {
    if (!deleteId) return;
    const { error } = await db.from('produtos').delete().eq('id', deleteId);
    if (error) {
      toast.error('Erro ao excluir produto. Verifique se há movimentações vinculadas.');
    } else {
      toast.success('Produto excluído com sucesso!');
      load();
    }
  }

  const filtered = produtos.filter((p) => matchesSearchTerms([p.descricao, p.codigo], search));

  return (
    <div>
      <PageHeader
        title="Produtos"
        subtitle="Cadastro de produtos de consumo"
        actions={
          <button
            onClick={openNew}
            className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium px-4 py-2 rounded-lg transition"
          >
            <Plus className="w-4 h-4" />
            Novo Produto
          </button>
        }
      />

      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
        <div className="p-4 border-b border-gray-100">
          <div className="relative max-w-xs">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar produto..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:border-blue-500"
            />
          </div>
        </div>

        <DataTable
          columns={[
            { key: 'codigo', label: 'Código', sortable: true, sortValue: (r) => r.codigo ?? '' },
            { key: 'descricao', label: 'Descrição', sortable: true, sortValue: (r) => r.descricao },
            { key: 'unidade', label: 'Unidade' },
            { key: 'estoque_atual', label: 'Estoque Atual', sortable: true, sortValue: (r) => r.estoque_atual, render: (r) => <span className="font-semibold">{r.estoque_atual}</span> },
            { key: 'estoque_minimo', label: 'Mínimo', sortable: true, sortValue: (r) => r.estoque_minimo },
            {
              key: 'status',
              label: 'Status',
              render: (r) => {
                if (r.estoque_atual < r.estoque_minimo) return <span className="px-2 py-1 rounded-full text-xs font-medium bg-red-100 text-red-700">Abaixo do mínimo</span>;
                if (r.estoque_atual === r.estoque_minimo) return <span className="px-2 py-1 rounded-full text-xs font-medium bg-orange-100 text-orange-700">No mínimo</span>;
                return <span className="px-2 py-1 rounded-full text-xs font-medium bg-emerald-100 text-emerald-700">Normal</span>;
              },
            },
            {
              key: 'actions',
              label: 'Ações',
              render: (r) => (
                <div className="flex items-center gap-1">
                  <button onClick={() => openEdit(r)} className="p-1.5 text-gray-500 hover:text-blue-600 hover:bg-blue-50 rounded-md transition">
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button onClick={() => setDeleteId(r.id)} className="p-1.5 text-gray-500 hover:text-red-600 hover:bg-red-50 rounded-md transition">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ),
            },
          ]}
          data={filtered}
          loading={loading}
          emptyMessage="Nenhum produto cadastrado."
        />
      </div>

      {/* Form modal */}
      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Editar Produto' : 'Novo Produto'}
        size="md"
      >
        <form onSubmit={save} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1.5">Descrição *</label>
            <input
              type="text"
              value={form.descricao}
              onChange={(e) => setForm({ ...form, descricao: e.target.value })}
              placeholder="Descrição do produto"
              className="w-full px-3 py-2.5 border border-gray-300 rounded-lg focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 transition uppercase"
            />
            <p className="text-xs text-gray-400 mt-1">Será convertido para maiúsculas.</p>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1.5">Unidade</label>
              <select
                value={form.unidade}
                onChange={(e) => setForm({ ...form, unidade: e.target.value as Unidade })}
                className="w-full px-3 py-2.5 border border-gray-300 rounded-lg focus:outline-none focus:border-blue-500 bg-white"
              >
                {UNIDADES.map((u) => <option key={u} value={u}>{u}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1.5">Estoque Mínimo</label>
              <input
                type="number"
                min={0}
                value={form.estoque_minimo}
                onChange={(e) => setForm({ ...form, estoque_minimo: e.target.value })}
                className="w-full px-3 py-2.5 border border-gray-300 rounded-lg focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1.5">Observações</label>
            <textarea
              value={form.observacoes}
              onChange={(e) => setForm({ ...form, observacoes: e.target.value })}
              rows={3}
              className="w-full px-3 py-2.5 border border-gray-300 rounded-lg focus:outline-none focus:border-blue-500 resize-none"
            />
          </div>

          {!editing && (
            <div className="flex items-center gap-2 text-xs text-gray-500 bg-gray-50 rounded-lg px-3 py-2">
              <Package className="w-4 h-4" />
              <span>O código será gerado automaticamente. Estoque inicial: 0.</span>
            </div>
          )}

          <div className="flex justify-end gap-3 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50 transition font-medium">
              Cancelar
            </button>
            <button type="submit" disabled={saving} className="flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition font-medium disabled:opacity-60">
              {saving ? <Spinner size="sm" /> : <Plus className="w-4 h-4" />}
              {editing ? 'Salvar' : 'Cadastrar'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        isOpen={!!deleteId}
        onClose={() => setDeleteId(null)}
        onConfirm={confirmDelete}
        title="Excluir Produto"
        message="Deseja realmente excluir este produto? Esta ação não pode ser desfeita."
        confirmText="Excluir"
      />
    </div>
  );
}
