import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { AuthClient, AuthUser } from './client';

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ client, children }: { client: AuthClient; children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    void client.getSession().then(
      (session) => {
        if (!cancelled) {
          setUser(session?.user ?? null);
          setLoading(false);
        }
      },
      () => {
        if (!cancelled) {
          setUser(null);
          setLoading(false);
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [client]);

  const signIn = useCallback(
    async (email: string, password: string) => {
      const session = await client.signIn(email, password);
      setUser(session.user);
    },
    [client],
  );

  const signOut = useCallback(async () => {
    await client.signOut();
    setUser(null);
  }, [client]);

  const value = useMemo(
    () => ({ user, loading, signIn, signOut }),
    [user, loading, signIn, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (value === null) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return value;
}
