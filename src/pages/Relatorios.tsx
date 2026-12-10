import { useEffect, useState, useCallback } from 'react';
import { db } from '@/lib/db';
import { PageHeader } from '@/components/Layout';
import { Modal } from '@/components/Modal';
import { useToast } from '@/components/Toast';
import { useAuth } from '@/context/AuthContext';
import { Spinner } from '@/components/Spinner';
import { generateReportPDF } from '@/lib/pdf';
import { formatDateTime, formatDate, todayISO, startOfWeekISO, startOfMonthISO, dateToISOStart, dateToISOEnd } from '@/lib/date';
import type { Movimentacao, Produto, Colaborador } from '@/types';
import { FileBarChart, FileDown, Calendar, Undo2, AlertTriangle, CheckCircle2 } from 'lucide-react';

type ReportType = 'historico' | 'consumo_produto' | 'consumo_colaborador' | 'entradas' | 'saidas';
type QuickFilter = 'hoje' | 'semana' | 'mes' | 'personalizado';

interface ReportRow {
  id: string;
  [key: string]: string | number | boolean;
}

interface DisplayColumn {
  label: string;
  key: string;
}

const tipoLabel: Record<string, string> = {
  ENTRADA: 'Entrada',
  SAIDA: 'Saída',
  ESTORNO_ENTRADA: 'Estorno de Entrada',
  ESTORNO_SAIDA: 'Estorno de Saída',
};

const tipoBadgeClass: Record<string, string> = {
  ENTRADA: 'bg-emerald-100 text-emerald-700',
  SAIDA: 'bg-rose-100 text-rose-700',
  ESTORNO_ENTRADA: 'bg-amber-100 text-amber-700',
  ESTORNO_SAIDA: 'bg-amber-100 text-amber-700',
};

