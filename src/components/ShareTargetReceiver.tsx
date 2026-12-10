import React, { useEffect, useRef, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  FileText,
  Image as ImageIcon,
  Link2,
  Loader2,
} from 'lucide-react';
import { formatBytes, sendTextOrLinkDrop, uploadFileDrop } from '../lib/drops';
import { deletePendingShare, type PendingSharePayload } from '../lib/shareDB';

interface ShareTargetReceiverProps {
  user: User;
  shareToken: string;
  pendingShares: PendingSharePayload[];
  onComplete: () => void;
  onOpenPCView: () => void;
}

export const ShareTargetReceiver: React.FC<ShareTargetReceiverProps> = ({
  user,
  shareToken,
  pendingShares,
  onComplete,
  onOpenPCView,
}) => {
  const [status, setStatus] = useState<'processing' | 'done' | 'error'>('processing');
  const [progress, setProgress] = useState(0);
  const [summaryItems, setSummaryItems] = useState<string[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const startedRef = useRef(false);

  useEffect(() => {
    if (startedRef.current || pendingShares.length === 0) return;
    startedRef.current = true;

    const processAll = async () => {
      const processedLabels: string[] = [];
      try {
        for (const payload of pendingShares) {
          const textCandidate = [payload.url, payload.text].filter(Boolean).join('\n').trim();

          if (payload.files && payload.files.length > 0) {
            for (let i = 0; i < payload.files.length; i++) {
              const file = payload.files[i];
              await uploadFileDrop(
                user,
                shareToken,
                file,
                (pct) => {
                  const overall = Math.round(((i + pct / 100) / payload.files.length) * 100);
                  setProgress(overall);
                },
                i === 0 ? textCandidate : ''
              );
              processedLabels.push(
                `${file.name || 'Archivo'} (${formatBytes(file.size)})`
              );
            }
          } else if (textCandidate) {
            await sendTextOrLinkDrop(user, shareToken, textCandidate, payload.title);
            processedLabels.push(payload.title || textCandidate.slice(0, 60));
          }

          await deletePendingShare(payload.id);
        }

        setSummaryItems(processedLabels);
        setProgress(100);
        setStatus('done');
      } catch (err) {
        console.error('Share target upload failed:', err);
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'No se pudo subir el contenido compartido.'
        );
        setStatus('error');
      }
    };

    void processAll();
  }, [pendingShares, shareToken, user]);

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-5">
      <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 p-6 sm:p-8 shadow-sm space-y-6">
        {status === 'processing' && (
          <>
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-sky-50 flex items-center justify-center text-sky-600 shrink-0">
                <Loader2 className="w-5 h-5 animate-spin" />
              </div>
              <div>
                <h1 className="font-display text-lg font-semibold text-slate-900">
                  Enviando a tu PC…
                </h1>
                <p className="text-xs text-slate-500">
                  Recepción desde el menú Compartir
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                <div
                  className="h-full bg-sky-600 transition-all duration-200"
                  style={{ width: `${Math.max(12, progress)}%` }}
                />
              </div>
              <p className="text-xs text-slate-500 tabular-nums text-right">
                {progress}%
              </p>
            </div>
          </>
        )}

        {status === 'done' && (
          <>
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-emerald-50 flex items-center justify-center text-emerald-600 shrink-0">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div>
                <h1 className="font-display text-lg font-semibold text-slate-900">
                  ¡Enviado en tiempo real!
                </h1>
                <p className="text-xs text-slate-500">
                  Ya visible en tu enlace de escritorio
                </p>
              </div>
            </div>

            {summaryItems.length > 0 && (
              <ul className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                {summaryItems.map((label, idx) => (
                  <li
                    key={idx}
                    className="px-3.5 py-2.5 text-sm text-slate-700 flex items-center gap-2.5 bg-slate-50/50"
                  >
                    {label.match(/\.(png|jpg|jpeg|webp|gif)/i) ? (
                      <ImageIcon className="w-4 h-4 text-slate-400 shrink-0" />
                    ) : label.startsWith('http') ? (
                      <Link2 className="w-4 h-4 text-slate-400 shrink-0" />
                    ) : (
                      <FileText className="w-4 h-4 text-slate-400 shrink-0" />
                    )}
                    <span className="truncate">{label}</span>
                  </li>
                ))}
              </ul>
            )}

            <div className="flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                onClick={onComplete}
                className="flex-1 min-h-[44px] rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 transition-colors cursor-pointer"
              >
                Ir al panel
              </button>
              <button
                type="button"
                onClick={onOpenPCView}
                className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
              >
                <span>Ver vista PC</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </>
        )}

        {status === 'error' && (
          <>
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-red-50 flex items-center justify-center text-red-600 shrink-0">
                <AlertCircle className="w-6 h-6" />
              </div>
              <div>
                <h1 className="font-display text-lg font-semibold text-slate-900">
                  Error al procesar envío
                </h1>
                <p className="text-xs text-slate-500">
                  Revisa tu conexión e inténtalo de nuevo
                </p>
              </div>
            </div>

            <p className="text-sm text-red-600 break-words">{errorMsg}</p>

            <button
              type="button"
              onClick={onComplete}
              className="w-full min-h-[44px] rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 transition-colors cursor-pointer"
            >
              Volver al panel
            </button>
          </>
        )}
      </div>
    </div>
  );
};
