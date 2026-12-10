import { useEffect, useState } from 'react';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { ToastProvider } from '@/components/Toast';
import { FullPageSpinner } from '@/components/Spinner';
import { LoginScreen } from '@/pages/LoginScreen';
import { ChangePasswordScreen } from '@/pages/ChangePasswordScreen';
import { Layout, type PageKey } from '@/components/Layout';
import { Dashboard } from '@/pages/Dashboard';
import { Produtos } from '@/pages/Produtos';
import { Colaboradores } from '@/pages/Colaboradores';
import { EntradaProdutos } from '@/pages/EntradaProdutos';
import { SaidaProdutos } from '@/pages/SaidaProdutos';
import { ControleEstoque } from '@/pages/ControleEstoque';
import { Relatorios } from '@/pages/Relatorios';
import { Usuarios } from '@/pages/Usuarios';
import { connectivity } from '@/lib/connectivity';
import { startSyncEngine } from '@/lib/syncEngine';

function AppContent() {
  const { user, loading } = useAuth();
  const [page, setPage] = useState<PageKey>('dashboard');

  if (loading) return <FullPageSpinner />;

  if (!user) return <LoginScreen />;

  if (user.primeiro_acesso) return <ChangePasswordScreen />;

  const pages: Record<PageKey, React.ReactNode> = {
    dashboard: <Dashboard />,
    produtos: <Produtos />,
    colaboradores: <Colaboradores />,
    entrada: <EntradaProdutos />,
    saida: <SaidaProdutos />,
    estoque: <ControleEstoque />,
    relatorios: <Relatorios />,
    usuarios: <Usuarios />,
  };

  return (
    <Layout currentPage={page} onNavigate={setPage}>
      {pages[page]}
    </Layout>
  );
}

export default function App() {
  useEffect(() => {
    connectivity.start();
    startSyncEngine();
  }, []);

  return (
    <ToastProvider>
      <AuthProvider>
        <AppContent />
      </AuthProvider>
    </ToastProvider>
  );
}
