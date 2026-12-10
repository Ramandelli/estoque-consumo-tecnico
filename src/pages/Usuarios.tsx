import { useEffect, useState } from 'react';
import { db } from '@/lib/db';
import bcrypt from 'bcryptjs';
import { PageHeader } from '@/components/Layout';
import { DataTable } from '@/components/FormControls';
import { Modal, ConfirmModal } from '@/components/Modal';
import { useToast } from '@/components/Toast';
import { useAuth } from '@/context/AuthContext';
import { Spinner } from '@/components/Spinner';
import type { Usuario, Perfil } from '@/types';
import { Plus, Pencil, Trash2, Search, UserCheck, UserX, ShieldCheck, Shield } from 'lucide-react';

export function Usuarios() {
  const toast = useToast();
  const { user: currentUser } = useAuth();
  const [usuarios, setUsuarios] = useState<Usuario[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Usuario | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [deleteUser, setDeleteUser] = useState<Usuario | null>(null);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    username: '',
    nome: '',
    senha: '',
    perfil: 'USUARIO' as Perfil,
    ativo: true,
    primeiro_acesso: false,
  });

  async function load() {
    setLoading(true);
    const { data } = await db.from('usuarios').select('*').order('username');
    setUsuarios((data as Usuario[]) ?? []);
    setLoading(false);
  }

  useEffect(() => { load(); }, []);

  function openNew() {
    setEditing(null);
    setForm({ username: '', nome: '', senha: '', perfil: 'USUARIO', ativo: true, primeiro_acesso: false });
    setModalOpen(true);
  }

  function openEdit(u: Usuario) {
    setEditing(u);
    setForm({ username: u.username, nome: u.nome ?? '', senha: '', perfil: u.perfil, ativo: u.ativo, primeiro_acesso: u.primeiro_acesso });
    setModalOpen(true);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const username = form.username.trim();
    if (!username) {
      toast.warning('Usuário é obrigatório.');
      return;
    }

    // Check duplicate username
    const dup = usuarios.find((u) => u.username.toLowerCase() === username.toLowerCase() && u.id !== editing?.id);
    if (dup) {
      toast.warning('Já existe um usuário com este login.');
      return;
    }

    setSaving(true);

    if (editing) {
      const update: Record<string, unknown> = {
        nome: form.nome.trim() || null,
        perfil: form.perfil,
        ativo: form.ativo,
        primeiro_acesso: form.primeiro_acesso,
        updated_at: new Date().toISOString(),
      };
      if (form.senha) {
        if (form.senha.length < 6) {
          toast.warning('A senha deve ter no mínimo 6 caracteres.');
          setSaving(false);
          return;
        }
        update.senha_hash = bcrypt.hashSync(form.senha, 10);
      }
      const { error } = await db.from('usuarios').update(update).eq('id', editing.id);
      if (error) {
        toast.error('Erro ao atualizar usuário.');
      } else {
        toast.success('Usuário atualizado com sucesso!');
        setModalOpen(false);
        load();
      }
    } else {
      if (!form.senha || form.senha.length < 6) {
        toast.warning('A senha deve ter no mínimo 6 caracteres.');
        setSaving(false);
        return;
      }
      const { error } = await db.from('usuarios').insert({
        username,
        nome: form.nome.trim() || null,
        senha_hash: bcrypt.hashSync(form.senha, 10),
        perfil: form.perfil,
        ativo: form.ativo,
        primeiro_acesso: form.primeiro_acesso,
      });
      if (error) {
        toast.error('Erro ao criar usuário.');
      } else {
        toast.success('Usuário criado com sucesso!');
        setModalOpen(false);
        load();
      }
    }
    setSaving(false);
  }

  async function toggleAtivo(u: Usuario) {
    if (!u.ativo) {
      // Reactivating - ok
    } else {
      // Deactivating - check if it's the last active admin
      if (u.perfil === 'ADMIN') {
        const activeAdmins = usuarios.filter((x) => x.perfil === 'ADMIN' && x.ativo);
        if (activeAdmins.length <= 1) {
          toast.warning('Não é possível inativar o último administrador ativo.');
          return;
        }
      }
      if (u.id === currentUser?.id) {
        toast.warning('Você não pode inativar seu próprio usuário.');
        return;
      }
    }
    const { error } = await db.from('usuarios').update({ ativo: !u.ativo, updated_at: new Date().toISOString() }).eq('id', u.id);
    if (error) {
      toast.error('Erro ao alterar status.');
    } else {
      toast.success(`Usuário ${!u.ativo ? 'ativado' : 'inativado'}.`);
      load();
    }
  }

  async function confirmDelete() {
    if (!deleteId) return;

    // Safety: cannot delete self
    if (deleteId === currentUser?.id) {
      toast.warning('Você não pode excluir seu próprio usuário.');
      return;
    }

    // Safety: cannot delete last active admin
    const u = usuarios.find((x) => x.id === deleteId);
    if (u?.perfil === 'ADMIN') {
      const activeAdmins = usuarios.filter((x) => x.perfil === 'ADMIN' && x.ativo);
      if (activeAdmins.length <= 1) {
        toast.warning('Não é possível excluir o último administrador ativo.');
        return;
      }
    }

    const { error } = await db.from('usuarios').delete().eq('id', deleteId);
    if (error) {
      toast.error('Erro ao excluir usuário.');
    } else {
      toast.success('Usuário excluído com sucesso!');
      load();
    }
  }

  function handleDeleteClick(u: Usuario) {
    if (u.id === currentUser?.id) {
      toast.warning('Você não pode excluir seu próprio usuário.');
      return;
    }
    setDeleteId(u.id);
    setDeleteUser(u);
  }

  const filtered = usuarios.filter((u) =>
    u.username.toLowerCase().includes(search.toLowerCase()) ||
    (u.nome ?? '').toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div>
      <PageHeader
        title="Usuários"
        subtitle="Gerencie usuários do sistema"
        actions={
          <button
            onClick={openNew}
            className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium px-4 py-2 rounded-lg transition"
          >
            <Plus className="w-4 h-4" />
            Novo Usuário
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
              placeholder="Buscar usuário..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:border-blue-500"
            />
          </div>
        </div>

        <DataTable
          columns={[
            { key: 'username', label: 'Usuário', sortable: true, sortValue: (r) => r.username, render: (r) => <span className="font-medium text-gray-800">{r.username}</span> },
            { key: 'nome', label: 'Nome', sortable: true, sortValue: (r) => r.nome ?? '', render: (r) => r.nome ?? '—' },
            {
              key: 'perfil',
              label: 'Perfil',
              sortable: true,
              sortValue: (r) => r.perfil,
              render: (r) => (
                <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium ${
                  r.perfil === 'ADMIN' ? 'bg-blue-100 text-blue-700' : 'bg-gray-100 text-gray-600'
                }`}>
                  {r.perfil === 'ADMIN' ? <ShieldCheck className="w-3 h-3" /> : <Shield className="w-3 h-3" />}
                  {r.perfil}
                </span>
              ),
            },
            {
              key: 'primeiro_acesso',
              label: '1º Acesso',
              render: (r) => r.primeiro_acesso ? <span className="text-xs text-orange-600 font-medium">Pendente</span> : <span className="text-xs text-emerald-600">OK</span>,
            },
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
                  <button
                    onClick={() => handleDeleteClick(r)}
                    disabled={r.id === currentUser?.id}
                    className="p-1.5 text-gray-500 hover:text-red-600 hover:bg-red-50 rounded-md transition disabled:opacity-30 disabled:cursor-not-allowed"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ),
            },
          ]}
          data={filtered}
          loading={loading}
          emptyMessage="Nenhum usuário cadastrado."
        />
      </div>

      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Editar Usuário' : 'Novo Usuário'}
        size="md"
      >
        <form onSubmit={save} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1.5">Usuário (login) *</label>
            <input
              type="text"
              value={form.username}
              onChange={(e) => setForm({ ...form, username: e.target.value })}
              placeholder="Login de acesso"
              className="w-full px-3 py-2.5 border border-gray-300 rounded-lg focus:outline-none focus:border-blue-500"
              disabled={!!editing}
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1.5">Nome Completo</label>
            <input
              type="text"
              value={form.nome}
              onChange={(e) => setForm({ ...form, nome: e.target.value })}
              placeholder="Nome do usuário"
              className="w-full px-3 py-2.5 border border-gray-300 rounded-lg focus:outline-none focus:border-blue-500"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1.5">
              Senha {editing && <span className="text-gray-400 font-normal">(deixe em branco para manter)</span>}
            </label>
            <input
              type="password"
              value={form.senha}
              onChange={(e) => setForm({ ...form, senha: e.target.value })}
              placeholder="Mínimo 6 caracteres"
              className="w-full px-3 py-2.5 border border-gray-300 rounded-lg focus:outline-none focus:border-blue-500"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1.5">Perfil</label>
            <select
              value={form.perfil}
              onChange={(e) => setForm({ ...form, perfil: e.target.value as Perfil })}
              className="w-full px-3 py-2.5 border border-gray-300 rounded-lg focus:outline-none focus:border-blue-500 bg-white"
            >
              <option value="USUARIO">USUARIO</option>
              <option value="ADMIN">ADMIN</option>
            </select>
          </div>

          <div className="flex items-center gap-6">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={form.ativo}
                onChange={(e) => setForm({ ...form, ativo: e.target.checked })}
                className="w-4 h-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
              />
              <span className="text-sm text-gray-700">Ativo</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={form.primeiro_acesso}
                onChange={(e) => setForm({ ...form, primeiro_acesso: e.target.checked })}
                className="w-4 h-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
              />
              <span className="text-sm text-gray-700">Forçar troca de senha</span>
            </label>
          </div>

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
        onClose={() => { setDeleteId(null); setDeleteUser(null); }}
        onConfirm={confirmDelete}
        title="Excluir Usuário"
        message={
          deleteUser?.username === 'teste'
            ? 'Deseja realmente excluir o usuário de teste?'
            : `Deseja realmente excluir o usuário "${deleteUser?.username}"? Esta ação não pode ser desfeita.`
        }
        confirmText="Excluir"
      />
    </div>
  );
}
