import { useState, type ReactNode } from 'react';
import { useAuth } from '@/context/AuthContext';
import {
  LayoutDashboard, Package, Users, ArrowDownToLine, ArrowUpFromLine,
  ClipboardList, FileBarChart, UserCog, LogOut, Menu, X,
} from 'lucide-react';

export type PageKey =
  | 'dashboard'
  | 'produtos'
  | 'colaboradores'
  | 'entrada'
  | 'saida'
  | 'estoque'
  | 'relatorios'
  | 'usuarios';

interface LayoutProps {
  currentPage: PageKey;
  onNavigate: (page: PageKey) => void;
  children: ReactNode;
}

const menuItems: { key: PageKey; label: string; icon: typeof LayoutDashboard; adminOnly?: boolean }[] = [
  { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { key: 'produtos', label: 'Produtos', icon: Package },
  { key: 'colaboradores', label: 'Colaboradores', icon: Users },
  { key: 'entrada', label: 'Entrada de Produtos', icon: ArrowDownToLine },
  { key: 'saida', label: 'Saída de Produtos', icon: ArrowUpFromLine },
  { key: 'estoque', label: 'Controle de Estoque', icon: ClipboardList },
  { key: 'relatorios', label: 'Relatórios', icon: FileBarChart },
  { key: 'usuarios', label: 'Usuários', icon: UserCog, adminOnly: true },
];

export function Layout({ currentPage, onNavigate, children }: LayoutProps) {
  const { user, logout, isAdmin } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);

  const visibleItems = menuItems.filter((item) => !item.adminOnly || isAdmin);

  const handleNavigate = (page: PageKey) => {
    onNavigate(page);
    setMobileOpen(false);
  };

  return (
    <div className="min-h-screen bg-gray-50 flex">
      {/* Sidebar */}
      <aside
        className={`fixed lg:static inset-y-0 left-0 z-40 w-64 bg-slate-800 text-white flex flex-col transition-transform duration-300 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="flex items-center gap-3 px-5 py-5 border-b border-slate-700">
          <div className="w-10 h-10 bg-blue-600 rounded-xl flex items-center justify-center overflow-hidden">
            <img src={`${import.meta.env.BASE_URL}02.png`} alt="Estoque de Consumo" className="w-full h-full object-contain p-1" />
          </div>
          <div>
            <h1 className="text-sm font-bold leading-tight">Estoque de Consumo</h1>
            <p className="text-xs text-slate-400">Sistema de Controle</p>
          </div>
        </div>

        <nav className="flex-1 py-4 overflow-y-auto">
          {visibleItems.map((item) => {
            const Icon = item.icon;
            const active = currentPage === item.key;
            return (
              <button
                key={item.key}
                onClick={() => handleNavigate(item.key)}
                className={`w-full flex items-center gap-3 px-5 py-3 text-sm font-medium transition relative ${
                  active
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-300 hover:bg-slate-700 hover:text-white'
                }`}
              >
                {active && <span className="absolute left-0 inset-y-0 w-1 bg-blue-400" />}
                <Icon className="w-4 h-4 flex-shrink-0" />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-700 p-4">
          <div className="flex items-center gap-3 mb-3 px-2">
            <div className="w-9 h-9 rounded-full bg-slate-600 flex items-center justify-center text-sm font-bold uppercase">
              {user?.username.charAt(0)}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium truncate">{user?.nome ?? user?.username}</p>
              <p className="text-xs text-slate-400">{user?.perfil}</p>
            </div>
          </div>
          <button
            onClick={logout}
            className="w-full flex items-center gap-2 px-3 py-2 text-sm text-slate-300 hover:bg-red-600 hover:text-white rounded-lg transition"
          >
            <LogOut className="w-4 h-4" />
            Sair
          </button>
        </div>
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 bg-black/50 z-30 lg:hidden" onClick={() => setMobileOpen(false)} />
      )}

      {/* Main content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="lg:hidden flex items-center justify-between bg-white border-b border-gray-200 px-4 py-3">
          <button onClick={() => setMobileOpen(!mobileOpen)} className="text-gray-600">
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
          <span className="text-sm font-semibold text-gray-700">Estoque de Consumo</span>
          <div className="w-5" />
        </header>

        <main className="flex-1 p-4 lg:p-6 overflow-y-auto">{children}</main>
      </div>
    </div>
  );
}

interface PageHeaderProps {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}

export function PageHeader({ title, subtitle, actions }: PageHeaderProps) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">
      <div>
        <h1 className="text-xl font-bold text-gray-800">{title}</h1>
        {subtitle && <p className="text-sm text-gray-500 mt-0.5">{subtitle}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}
