import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { registerSW } from 'virtual:pwa-register';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LoginScreen } from './components/LoginScreen';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PCReceiverView } from './components/PCReceiverView';
import { PhoneSenderPanel } from './components/PhoneSenderPanel';
import { ShareTargetReceiver } from './components/ShareTargetReceiver';
import { ensureUserProfile, isValidShareToken, type UserProfile } from './lib/drops';
import { auth, googleProvider } from './lib/firebase';
import { getAllPendingShares, type PendingSharePayload } from './lib/shareDB';

function extractTokenFromPath(pathname: string): string | null {
  const match = pathname.match(/^\/v\/([^/?#]+)/i);
  if (!match) return null;
  const candidate = decodeURIComponent(match[1]).toLowerCase();
  return isValidShareToken(candidate) ? candidate : match[1];
}

export default function App() {
  const [pathname, setPathname] = useState<string>(() => window.location.pathname);
  const [search, setSearch] = useState<string>(() => window.location.search);

  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [pendingShares, setPendingShares] = useState<PendingSharePayload[]>([]);

  // Register PWA Service Worker
  useEffect(() => {
    registerSW({ immediate: true });
  }, []);

  // Sync browser history navigation
  useEffect(() => {
    const onPopState = () => {
      setPathname(window.location.pathname);
      setSearch(window.location.search);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Check IndexedDB for incoming Web Share Target payloads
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

  // Auth Readiness Gate + UserProfile sync
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      if (firebaseUser) {
        try {
          const userProf = await ensureUserProfile(firebaseUser);
          setProfile(userProf);
        } catch (err) {
          console.error('Error loading user profile:', err);
          setAuthError(
            err instanceof Error ? err.message : 'No se pudo cargar tu perfil.'
          );
        }
      } else {
        setProfile(null);
      }
      setAuthReady(true);
    });
    return unsub;
  }, []);

  const navigate = (to: string) => {
    window.history.pushState({}, '', to);
    setPathname(window.location.pathname);
    setSearch(window.location.search);
  };

  const handleGoogleLogin = async () => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'No se pudo iniciar sesión con Google.';
      if (!message.includes('popup-closed-by-user')) {
        setAuthError(message);
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
    setProfile(null);
  };

  const pcToken = extractTokenFromPath(pathname);
  const hasShareQuery = new URLSearchParams(search).get('shared') === '1' || pathname === '/share-target';

  const renderContent = () => {
    // Pantalla 4: Vista de la PC (/v/:token) — works without login!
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

    // Pantalla 1: Login si no está autenticado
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

    // Pantalla 3: Recepción / Interceptación del Share Target si hay payloads en IndexedDB
    if (pendingShares.length > 0) {
      return (
        <ShareTargetReceiver
          user={user}
          shareToken={profile.shareToken}
          pendingShares={pendingShares}
          onComplete={() => {
            setPendingShares([]);
            navigate('/');
          }}
          onOpenPCView={() => {
            setPendingShares([]);
            navigate(`/v/${profile.shareToken}`);
          }}
        />
      );
    }

    // Pantalla 2: Panel del Teléfono (Emisor)
    return (
      <PhoneSenderPanel
        user={user}
        profile={profile}
        onTokenRegenerated={(newToken) =>
          setProfile((prev) => (prev ? { ...prev, shareToken: newToken } : prev))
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
