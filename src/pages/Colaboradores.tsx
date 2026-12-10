import { useEffect, useState } from 'react';
import { db } from '@/lib/db';
import { PageHeader } from '@/components/Layout';
import { DataTable } from '@/components/FormControls';
import { Modal, ConfirmModal } from '@/components/Modal';
import { useToast } from '@/components/Toast';
import { Spinner } from '@/components/Spinner';
import type { Colaborador } from '@/types';
import { Plus, Pencil, Trash2, Search, UserCheck, UserX } from 'lucide-react';

export function Colaboradores() {
  const toast = useToast();
  const [colaboradores, setColaboradores] = useState<Colaborador[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Colaborador | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({ nome: '', setor: '', ativo: true });

  async function load() {
    setLoading(true);
    const { data, error } = await db.from('colaboradores').select('*').order('nome');
    if (error) {
      toast.error('Erro ao carregar colaboradores.');
    } else {
      setColaboradores((data as Colaborador[]) ?? []);
    }
    setLoading(false);
  }

  useEffect(() => { load(); }, []);

  function openNew() {
    setEditing(null);
    setForm({ nome: '', setor: '', ativo: true });
    setModalOpen(true);
  }

  function openEdit(c: Colaborador) {
    setEditing(c);
    setForm({ nome: c.nome, setor: c.setor ?? '', ativo: c.ativo });
    setModalOpen(true);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const nome = form.nome.trim();
    if (!nome) {
      toast.warning('Nome é obrigatório.');
      return;
    }

    // Check duplicate active name
    const dup = colaboradores.find(
      (c) => c.nome.toUpperCase() === nome.toUpperCase() && c.id !== editing?.id && c.ativo
    );
    if (dup) {
      toast.warning('Já existe um colaborador ativo com este nome.');
      return;
    }

    setSaving(true);
    if (editing) {
      const { error } = await db
        .from('colaboradores')
        .update({ nome, setor: form.setor.trim() || null, ativo: form.ativo, updated_at: new Date().toISOString() })
        .eq('id', editing.id);
      if (error) {
        toast.error('Erro ao atualizar colaborador.');
      } else {
        toast.success('Colaborador atualizado com sucesso!');
        setModalOpen(false);
        load();
      }
    } else {
      const { error } = await db.from('colaboradores').insert({
        nome,
        setor: form.setor.trim() || null,
        ativo: form.ativo,
      });
      if (error) {
        toast.error('Erro ao cadastrar colaborador.');
      } else {
        toast.success('Colaborador cadastrado com sucesso!');
        setModalOpen(false);
        load();
      }
    }
    setSaving(false);
  }

  async function confirmDelete() {
    if (!deleteId) return;
    const { error } = await db.from('colaboradores').delete().eq('id', deleteId);
    if (error) {
      toast.error('Erro ao excluir colaborador.');
    } else {
      toast.success('Colaborador excluído com sucesso!');
      load();
    }
  }

  async function toggleAtivo(c: Colaborador) {
    const { error } = await db
      .from('colaboradores')
      .update({ ativo: !c.ativo, updated_at: new Date().toISOString() })
      .eq('id', c.id);
    if (error) {
      toast.error('Erro ao alterar status.');
    } else {
      toast.success(`Colaborador ${!c.ativo ? 'ativado' : 'inativado'}.`);
      load();
    }
  }

  const filtered = colaboradores.filter((c) =>
    c.nome.toLowerCase().includes(search.toLowerCase()) ||
    (c.setor ?? '').toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div>
      <PageHeader
        title="Colaboradores"
        subtitle="Cadastro de colaboradores"
        actions={
          <button
            onClick={openNew}
            className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium px-4 py-2 rounded-lg transition"
          >
            <Plus className="w-4 h-4" />
            Novo Colaborador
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
              placeholder="Buscar colaborador..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:border-blue-500"
            />
          </div>
        </div>

        <DataTable
          columns={[
            { key: 'nome', label: 'Nome', sortable: true, sortValue: (r) => r.nome },
            { key: 'setor', label: 'Setor', sortable: true, sortValue: (r) => r.setor ?? '', render: (r) => r.setor ?? '—' },
            {
              key: 'ativo',
              label: 'Status',
              sortable: true,
              sortValue: (r) => (r.ativo ? 1 : 0),
              render: (r) => (
                <button
                  onClick={() => toggleAtivo(r)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium transition ${
                    r.ativo ? 'bg-emerald-100 text-emerald-700 hover:bg-emerald-200' : 'bg-gray-100 text-gray-500 hover:bg-gray-200'
                  }`}
                >
                  {r.ativo ? <UserCheck className="w-3 h-3" /> : <UserX className="w-3 h-3" />}
                  {r.ativo ? 'Ativo' : 'Inativo'}
                </button>
              ),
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
          emptyMessage="Nenhum colaborador cadastrado."
        />
      </div>

      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Editar Colaborador' : 'Novo Colaborador'}
        size="md"
      >
        <form onSubmit={save} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1.5">Nome Completo *</label>
            <input
              type="text"
              value={form.nome}
              onChange={(e) => setForm({ ...form, nome: e.target.value })}
              placeholder="Nome do colaborador"
              className="w-full px-3 py-2.5 border border-gray-300 rounded-lg focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 transition"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1.5">Setor</label>
            <input
              type="text"
              value={form.setor}
              onChange={(e) => setForm({ ...form, setor: e.target.value })}
              placeholder="Setor/Departamento"
              className="w-full px-3 py-2.5 border border-gray-300 rounded-lg focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 transition"
            />
          </div>

          <label className="flex items-center gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={form.ativo}
              onChange={(e) => setForm({ ...form, ativo: e.target.checked })}
              className="w-4 h-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
            />
            <span className="text-sm text-gray-700">Colaborador ativo</span>
          </label>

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
        title="Excluir Colaborador"
        message="Deseja realmente excluir este colaborador? Esta ação não pode ser desfeita."
        confirmText="Excluir"
      />
    </div>
  );
}
