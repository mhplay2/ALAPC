import React, { useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'primary' | 'compact';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ variant = 'primary' }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className={
          variant === 'compact'
            ? 'min-h-[40px] inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer'
            : 'w-full min-h-[46px] inline-flex items-center justify-center gap-2.5 rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-sm font-medium text-slate-900 hover:bg-slate-50 active:scale-[0.99] transition-all whitespace-nowrap shrink-0 cursor-pointer'
        }
      >
        {isInstallable ? (
          <Download className="w-4 h-4 text-sky-600 shrink-0" />
        ) : (
          <Smartphone className="w-4 h-4 text-sky-600 shrink-0" />
        )}
        <span>Instalar App en el teléfono</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-xs p-0 sm:p-4"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white border border-slate-200 p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 bg-slate-200 rounded-full mx-auto mb-4 sm:hidden" />
            <div className="flex items-start justify-between gap-4 mb-4">
              <div>
                <h3 className="text-lg font-semibold text-slate-900">
                  Instalar A LA PC en tu dispositivo
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  Habilita el menú nativo de Compartir en tu teléfono
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                aria-label="Cerrar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="space-y-3 text-sm text-slate-700 leading-relaxed mb-6">
                <li>
                  <span className="font-semibold text-slate-900">1.</span> Toca el botón{' '}
                  <span className="font-semibold text-slate-900">Compartir</span> en la barra inferior de Safari.
                </li>
                <li>
                  <span className="font-semibold text-slate-900">2.</span> Desliza hacia abajo y selecciona{' '}
                  <span className="font-semibold text-slate-900">Añadir a la pantalla de inicio</span>.
                </li>
                <li>
                  <span className="font-semibold text-slate-900">3.</span> Confirma tocando{' '}
                  <span className="font-semibold text-slate-900">Añadir</span> para usar A LA PC como app nativa.
                </li>
              </ol>
            ) : (
              <ol className="space-y-3 text-sm text-slate-700 leading-relaxed mb-6">
                <li>
                  <span className="font-semibold text-slate-900">1.</span> Abre esta web directamente en Chrome o Edge desde tu teléfono (fuera de vistas previas embebidas).
                </li>
                <li>
                  <span className="font-semibold text-slate-900">2.</span> Toca el menú del navegador y elige{' '}
                  <span className="font-semibold text-slate-900">Instalar aplicación</span> o{' '}
                  <span className="font-semibold text-slate-900">Añadir a pantalla de inicio</span>.
                </li>
                <li>
                  <span className="font-semibold text-slate-900">3.</span> Una vez instalada, A LA PC aparecerá en el menú{' '}
                  <span className="font-semibold text-slate-900">Compartir</span> de Android para fotos, capturas y enlaces.
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full min-h-[44px] rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 transition-colors cursor-pointer"
            >
              Entendido
            </button>
          </div>
        </div>
      )}
    </>
  );
};