export function Relatorios() {
  const toast = useToast();
  const { user } = useAuth();
  const [reportType, setReportType] = useState<ReportType>('historico');
  const [quickFilter, setQuickFilter] = useState<QuickFilter>('mes');
  const [dataInicio, setDataInicio] = useState('');
  const [dataFim, setDataFim] = useState('');
  const [movimentacoes, setMovimentacoes] = useState<Movimentacao[]>([]);
  const [produtos, setProdutos] = useState<Produto[]>([]);
  const [colaboradores, setColaboradores] = useState<Colaborador[]>([]);
  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);

  const [estornoTarget, setEstornoTarget] = useState<Movimentacao | null>(null);
  const [estornoMotivo, setEstornoMotivo] = useState('');
  const [estornando, setEstornando] = useState(false);
  const [detailTarget, setDetailTarget] = useState<Movimentacao | null>(null);
  const [colaboradorTarget, setColaboradorTarget] = useState<{ id: string; nome: string } | null>(null);

  useEffect(() => {
    async function loadRefs() {
      const [pRes, cRes] = await Promise.all([
        db.from('produtos').select('id, descricao, unidade').order('descricao'),
        db.from('colaboradores').select('id, nome, setor').order('nome'),
      ]);
      setProdutos((pRes.data as Produto[]) ?? []);
      setColaboradores((cRes.data as Colaborador[]) ?? []);
    }
    loadRefs();
  }, []);

  function getPeriodo(): { inicio: string; fim: string; label: string } {
    const now = new Date();
    switch (quickFilter) {
      case 'hoje':
        return { inicio: todayISO(), fim: now.toISOString(), label: 'Hoje' };
      case 'semana':
        return { inicio: startOfWeekISO(), fim: now.toISOString(), label: 'Esta Semana' };
      case 'mes':
        return { inicio: startOfMonthISO(), fim: now.toISOString(), label: 'Este Mês' };
      case 'personalizado': {
        if (!dataInicio || !dataFim) return { inicio: '', fim: '', label: 'Personalizado (sem datas)' };
        return {
          inicio: dateToISOStart(dataInicio),
          fim: dateToISOEnd(dataFim),
          label: `${formatDate(dateToISOStart(dataInicio))} a ${formatDate(dateToISOEnd(dataFim))}`,
        };
      }
    }
  }

  const gerar = useCallback(async () => {
    const { inicio, fim } = getPeriodo();
    if (quickFilter === 'personalizado' && (!inicio || !fim)) {
      toast.warning('Selecione as datas inicial e final.');
      return;
    }

    setLoading(true);
    let query = db.from('movimentacoes').select(`
      id, produto_id, colaborador_id, tipo, quantidade, created_at, observacao, usuario_id, usuario_nome, estornada, estornada_de,
      estornada_at, estornada_usuario_id, estornada_usuario_nome, estornada_motivo,
      produto:produtos(descricao, unidade),
      colaborador:colaboradores(nome, setor)
    `);

    if (inicio) query = query.gte('created_at', inicio);
    if (fim) query = query.lte('created_at', fim);

    const { data, error } = await query.order('created_at', { ascending: false });
    setLoading(false);

    if (error) {
      toast.error('Erro ao gerar relatório.');
      return;
    }
    setMovimentacoes((data as unknown as Movimentacao[]) ?? []);
    if ((data ?? []).length === 0) {
      toast.info('Nenhum registro encontrado no período.');
    } else {
      toast.success(`${(data ?? []).length} registro(s) encontrado(s).`);
    }
  }, [quickFilter, dataInicio, dataFim, toast]);

  async function estornar() {
    if (!estornoTarget) return;
    setEstornando(true);
    const { data, error } = await db.rpc('estornar_movimentacao', {
      p_movimentacao_id: estornoTarget.id,
      p_usuario_id: user?.id,
      p_usuario_nome: user?.nome ?? user?.username,
      p_motivo: estornoMotivo.trim(),
    });

    setEstornando(false);

    if (error) {
      toast.error('Erro ao estornar movimentação.');
      return;
    }
    if (data && !data.success) {
      toast.error(data.message || 'Não foi possível estornar.');
      return;
    }

    toast.success('Estorno realizado com sucesso!');
    setEstornoTarget(null);
    setEstornoMotivo('');
    setDetailTarget(null);
    await gerar();
  }

  function exportPDF() {
    if (movimentacoes.length === 0) {
      toast.warning('Gere o relatório antes de exportar.');
      return;
    }
    setGenerating(true);
    const { label } = getPeriodo();
    const usuario = user?.nome ?? user?.username ?? '—';
    const fileName = `relatorio_estoque_${formatDate(new Date().toISOString()).replace(/\//g, '-')}.pdf`;

    try {
      if (reportType === 'historico') {
        generateReportPDF({
          title: 'Histórico Geral de Movimentações',
          periodoLabel: label,
          usuario,
          columns: ['Data/Hora', 'Tipo', 'Produto', 'Quantidade', 'Colaborador', 'Usuário', 'Observação', 'Status'],
          rows: movimentacoes.map((m) => [
            formatDateTime(m.created_at),
            tipoLabel[m.tipo] ?? m.tipo,
            m.produto?.descricao ?? '—',
            m.quantidade,
            m.colaborador?.nome ?? '—',
            m.usuario_nome ?? '—',
            m.observacao ?? '—',
            m.estornada ? 'Estornada' : 'Ativa',
          ]),
          fileName,
        });
      } else if (reportType === 'consumo_produto') {
        const map = new Map<string, { descricao: string; total: number }>();
        movimentacoes.filter((m) => m.tipo === 'SAIDA' && !m.estornada).forEach((m) => {
          const desc = m.produto?.descricao ?? '—';
          const existing = map.get(desc) ?? { descricao: desc, total: 0 };
          existing.total += m.quantidade;
          map.set(desc, existing);
        });
        const rows = Array.from(map.values()).sort((a, b) => b.total - a.total);
        generateReportPDF({
          title: 'Consumo por Produto',
          periodoLabel: label,
          usuario,
          columns: ['Produto', 'Total Consumido'],
          rows: rows.map((r) => [r.descricao, r.total]),
          fileName,
        });
      } else if (reportType === 'consumo_colaborador') {
        const totals = new Map<string, { nome: string; total: number }>();
        movimentacoes.filter((m) => m.tipo === 'SAIDA' && !m.estornada).forEach((m) => {
          const id = m.colaborador_id ?? m.colaborador?.nome ?? '—';
          const current = totals.get(id) ?? { nome: m.colaborador?.nome ?? '—', total: 0 };
          current.total += m.quantidade;
          totals.set(id, current);
        });
        const rows = Array.from(totals.values()).sort((a, b) => a.nome.localeCompare(b.nome));
        generateReportPDF({
          title: 'Consumo por Colaborador',
          periodoLabel: label,
          usuario,
          columns: ['Colaborador', 'Quantidade de Saídas'],
          rows: rows.map((r) => [r.nome, r.total]),
          fileName,
        });
      } else if (reportType === 'entradas') {
        generateReportPDF({
          title: 'Entradas por Período',
          periodoLabel: label,
          usuario,
          columns: ['Data/Hora', 'Produto', 'Quantidade', 'Usuário', 'Observação', 'Status'],
          rows: movimentacoes.filter((m) => m.tipo === 'ENTRADA').map((m) => [
            formatDateTime(m.created_at),
            m.produto?.descricao ?? '—',
            m.quantidade,
            m.usuario_nome ?? '—',
            m.observacao ?? '—',
            m.estornada ? 'Estornada' : 'Ativa',
          ]),
          fileName,
        });
      } else if (reportType === 'saidas') {
        generateReportPDF({
          title: 'Saídas por Período',
          periodoLabel: label,
          usuario,
          columns: ['Data/Hora', 'Produto', 'Quantidade', 'Colaborador', 'Usuário', 'Observação', 'Status'],
          rows: movimentacoes.filter((m) => m.tipo === 'SAIDA').map((m) => [
            formatDateTime(m.created_at),
            m.produto?.descricao ?? '—',
            m.quantidade,
            m.colaborador?.nome ?? '—',
            m.usuario_nome ?? '—',
            m.observacao ?? '—',
            m.estornada ? 'Estornada' : 'Ativa',
          ]),
          fileName,
        });
      }
      toast.success('PDF gerado com sucesso!');
    } catch {
      toast.error('Erro ao gerar PDF.');
    }
    setGenerating(false);
  }

  const reportTypes: { value: ReportType; label: string }[] = [
    { value: 'historico', label: 'Histórico Geral' },
    { value: 'consumo_produto', label: 'Consumo por Produto' },
    { value: 'consumo_colaborador', label: 'Consumo por Colaborador' },
    { value: 'entradas', label: 'Entradas por Período' },
    { value: 'saidas', label: 'Saídas por Período' },
  ];

  const quickFilters: { value: QuickFilter; label: string }[] = [
    { value: 'hoje', label: 'Hoje' },
    { value: 'semana', label: 'Semana' },
    { value: 'mes', label: 'Mês' },
    { value: 'personalizado', label: 'Personalizado' },
  ];

  const movMap = new Map<string, Movimentacao>();
  movimentacoes.forEach((m) => movMap.set(m.id, m));

  function displayRows(): { columns: DisplayColumn[]; rows: ReportRow[]; hasEstorno: boolean } {
    if (reportType === 'historico') {
      return {
        columns: [
          { label: 'Data/Hora', key: 'data' },
          { label: 'Tipo', key: 'tipo' },
          { label: 'Produto', key: 'produto' },
          { label: 'Qtd', key: 'quantidade' },
          { label: 'Colaborador', key: 'colaborador' },
          { label: 'Usuário', key: 'usuario' },
          { label: 'Observação', key: 'observacao' },
          { label: 'Status', key: 'estornada' },
        ],
        rows: movimentacoes.map((m) => ({
          id: m.id,
          data: formatDateTime(m.created_at),
          tipo: m.tipo,
          produto: m.produto?.descricao ?? '—',
          quantidade: m.quantidade,
          colaborador: m.colaborador?.nome ?? '—',
          usuario: m.usuario_nome ?? '—',
          observacao: m.observacao ?? '—',
          estornada: m.estornada,
        })),
        hasEstorno: false,
      };
    }
    if (reportType === 'consumo_produto') {
      const map = new Map<string, number>();
      movimentacoes.filter((m) => m.tipo === 'SAIDA' && !m.estornada).forEach((m) => {
        const desc = m.produto?.descricao ?? '—';
        map.set(desc, (map.get(desc) ?? 0) + m.quantidade);
      });
      const entries = Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
      return {
        columns: [{ label: 'Produto', key: 'produto' }, { label: 'Total Consumido', key: 'total' }],
        rows: entries.map(([desc, total], i) => ({ id: String(i), produto: desc, total })),
        hasEstorno: false,
      };
    }
    if (reportType === 'consumo_colaborador') {
      const grouped = new Map<string, { nome: string; total: number; id: string }>();
      movimentacoes.filter((m) => m.tipo === 'SAIDA' && !m.estornada).forEach((m) => {
        const nome = m.colaborador?.nome ?? '—';
        const id = m.colaborador_id ?? nome;
        const existing = grouped.get(id) ?? { id, nome, total: 0 };
        existing.total += m.quantidade;
        grouped.set(id, existing);
      });
      return {
        columns: [{ label: 'Colaborador', key: 'colaborador' }, { label: 'Quantidade de Saídas', key: 'quantidade' }],
        rows: Array.from(grouped.values()).sort((a, b) => a.nome.localeCompare(b.nome)).map((r) => ({
          id: `colaborador:${r.id}`,
          colaborador: r.nome,
          quantidade: r.total,
        })),
        hasEstorno: false,
      };
    }
    if (reportType === 'entradas') {
      return {
        columns: [
          { label: 'Data/Hora', key: 'data' },
          { label: 'Produto', key: 'produto' },
          { label: 'Qtd', key: 'quantidade' },
          { label: 'Usuário', key: 'usuario' },
          { label: 'Observação', key: 'observacao' },
          { label: 'Status', key: 'estornada' },
        ],
        rows: movimentacoes.filter((m) => m.tipo === 'ENTRADA').map((m) => ({
          id: m.id,
          data: formatDateTime(m.created_at),
          produto: m.produto?.descricao ?? '—',
          quantidade: m.quantidade,
          usuario: m.usuario_nome ?? '—',
          observacao: m.observacao ?? '—',
          estornada: m.estornada,
        })),
        hasEstorno: true,
      };
    }
    return {
      columns: [
        { label: 'Data/Hora', key: 'data' },
        { label: 'Produto', key: 'produto' },
        { label: 'Qtd', key: 'quantidade' },
        { label: 'Colaborador', key: 'colaborador' },
        { label: 'Usuário', key: 'usuario' },
        { label: 'Observação', key: 'observacao' },
        { label: 'Status', key: 'estornada' },
      ],
      rows: movimentacoes.filter((m) => m.tipo === 'SAIDA').map((m) => ({
        id: m.id,
        data: formatDateTime(m.created_at),
        produto: m.produto?.descricao ?? '—',
        quantidade: m.quantidade,
        colaborador: m.colaborador?.nome ?? '—',
        usuario: m.usuario_nome ?? '—',
        observacao: m.observacao ?? '—',
        estornada: m.estornada,
      })),
      hasEstorno: true,
    };
  }

  const { columns, rows, hasEstorno } = displayRows();

  const canEstornar = (movement: Movimentacao | null): boolean =>
    !!movement && !movement.estornada && (movement.tipo === 'ENTRADA' || movement.tipo === 'SAIDA');

  const collaboratorMovements = colaboradorTarget
    ? movimentacoes.filter((m) =>
        m.tipo === 'SAIDA' && !m.estornada &&
        (m.colaborador_id ?? m.colaborador?.nome ?? '—') === colaboradorTarget.id
      )
    : [];
  const collaboratorProducts = new Set(collaboratorMovements.map((m) => m.produto_id));

  return (
    <div>
      <PageHeader title="Relatórios" subtitle="Gere relatórios com filtros, exporte em PDF e estorne movimentações" />

      {/* Filters */}
      <div className="bg-white rounded-xl border border-gray-200 p-5 mb-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1.5">Tipo de Relatório</label>
            <select
              value={reportType}
              onChange={(e) => setReportType(e.target.value as ReportType)}
              className="w-full px-3 py-2.5 border border-gray-300 rounded-lg focus:outline-none focus:border-blue-500 bg-white"
            >
              {reportTypes.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
            </select>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1.5">Período Rápido</label>
            <div className="flex gap-1">
              {quickFilters.map((f) => (
                <button
                  key={f.value}
                  onClick={() => setQuickFilter(f.value)}
                  className={`flex-1 px-3 py-2.5 text-sm font-medium rounded-lg transition ${
                    quickFilter === f.value
                      ? 'bg-blue-600 text-white'
                      : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-end gap-2">
            <button
              onClick={gerar}
              disabled={loading}
              className="flex-1 flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium py-2.5 rounded-lg transition disabled:opacity-60"
            >
              {loading ? <Spinner size="sm" /> : <FileBarChart className="w-4 h-4" />}
              Gerar Relatório
            </button>
          </div>
        </div>

        {quickFilter === 'personalizado' && (
          <div className="grid grid-cols-2 gap-4 pt-4 border-t border-gray-100">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1.5">Data Inicial</label>
              <div className="relative">
                <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                <input
                  type="date"
                  value={dataInicio}
                  onChange={(e) => setDataInicio(e.target.value)}
                  className="w-full pl-9 pr-3 py-2.5 border border-gray-300 rounded-lg focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1.5">Data Final</label>
              <div className="relative">
                <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                <input
                  type="date"
                  value={dataFim}
                  onChange={(e) => setDataFim(e.target.value)}
                  className="w-full pl-9 pr-3 py-2.5 border border-gray-300 rounded-lg focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Results */}
      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <h3 className="text-sm font-semibold text-gray-700">
            Resultado {rows.length > 0 && <span className="text-gray-400 font-normal">({rows.length} registros)</span>}
          </h3>
          <button
            onClick={exportPDF}
            disabled={rows.length === 0 || generating}
            className="flex items-center gap-2 bg-red-600 hover:bg-red-700 text-white text-sm font-medium px-4 py-2 rounded-lg transition disabled:opacity-50"
          >
            {generating ? <Spinner size="sm" /> : <FileDown className="w-4 h-4" />}
            Gerar PDF
          </button>
        </div>

        {rows.length === 0 ? (
          <p className="px-5 py-12 text-center text-sm text-gray-400">
            Selecione os filtros e clique em "Gerar Relatório".
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-gray-200 bg-gray-50">
                  {columns.map((col) => (
                    <th key={col.key} className="text-left px-4 py-3 text-xs font-semibold text-gray-600 uppercase whitespace-nowrap">{col.label}</th>
                  ))}

                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const mov = movMap.get(row.id);
                  const isEstornada = !!row.estornada;
                  const isCollaboratorRow = reportType === 'consumo_colaborador';
                  return (
                    <tr
                      key={row.id}
                      onDoubleClick={() => {
                        if (isCollaboratorRow) {
                          setColaboradorTarget({ id: row.id.replace('colaborador:', ''), nome: String(row.colaborador) });
                        } else if (mov) {
                          setDetailTarget(mov);
                        }
                      }}
                      title="Clique duas vezes para visualizar o detalhamento"
                      className={`border-b border-gray-50 hover:bg-gray-50 transition cursor-pointer ${isEstornada ? 'opacity-50 bg-amber-50/30' : ''}`}
                    >
                      {columns.map((col) => {
                        const value = row[col.key];
                        return (
                          <td key={col.key} className="px-4 py-3 text-sm text-gray-700 whitespace-nowrap">
                            {col.key === 'tipo' ? (
                              <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${tipoBadgeClass[value as string] ?? 'bg-gray-100 text-gray-700'}`}>
                                {tipoLabel[value as string] ?? (value as string)}
                              </span>
                            ) : col.key === 'estornada' ? (
                              isEstornada ? (
                                <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-600">
                                  <AlertTriangle className="w-3.5 h-3.5" />
                                  Estornada
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600">
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  Ativa
                                </span>
                              )
                            ) : (value as string | number) ?? '—'}
                          </td>
                        );
                      })}

                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Modal
        isOpen={!!detailTarget}
        onClose={() => setDetailTarget(null)}
        title="Detalhamento da Movimentação"
        size="lg"
      >
        {detailTarget && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
              <div><span className="text-gray-500">Data/Hora:</span><p className="font-medium text-gray-800">{formatDateTime(detailTarget.created_at)}</p></div>
              <div><span className="text-gray-500">Tipo:</span><p><span className={`inline-flex px-2 py-0.5 rounded-full text-xs font-medium ${tipoBadgeClass[detailTarget.tipo] ?? 'bg-gray-100 text-gray-700'}`}>{tipoLabel[detailTarget.tipo] ?? detailTarget.tipo}</span></p></div>
              <div><span className="text-gray-500">Produto:</span><p className="font-medium text-gray-800">{detailTarget.produto?.descricao ?? '—'}</p></div>
              <div><span className="text-gray-500">Quantidade:</span><p className="font-bold text-gray-800">{detailTarget.quantidade} {detailTarget.produto?.unidade ?? ''}</p></div>
              <div><span className="text-gray-500">Colaborador:</span><p className="text-gray-800">{detailTarget.colaborador?.nome ?? '—'}</p></div>
              <div><span className="text-gray-500">Usuário:</span><p className="text-gray-800">{detailTarget.usuario_nome ?? '—'}</p></div>
            </div>
            <div className="rounded-lg bg-gray-50 p-3 text-sm">
              <span className="text-gray-500">Observação:</span>
              <p className="mt-1 text-gray-800">{detailTarget.observacao || 'Nenhuma observação registrada.'}</p>
            </div>
            {detailTarget.estornada && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 space-y-1">
                <p className="font-semibold">ESTORNADA</p>
                <p>Data do estorno: {detailTarget.estornada_at ? formatDateTime(detailTarget.estornada_at) : '—'}</p>
                <p>Responsável: {detailTarget.estornada_usuario_nome ?? '—'}</p>
                <p>Motivo: {detailTarget.estornada_motivo ?? '—'}</p>
              </div>
            )}
            <div className="flex justify-end gap-3 pt-2">
              <button onClick={() => setDetailTarget(null)} className="px-4 py-2 text-sm font-medium text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-lg transition">Fechar</button>
              {hasEstorno && canEstornar(detailTarget) && (
                <button
                  onClick={() => setEstornoTarget(detailTarget)}
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-amber-700 bg-amber-50 hover:bg-amber-100 rounded-lg transition border border-amber-200"
                >
                  <Undo2 className="w-4 h-4" /> Estornar
                </button>
              )}
            </div>
          </div>
        )}
      </Modal>

      <Modal
        isOpen={!!colaboradorTarget}
        onClose={() => setColaboradorTarget(null)}
        title={`Retiradas de ${colaboradorTarget?.nome ?? ''}`}
        size="xl"
      >
        {colaboradorTarget && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-lg bg-blue-50 p-3"><p className="text-xs text-blue-600">Total de saídas</p><p className="text-xl font-bold text-blue-800">{collaboratorMovements.reduce((total, m) => total + m.quantidade, 0)}</p></div>
              <div className="rounded-lg bg-slate-50 p-3"><p className="text-xs text-slate-600">Produtos diferentes</p><p className="text-xl font-bold text-slate-800">{collaboratorProducts.size}</p></div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="border-b border-gray-200 text-left text-xs uppercase text-gray-500"><th className="px-3 py-2">Data/Hora</th><th className="px-3 py-2">Produto</th><th className="px-3 py-2">Qtd</th><th className="px-3 py-2">Usuário</th><th className="px-3 py-2">Observação</th></tr></thead>
                <tbody>{collaboratorMovements.map((m) => <tr key={m.id} className="border-b border-gray-100"><td className="px-3 py-2">{formatDateTime(m.created_at)}</td><td className="px-3 py-2 font-medium">{m.produto?.descricao ?? '—'}</td><td className="px-3 py-2">{m.quantidade}</td><td className="px-3 py-2">{m.usuario_nome ?? '—'}</td><td className="px-3 py-2">{m.observacao || '—'}</td></tr>)}</tbody>
              </table>
            </div>
          </div>
        )}
      </Modal>

      {/* Estorno confirmation modal */}
      <Modal
        isOpen={!!estornoTarget}
        onClose={() => {
          if (!estornando) {
            setEstornoTarget(null);
            setEstornoMotivo('');
          }
        }}
        title="Confirmar Estorno"
        size="sm"
        variant="warning"
      >
        {estornoTarget && (
          <div className="py-4">
            <div className="flex flex-col items-center text-center mb-5">
              <div className="w-14 h-14 bg-amber-100 rounded-full flex items-center justify-center mb-4">
                <Undo2 className="w-7 h-7 text-amber-600" />
              </div>
              <p className="text-gray-700 font-medium mb-2">
                Deseja estornar esta movimentação?
              </p>
              <div className="bg-gray-50 rounded-lg p-4 w-full text-left text-sm space-y-1.5 mt-2">
                <div className="flex justify-between">
                  <span className="text-gray-500">Tipo:</span>
                  <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${tipoBadgeClass[estornoTarget.tipo] ?? ''}`}>
                    {tipoLabel[estornoTarget.tipo] ?? estornoTarget.tipo}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-500">Produto:</span>
                  <span className="text-gray-800 font-medium">{estornoTarget.produto?.descricao ?? '—'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-500">Quantidade:</span>
                  <span className="text-gray-800 font-bold">{estornoTarget.quantidade}</span>
                </div>
                {estornoTarget.colaborador?.nome && (
                  <div className="flex justify-between">
                    <span className="text-gray-500">Colaborador:</span>
                    <span className="text-gray-800">{estornoTarget.colaborador.nome}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-gray-500">Data:</span>
                  <span className="text-gray-800">{formatDateTime(estornoTarget.created_at)}</span>
                </div>
              </div>
            </div>

            <div className="mb-5">
              <label className="block text-sm font-medium text-gray-700 mb-1.5">Motivo do estorno <span className="text-rose-600">*</span></label>
              <textarea
                value={estornoMotivo}
                onChange={(e) => setEstornoMotivo(e.target.value)}
                rows={3}
                maxLength={500}
                placeholder="Informe por que esta movimentação está sendo estornada"
                className="w-full px-3 py-2.5 border border-gray-300 rounded-lg focus:outline-none focus:border-amber-500 resize-none"
              />
            </div>

            <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 mb-5">
              <p className="text-xs text-amber-700 leading-relaxed">
                {estornoTarget.tipo === 'ENTRADA' ? (
                  <>O estoque do produto será <strong>reduzido</strong> em {estornoTarget.quantidade} unidades. Esta ação não pode ser desfeita.</>
                ) : (
                  <>O estoque do produto será <strong>devolvido</strong> em {estornoTarget.quantidade} unidades. Esta ação não pode ser desfeita.</>
                )}
              </p>
            </div>

            <div className="flex gap-3 justify-end">
              <button
                onClick={() => { setEstornoTarget(null); setEstornoMotivo(''); }}
                disabled={estornando}
                className="px-4 py-2 text-sm font-medium text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-lg transition disabled:opacity-60"
              >
                Cancelar
              </button>
              <button
                onClick={estornar}
                disabled={estornando || !estornoMotivo.trim()}
                className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-amber-600 hover:bg-amber-700 rounded-lg transition disabled:opacity-60"
              >
                {estornando ? <Spinner size="sm" /> : <Undo2 className="w-4 h-4" />}
                Confirmar Estorno
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
