import { useCallback, useEffect, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { registerSW } from 'virtual:pwa-register';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LoginScreen } from './components/LoginScreen';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PCReceiverView } from './components/PCReceiverView';
import { PhoneSenderPanel } from './components/PhoneSenderPanel';
import { ShareTargetReceiver } from './components/ShareTargetReceiver';
import { ensureUserProfile, isValidShareToken, type UserProfile } from './lib/drops';
import { getAllPendingShares, type PendingSharePayload } from './lib/shareDB';
import { isSupabaseConfigured, supabase } from './lib/supabase';

function extractTokenFromPath(pathname: string): string | null {
  const match = pathname.match(/^\/v\/([^/?#]+)/i);
  if (!match) return null;
  const candidate = decodeURIComponent(match[1]).toLowerCase();
  return isValidShareToken(candidate) ? candidate : match[1];
}

export default function App() {
  const [pathname, setPathname] = useState<string>(() => window.location.pathname);
  const [search, setSearch] = useState<string>(() => window.location.search);

  const [authReady, setAuthReady] = useState(!isSupabaseConfigured);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [pendingShares, setPendingShares] = useState<PendingSharePayload[]>([]);

  useEffect(() => {
    registerSW({ immediate: true });
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setPathname(window.location.pathname);
      setSearch(window.location.search);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const refreshPendingShares = useCallback(async () => {
    try {
      const items = await getAllPendingShares();
      setPendingShares(items);
    } catch (err) {
      console.warn('IndexedDB read warning:', err);
    }
  }, []);

  useEffect(() => {
    void refreshPendingShares();
  }, [refreshPendingShares, search, pathname]);

  useEffect(() => {
    if (!supabase) {
      setAuthReady(true);
      return;
    }

    let mounted = true;

    const syncUser = async (sbUser: User | null) => {
      if (!mounted) return;
      setUser(sbUser);
      if (sbUser) {
        try {
          const prof = await ensureUserProfile(sbUser);
          if (mounted) {
            setProfile(prof);
            setAuthError(null);
          }
        } catch (err) {
          console.error('Error loading user profile:', err);
          if (mounted) {
            setAuthError(
              err instanceof Error ? err.message : 'No se pudo cargar tu perfil.'
            );
          }
        }
      } else if (mounted) {
        setProfile(null);
      }
      if (mounted) {
        setAuthReady(true);
      }
    };

    void supabase.auth.getSession().then(({ data }) => {
      void syncUser(data.session?.user ?? null);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      void syncUser(session?.user ?? null);
    });

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  const navigate = (to: string) => {
    window.history.pushState({}, '', to);
    setPathname(window.location.pathname);
    setSearch(window.location.search);
  };

  const handleGoogleLogin = async () => {
    if (!supabase) {
      setAuthError('Configura VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY primero.');
      return;
    }

    setAuthLoading(true);
    setAuthError(null);
    try {
      const redirectTo = `${window.location.origin}${window.location.pathname}${window.location.search}`;
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo,
          queryParams: {
            prompt: 'select_account',
          },
        },
      });
      if (error) {
        setAuthError(error.message);
        setAuthLoading(false);
      }
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'No se pudo iniciar sesión con Google.'
      );
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    if (supabase) {
      await supabase.auth.signOut();
    }
    setProfile(null);
    setUser(null);
  };

  const pcToken = extractTokenFromPath(pathname);
  const hasShareQuery =
    new URLSearchParams(search).get('shared') === '1' || pathname === '/share-target';

  const renderContent = () => {
    if (pcToken) {
      return (
        <PCReceiverView
          token={pcToken}
          currentUser={user}
          onGoHome={() => navigate('/')}
          onGoogleLogin={handleGoogleLogin}
        />
      );
    }

    if (!authReady) {
      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
          <div className="text-sm font-medium text-slate-500">Cargando A LA PC…</div>
        </div>
      );
    }

    if (!user || !profile) {
      return (
        <LoginScreen
          onGoogleLogin={handleGoogleLogin}
          onOpenToken={(token) => navigate(`/v/${token}`)}
          authLoading={authLoading}
          authError={authError}
          hasPendingShare={pendingShares.length > 0 || hasShareQuery}
        />
      );
    }

    if (pendingShares.length > 0) {
      return (
        <ShareTargetReceiver
          user={user}
          shareToken={profile.share_token}
          pendingShares={pendingShares}
          onComplete={() => {
            setPendingShares([]);
            navigate('/');
          }}
          onOpenPCView={() => {
            setPendingShares([]);
            navigate(`/v/${profile.share_token}`);
          }}
        />
      );
    }

    return (
      <PhoneSenderPanel
        user={user}
        profile={profile}
        onTokenRegenerated={(newToken) =>
          setProfile((prev) => (prev ? { ...prev, share_token: newToken } : prev))
        }
        onOpenPCView={(tok) => navigate(`/v/${tok}`)}
        onSignOut={handleSignOut}
      />
    );
  };

  return (
    <ErrorBoundary>
      {renderContent()}
      <OfflineIndicator />
    </ErrorBoundary>
  );
}
