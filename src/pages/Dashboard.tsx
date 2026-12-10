import { useEffect, useState } from 'react';
import { db } from '@/lib/db';
import { PageHeader } from '@/components/Layout';
import { Spinner } from '@/components/Spinner';
import { SyncStatusCard } from '@/components/SyncStatusCard';
import { formatDateTime } from '@/lib/date';
import {
  Package,
  Boxes,
  AlertTriangle,
  AlertCircle,
  TrendingUp,
  TrendingDown,
  Activity,
  Calendar,
  BarChart3,
} from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from 'recharts';

interface DashboardStats {
  totalProdutos: number;
  itensEmEstoque: number;
  produtosNoMinimo: number;
  produtosAbaixoMinimo: number;
  entradasMes: number;
  saidasMes: number;
}

// Dados para o gráfico de 6 meses (agregado por mês)
interface DadosMensais {
  mes: string;
  entradas: number;
  saidas: number;
}

// Dados para o gráfico de 30 dias (agregado por dia)
interface DadosDiarios {
  dia: string; // formato "DD/MM"
  entradas: number;
  saidas: number;
}

type AbaType = '6meses' | '30dias';

export function Dashboard() {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [movimentacoes, setMovimentacoes] = useState<
    { id: string; tipo: string; produto: { descricao: string } | null; quantidade: number; created_at: string }[]
  >([]);
  const [criticos, setCriticos] = useState<
    { id: string; descricao: string; estoque_atual: number; estoque_minimo: number }[]
  >([]);
  const [dadosMensais, setDadosMensais] = useState<DadosMensais[]>([]);
  const [dadosDiarios, setDadosDiarios] = useState<DadosDiarios[]>([]);
  const [abaAtiva, setAbaAtiva] = useState<AbaType>('6meses');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function load() {
      setLoading(true);
      const now = new Date();
      const startMonth = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
      const sixMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 5, 1).toISOString();
      const thirtyDaysAgo = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29).toISOString();

      // 1. Buscas principais (produtos, últimas movimentações, críticos)
      const [prodRes, movRes, critRes] = await Promise.all([
        db.from('produtos').select('id, estoque_atual, estoque_minimo'),
        db
          .from('movimentacoes')
          .select('id, tipo, quantidade, created_at, produto:produtos(descricao)')
          .order('created_at', { ascending: false })
          .limit(8),
        db
          .from('produtos')
          .select('id, descricao, estoque_atual, estoque_minimo')
          .order('estoque_atual', { ascending: true })
          .limit(1000),
      ]);

      const produtos = prodRes.data ?? [];
      const movs = movRes.data ?? [];
      const crit = critRes.data ?? [];

      // Estatísticas iniciais (entradas/saídas do mês serão atualizadas depois)
      setStats({
        totalProdutos: produtos.length,
        itensEmEstoque: produtos.reduce((s, p) => s + (p.estoque_atual ?? 0), 0),
        produtosNoMinimo: produtos.filter((p) => p.estoque_atual === p.estoque_minimo && p.estoque_minimo > 0).length,
        produtosAbaixoMinimo: produtos.filter((p) => p.estoque_atual < p.estoque_minimo).length,
        entradasMes: 0,
        saidasMes: 0,
      });

      setMovimentacoes(movs as unknown as typeof movimentacoes);
      setCriticos(crit.filter((p) => p.estoque_atual <= p.estoque_minimo && p.estoque_minimo > 0).slice(0, 5));

      // 2. Buscar movimentações dos últimos 6 meses (para gráfico mensal)
      const { data: movimentos6 } = await db
        .from('movimentacoes')
        .select('tipo, quantidade, created_at')
        .gte('created_at', sixMonthsAgo);

      const movimentos6Meses = movimentos6 ?? [];

      // Monta mapa mensal
      const mesesMap = new Map<string, { entradas: number; saidas: number }>();
      for (let i = 5; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const key = d.toLocaleDateString('pt-BR', { month: 'short', year: 'numeric' });
        mesesMap.set(key, { entradas: 0, saidas: 0 });
      }
      movimentos6Meses.forEach((m) => {
        const d = new Date(m.created_at);
        const key = d.toLocaleDateString('pt-BR', { month: 'short', year: 'numeric' });
        const existing = mesesMap.get(key);
        if (existing) {
          if (m.tipo === 'ENTRADA') existing.entradas += m.quantidade;
          else if (m.tipo === 'SAIDA') existing.saidas += m.quantidade;
        }
      });
      const dadosMensaisArray = Array.from(mesesMap.entries()).map(([mes, valores]) => ({
        mes,
        entradas: valores.entradas,
        saidas: valores.saidas,
      }));
      setDadosMensais(dadosMensaisArray);

      // 3. Buscar movimentações dos últimos 30 dias (para gráfico diário)
      const { data: movimentos30 } = await db
        .from('movimentacoes')
        .select('tipo, quantidade, created_at')
        .gte('created_at', thirtyDaysAgo);

      const movimentos30Dias = movimentos30 ?? [];

      // Monta mapa diário (últimos 30 dias, incluindo dias sem movimentação)
      const diasMap = new Map<string, { entradas: number; saidas: number }>();
      for (let i = 29; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
        const key = d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
        diasMap.set(key, { entradas: 0, saidas: 0 });
      }
      movimentos30Dias.forEach((m) => {
        const d = new Date(m.created_at);
        const key = d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
        const existing = diasMap.get(key);
        if (existing) {
          if (m.tipo === 'ENTRADA') existing.entradas += m.quantidade;
          else if (m.tipo === 'SAIDA') existing.saidas += m.quantidade;
        }
      });
      const dadosDiariosArray = Array.from(diasMap.entries()).map(([dia, valores]) => ({
        dia,
        entradas: valores.entradas,
        saidas: valores.saidas,
      }));
      setDadosDiarios(dadosDiariosArray);

      // 4. Atualiza estatísticas do mês atual
      const mesAtualKey = now.toLocaleDateString('pt-BR', { month: 'short', year: 'numeric' });
      const mesAtual = mesesMap.get(mesAtualKey);
      if (mesAtual) {
        setStats((prev) =>
          prev
            ? {
                ...prev,
                entradasMes: mesAtual.entradas,
                saidasMes: mesAtual.saidas,
              }
            : prev
        );
      }

      setLoading(false);
    }
    load();
  }, []);

  if (loading || !stats) {
    return (
      <div className="flex items-center justify-center h-64">
        <Spinner size="lg" />
      </div>
    );
  }

  // Cards de estatísticas
  const cards = [
    { label: 'Total de Produtos', value: stats.totalProdutos, icon: Package, color: 'blue' },
    { label: 'Itens em Estoque', value: stats.itensEmEstoque, icon: Boxes, color: 'emerald' },
    { label: 'Produtos no Mínimo', value: stats.produtosNoMinimo, icon: AlertTriangle, color: 'orange' },
    { label: 'Abaixo do Mínimo', value: stats.produtosAbaixoMinimo, icon: AlertCircle, color: 'red' },
    { label: 'Entradas do Mês', value: stats.entradasMes, icon: TrendingUp, color: 'teal' },
    { label: 'Saídas do Mês', value: stats.saidasMes, icon: TrendingDown, color: 'rose' },
  ];

  const colorMap: Record<string, string> = {
    blue: 'bg-blue-50 text-blue-600 border-blue-100',
    emerald: 'bg-emerald-50 text-emerald-600 border-emerald-100',
    orange: 'bg-orange-50 text-orange-600 border-orange-100',
    red: 'bg-red-50 text-red-600 border-red-100',
    teal: 'bg-teal-50 text-teal-600 border-teal-100',
    rose: 'bg-rose-50 text-rose-600 border-rose-100',
  };

  return (
    <div>
      <PageHeader title="Dashboard" subtitle="Visão geral do estoque de consumo" />

      <SyncStatusCard />

      {/* Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3 mb-6">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <div key={card.label} className={`rounded-xl border p-4 ${colorMap[card.color]}`}>
              <Icon className="w-5 h-5 mb-2" />
              <p className="text-2xl font-bold">{card.value}</p>
              <p className="text-xs text-gray-600 mt-0.5 leading-tight">{card.label}</p>
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Recent movements */}
        <div className="bg-white rounded-xl border border-gray-200 p-5">
          <div className="flex items-center gap-2 mb-4">
            <Activity className="w-4 h-4 text-gray-500" />
            <h3 className="text-sm font-semibold text-gray-700">Últimas Movimentações</h3>
          </div>
          {movimentacoes.length === 0 ? (
            <p className="text-sm text-gray-400 text-center py-8">Nenhuma movimentação registrada.</p>
          ) : (
            <div className="space-y-2">
              {movimentacoes.map((m) => (
                <div key={m.id} className="flex items-center justify-between py-2 border-b border-gray-50 last:border-0">
                  <div className="flex items-center gap-3">
                    <span
                      className={`inline-flex items-center justify-center w-7 h-7 rounded-full text-xs font-bold ${
                        m.tipo === 'ENTRADA' ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'
                      }`}
                    >
                      {m.tipo === 'ENTRADA' ? '+' : '−'}
                    </span>
                    <div>
                      <p className="text-sm font-medium text-gray-800">{m.produto?.descricao ?? '—'}</p>
                      <p className="text-xs text-gray-400">{formatDateTime(m.created_at)}</p>
                    </div>
                  </div>
                  <span className="text-sm font-semibold text-gray-700">{m.quantidade}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Critical products */}
        <div className="bg-white rounded-xl border border-gray-200 p-5">
          <div className="flex items-center gap-2 mb-4">
            <AlertCircle className="w-4 h-4 text-red-500" />
            <h3 className="text-sm font-semibold text-gray-700">Produtos Críticos</h3>
          </div>
          {criticos.length === 0 ? (
            <p className="text-sm text-gray-400 text-center py-8">Nenhum produto em estado crítico.</p>
          ) : (
            <div className="space-y-2">
              {criticos.map((p) => (
                <div key={p.id} className="flex items-center justify-between py-2 border-b border-gray-50 last:border-0">
                  <div>
                    <p className="text-sm font-medium text-gray-800">{p.descricao}</p>
                    <p className="text-xs text-gray-400">Mínimo: {p.estoque_minimo}</p>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-full text-xs font-bold ${
                      p.estoque_atual < p.estoque_minimo ? 'bg-red-100 text-red-700' : 'bg-orange-100 text-orange-700'
                    }`}
                  >
                    {p.estoque_atual}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* GRÁFICOS COM ABAS */}
      <div className="bg-white rounded-xl border border-gray-200 p-5 mt-6">
        {/* Cabeçalho com abas */}
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-gray-500" />
            <h3 className="text-sm font-semibold text-gray-700">Movimentações</h3>
          </div>
          <div className="flex rounded-lg overflow-hidden border border-gray-200 text-sm">
            <button
              onClick={() => setAbaAtiva('6meses')}
              className={`px-4 py-1.5 flex items-center gap-1.5 transition ${
                abaAtiva === '6meses'
                  ? 'bg-blue-600 text-white'
                  : 'bg-white text-gray-600 hover:bg-gray-50'
              }`}
            >
              <Calendar className="w-3.5 h-3.5" />
              6 meses
            </button>
            <button
              onClick={() => setAbaAtiva('30dias')}
              className={`px-4 py-1.5 flex items-center gap-1.5 transition ${
                abaAtiva === '30dias'
                  ? 'bg-blue-600 text-white'
                  : 'bg-white text-gray-600 hover:bg-gray-50'
              }`}
            >
              <Calendar className="w-3.5 h-3.5" />
              30 dias
            </button>
          </div>
        </div>

        {/* Conteúdo da aba ativa */}
        <div className="mt-2">
          {abaAtiva === '6meses' && (
            <>
              <div style={{ width: '100%', height: 280 }}>
                <ResponsiveContainer>
                  <BarChart data={dadosMensais} margin={{ top: 20, right: 30, left: 0, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                    <XAxis dataKey="mes" tick={{ fontSize: 12, fill: '#6b7280' }} />
                    <YAxis tick={{ fontSize: 12, fill: '#6b7280' }} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#fff',
                        borderRadius: '8px',
                        border: '1px solid #e5e7eb',
                      }}
                      labelStyle={{ fontWeight: 'bold', color: '#1f2937' }}
                    />
                    <Legend verticalAlign="top" height={36} iconType="circle" />
                    <Bar dataKey="entradas" fill="#10b981" name="Entradas" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="saidas" fill="#ef4444" name="Saídas" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <p className="text-xs text-gray-400 mt-3 text-center">
                * Barras verdes = entradas (compras/reposições) | Barras vermelhas = saídas (consumo)
              </p>
            </>
          )}

          {abaAtiva === '30dias' && (
            <>
              <div style={{ width: '100%', height: 280 }}>
                <ResponsiveContainer>
                  <BarChart data={dadosDiarios} margin={{ top: 20, right: 10, left: 0, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                    <XAxis
                      dataKey="dia"
                      tick={{ fontSize: 10, fill: '#6b7280' }}
                      interval={2} // mostra a cada 3 dias para não poluir
                    />
                    <YAxis tick={{ fontSize: 10, fill: '#6b7280' }} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#fff',
                        borderRadius: '8px',
                        border: '1px solid #e5e7eb',
                      }}
                      labelStyle={{ fontWeight: 'bold', color: '#1f2937' }}
                      formatter={(value: number, name: string) => {
                        if (name === 'entradas') return [`${value}`, 'Entradas'];
                        if (name === 'saidas') return [`${value}`, 'Saídas'];
                        return [value, name];
                      }}
                    />
                    <Legend verticalAlign="top" height={36} iconType="circle" />
                    <Bar
                      dataKey="entradas"
                      fill="#10b981"
                      name="Entradas"
                      radius={[3, 3, 0, 0]}
                      barSize={14} // barras mais finas
                    />
                    <Bar
                      dataKey="saidas"
                      fill="#ef4444"
                      name="Saídas"
                      radius={[3, 3, 0, 0]}
                      barSize={14}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <p className="text-xs text-gray-400 mt-3 text-center">
                * Últimos 30 dias (barras finas para melhor visualização diária)
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}