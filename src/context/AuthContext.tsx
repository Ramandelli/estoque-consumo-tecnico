import { createContext, useContext, useState, useEffect, type ReactNode } from 'react';
import bcrypt from 'bcryptjs';
import { db, prefetchAll } from '@/lib/db';
import type { Usuario, Perfil } from '@/types';

interface AuthContextType {
  user: Usuario | null;
  loading: boolean;
  login: (username: string, password: string) => Promise<{ success: boolean; needsPasswordChange?: boolean; error?: string }>;
  logout: () => void;
  changePassword: (currentPassword: string, newPassword: string) => Promise<{ success: boolean; error?: string }>;
  isAdmin: boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const STORAGE_KEY = 'estoque_user_session';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<Usuario | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) {
      try {
        const parsed = JSON.parse(stored) as Usuario;
        setUser(parsed);
      } catch {
        localStorage.removeItem(STORAGE_KEY);
      }
    }
    setLoading(false);
  }, []);

  const login = async (username: string, password: string) => {
    try {
      const { data, error } = await db
        .from('usuarios')
        .select('*')
        .eq('username', username)
        .maybeSingle();

      if (error) throw error;
      if (!data) return { success: false, error: 'Usuário não encontrado.' };
      if (!data.ativo) return { success: false, error: 'Usuário inativo. Contate o administrador.' };

      const valid = bcrypt.compareSync(password, data.senha_hash);
      if (!valid) return { success: false, error: 'Senha incorreta.' };

      const userData = data as Usuario;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(userData));
      setUser(userData);

      // Warm up the offline cache in the background so the app keeps
      // working fully if connectivity drops later in the session.
      prefetchAll();

      return { success: true, needsPasswordChange: userData.primeiro_acesso };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : 'Erro ao fazer login.' };
    }
  };

  const logout = () => {
    localStorage.removeItem(STORAGE_KEY);
    setUser(null);
  };

  const changePassword = async (currentPassword: string, newPassword: string) => {
    if (!user) return { success: false, error: 'Nenhum usuário logado.' };

    try {
      const valid = bcrypt.compareSync(currentPassword, user.senha_hash);
      if (!valid) return { success: false, error: 'Senha atual incorreta.' };

      const newHash = bcrypt.hashSync(newPassword, 10);
      const { error } = await db
        .from('usuarios')
        .update({ senha_hash: newHash, primeiro_acesso: false, updated_at: new Date().toISOString() })
        .eq('id', user.id);

      if (error) throw error;

      const updated = { ...user, senha_hash: newHash, primeiro_acesso: false };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
      setUser(updated);

      return { success: true };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : 'Erro ao trocar senha.' };
    }
  };

  const isAdmin = user?.perfil === 'ADMIN';

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, changePassword, isAdmin }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth deve ser usado dentro de AuthProvider');
  return ctx;
}

export type { Perfil };
