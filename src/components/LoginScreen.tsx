import React, { useState } from 'react';
import { ArrowRight, Laptop, ShieldCheck, Smartphone, Share2, Info } from 'lucide-react';
import { isValidShareToken } from '../lib/drops';
import { isSupabaseConfigured } from '../lib/supabase';
import { PWAInstallButton } from './PWAInstallButton';

interface LoginScreenProps {
  onGoogleLogin: () => Promise<void>;
  onOpenToken: (token: string) => void;
  authLoading: boolean;
  authError: string | null;
  hasPendingShare?: boolean;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  onGoogleLogin,
  onOpenToken,
  authLoading,
  authError,
  hasPendingShare = false,
}) => {
  const [tokenInput, setTokenInput] = useState('');
  const [tokenError, setTokenError] = useState<string | null>(null);

  const handleTokenSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = tokenInput.trim().toLowerCase();
    const extracted = cleaned.includes('/v/')
      ? cleaned.split('/v/').pop()?.split(/[?#]/)[0] || ''
      : cleaned;

    if (!isValidShareToken(extracted)) {
      setTokenError('Ingresa un código válido de 16 caracteres (ej. x9k2-88a1-m4p0-z7q1).');
      return;
    }
    setTokenError(null);
    onOpenToken(extracted);
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <header className="w-full border-b border-slate-200 bg-white">
        <div className="max-w-6xl mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-8">
          <a
            href="/"
            className="inline-flex items-center gap-2.5 font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            <img
              src="/assets/aistudio/logo_c4cc5883.png"
              alt="Logo MH SERVHM APP"
              className="w-9 h-9 rounded-xl object-cover bg-black shrink-0 ring-1 ring-slate-900/10"
            />
            <span>A LA PC</span>
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <a href="#como-funciona" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Cómo funciona
            </a>
            <a href="#receptor-pc" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Abrir en PC
            </a>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <PWAInstallButton variant="compact" />
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-5 sm:px-8 py-10 sm:py-16 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
        <section className="lg:col-span-7 space-y-6">
          {!isSupabaseConfigured && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 flex items-start gap-2.5">
              <Info className="w-4 h-4 mt-0.5 shrink-0 text-amber-700" />
              <div>
                <p className="font-medium">Falta conectar tu proyecto de Supabase</p>
                <p className="text-xs text-amber-800 mt-0.5">
                  Configura <span className="font-mono">VITE_SUPABASE_URL</span> y{' '}
                  <span className="font-mono">VITE_SUPABASE_ANON_KEY</span> en tus variables de entorno y ejecuta{' '}
                  <span className="font-mono">supabase/schema.sql</span>.
                </p>
              </div>
            </div>
          )}

          {hasPendingShare && (
            <div className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900">
              Tienes contenido compartido esperando. Inicia sesión con Google para enviarlo automáticamente a tu PC.
            </div>
          )}

          <div className="space-y-4">
            <p className="text-xs font-medium text-slate-500">
              Transferencia instantánea · Teléfono a escritorio
            </p>
            <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-slate-900 text-balance leading-[1.12]">
              Del teléfono a tu PC, sin iniciar sesión en la computadora.
            </h1>
            <p className="text-base sm:text-lg text-slate-600 leading-relaxed max-w-xl">
              Envía fotos, capturas de pantalla, enlaces, textos y archivos directamente desde el menú Compartir de tu móvil hacia un enlace privado en tiempo real.
            </p>
          </div>

          <div className="pt-2 flex flex-col sm:flex-row items-stretch sm:items-center gap-3 max-w-md">
            <button
              type="button"
              onClick={() => void onGoogleLogin()}
              disabled={authLoading || !isSupabaseConfigured}
              className="min-h-[48px] inline-flex items-center justify-center gap-3 rounded-xl bg-slate-900 px-6 py-3 text-sm font-semibold text-white hover:bg-slate-800 active:scale-[0.99] transition-all disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                />
              </svg>
              <span>{authLoading ? 'Conectando...' : 'Continuar con Google'}</span>
            </button>
          </div>

          {authError && (
            <p className="text-sm text-red-600 font-medium" role="alert">
              {authError}
            </p>
          )}

          <div id="como-funciona" className="pt-8 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-6">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-slate-900 font-medium text-sm">
                <Smartphone className="w-4 h-4 text-sky-600 shrink-0" />
                <span>01. Inicia en el teléfono</span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Obtén un enlace único de 16 caracteres e instala la app como acceso directo.
              </p>
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-slate-900 font-medium text-sm">
                <Share2 className="w-4 h-4 text-sky-600 shrink-0" />
                <span>02. Comparte nativamente</span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Usa el menú Compartir de Android desde cualquier galería, navegador o captura.
              </p>
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-slate-900 font-medium text-sm">
                <ShieldCheck className="w-4 h-4 text-sky-600 shrink-0" />
                <span>03. Recibe sin login</span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Abre tu enlace en cualquier PC y copia textos o descarga archivos al instante.
              </p>
            </div>
          </div>
        </section>

        <aside
          id="receptor-pc"
          className="lg:col-span-5 rounded-2xl bg-white border border-slate-200 p-6 sm:p-7 space-y-5"
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-slate-100 flex items-center justify-center text-slate-700 shrink-0">
              <Laptop className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                ¿Estás en la computadora?
              </h2>
              <p className="text-xs text-slate-500">
                Abre una sala receptora sin iniciar sesión
              </p>
            </div>
          </div>

          <form onSubmit={handleTokenSubmit} className="space-y-3">
            <label htmlFor="pc-token-input" className="block text-xs font-medium text-slate-700">
              Código o enlace de tu teléfono
            </label>
            <input
              id="pc-token-input"
              type="text"
              value={tokenInput}
              onChange={(e) => setTokenInput(e.target.value)}
              placeholder="x9k2-88a1-m4p0-z7q1"
              className="w-full min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-mono text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500 focus:bg-white transition-colors"
            />
            {tokenError && (
              <p className="text-xs text-red-600" role="alert">
                {tokenError}
              </p>
            )}
            <button
              type="submit"
              disabled={!isSupabaseConfigured}
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-900 hover:bg-slate-50 disabled:opacity-50 transition-colors cursor-pointer"
            >
              <span>Abrir vista de PC</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          <div className="pt-4 border-t border-slate-100">
            <PWAInstallButton />
          </div>
        </aside>
      </main>
    </div>
  );
};
