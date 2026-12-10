import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import {
  Check,
  Copy,
  ExternalLink,
  File as FileIcon,
  Image as ImageIcon,
  Link2,
  LogOut,
  QrCode,
  RefreshCw,
  Send,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import {
  clearChannelDrops,
  deleteDropItem,
  type DropItem,
  fetchOwnerItems,
  formatBytes,
  regenerateShareToken,
  sendTextOrLinkDrop,
  uploadFileDrop,
  type UserProfile,
} from '../lib/drops';
import { getSupabaseClient } from '../lib/supabase';
import { PWAInstallButton } from './PWAInstallButton';

interface PhoneSenderPanelProps {
  user: User;
  profile: UserProfile;
  onTokenRegenerated: (newToken: string) => void;
  onOpenPCView: (token: string) => void;
  onSignOut: () => Promise<void>;
}

export const PhoneSenderPanel: React.FC<PhoneSenderPanelProps> = ({
  user,
  profile,
  onTokenRegenerated,
  onOpenPCView,
  onSignOut,
}) => {
  const [items, setItems] = useState<DropItem[]>([]);
  const [textInput, setTextInput] = useState('');
  const [sendingText, setSendingText] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [uploadingName, setUploadingName] = useState<string>('');
  const [copiedLink, setCopiedLink] = useState(false);
  const [showQR, setShowQR] = useState(false);
  const [confirmRegen, setConfirmRegen] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [clearingAll, setClearingAll] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const shareUrl = `${window.location.origin}/v/${profile.share_token}`;

  const totalStorageUsed = useMemo(
    () => items.reduce((acc, item) => acc + (item.file_size || 0), 0),
    [items]
  );

  const reloadItems = useCallback(async () => {
    try {
      const list = await fetchOwnerItems(user.id, profile.share_token);
      setItems(list);
    } catch (err) {
      console.error('Error loading owner items:', err);
    }
  }, [profile.share_token, user.id]);

  useEffect(() => {
    void reloadItems();

    const sb = getSupabaseClient();
    const channel = sb
      .channel(`room:${profile.share_token}`)
      .on('broadcast', { event: 'sync' }, () => {
        void reloadItems();
      })
      .subscribe();

    return () => {
      void sb.removeChannel(channel);
    };
  }, [profile.share_token, reloadItems]);

  const showToast = (type: 'ok' | 'err', msg: string) => {
    setFeedback({ type, msg });
    window.setTimeout(() => {
      setFeedback((prev) => (prev?.msg === msg ? null : prev));
    }, 3500);
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      showToast('err', 'No se pudo copiar automáticamente. Copia el enlace manualmente.');
    }
  };

  const handleRegenerate = async () => {
    setRegenerating(true);
    try {
      const nextToken = await regenerateShareToken(user, profile.share_token);
      onTokenRegenerated(nextToken);
      setConfirmRegen(false);
      showToast('ok', 'Enlace regenerado. El anterior quedó invalidado.');
    } catch (err) {
      showToast(
        'err',
        err instanceof Error ? err.message : 'Error al regenerar enlace.'
      );
    } finally {
      setRegenerating(false);
    }
  };

  const handleSendText = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!textInput.trim() || sendingText) return;
    setSendingText(true);
    try {
      await sendTextOrLinkDrop(user, profile.share_token, textInput);
      setTextInput('');
      await reloadItems();
      showToast('ok', 'Enviado a tu PC en tiempo real.');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Error al enviar texto.');
    } finally {
      setSendingText(false);
    }
  };

  const handleFilesSelected = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      setUploadingName(file.name || 'Archivo');
      setUploadProgress(0);
      try {
        await uploadFileDrop(user, profile.share_token, file, (pct) => {
          setUploadProgress(pct);
        });
        await reloadItems();
        showToast('ok', `"${file.name}" enviado a tu PC.`);
      } catch (err) {
        console.error('Upload error:', err);
        showToast(
          'err',
          err instanceof Error
            ? err.message
            : 'No se pudo subir el archivo. Verifica tu conexión.'
        );
      }
    }
    setUploadProgress(null);
    setUploadingName('');
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    const clipboardFiles = e.clipboardData?.files;
    if (clipboardFiles && clipboardFiles.length > 0) {
      e.preventDefault();
      void handleFilesSelected(clipboardFiles);
    }
  };

  const handleDeleteItem = async (item: DropItem) => {
    try {
      await deleteDropItem(profile.share_token, item);
      setItems((prev) => prev.filter((x) => x.id !== item.id));
      showToast('ok', 'Elemento eliminado.');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'No se pudo eliminar.');
    }
  };

  const handleClearAll = async () => {
    if (items.length === 0 || clearingAll) return;
    setClearingAll(true);
    try {
      await clearChannelDrops(user.id, profile.share_token, items);
      setItems([]);
      showToast('ok', 'Bandeja vaciada y espacio liberado.');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'No se pudo vaciar.');
    } finally {
      setClearingAll(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col" onPaste={handlePaste}>
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-xs">
        <div className="max-w-5xl mx-auto px-4 sm:px-8 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/assets/aistudio/logo_c4cc5883.png"
              alt="Logo MH SERVHM APP"
              className="w-8 h-8 rounded-lg object-cover bg-black shrink-0 ring-1 ring-slate-900/10"
            />
            <span className="font-display text-base sm:text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
              A LA PC
            </span>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <span className="hidden sm:inline text-xs text-slate-500 truncate max-w-[180px]">
              {profile.email}
            </span>
            <button
              type="button"
              onClick={() => void onSignOut()}
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Salir</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-8 py-6 sm:py-10 space-y-6">
        {feedback && (
          <div
            role="status"
            className={`rounded-xl border px-4 py-3 text-sm font-medium ${
              feedback.type === 'ok'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : 'border-red-200 bg-red-50 text-red-900'
            }`}
          >
            {feedback.msg}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left column: Unique PC Link + Install Button */}
          <section className="lg:col-span-5 space-y-4">
            <div className="rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h1 className="font-display text-base font-semibold text-slate-900">
                    Enlace para abrir en tu PC
                  </h1>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Sin contraseña ni login en la computadora
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowQR((v) => !v)}
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 transition-colors shrink-0 cursor-pointer"
                  aria-label="Mostrar código QR"
                  title="Mostrar código QR"
                >
                  <QrCode className="w-4 h-4" />
                </button>
              </div>

              <div className="rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-3 space-y-1">
                <p className="font-mono text-xs sm:text-sm text-slate-900 break-all select-all tabular-nums">
                  {shareUrl}
                </p>
                <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                  Token: {profile.share_token}
                </p>
              </div>

              {showQR && (
                <div className="flex flex-col items-center justify-center py-4 border border-slate-100 rounded-xl bg-white">
                  <QRCodeSVG value={shareUrl} size={156} level="M" />
                  <p className="text-xs text-slate-500 mt-2.5">
                    Escanea para abrir en otro dispositivo
                  </p>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => void handleCopyLink()}
                  className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-3.5 py-2.5 text-sm font-medium text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {copiedLink ? (
                    <>
                      <Check className="w-4 h-4 text-emerald-400" />
                      <span>Copiado</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4" />
                      <span>Copiar enlace</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setConfirmRegen(true)}
                  className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>Regenerar</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => onOpenPCView(profile.share_token)}
                className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 rounded-xl text-xs font-medium text-sky-700 bg-sky-50 hover:bg-sky-100 transition-colors cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Previsualizar vista de PC aquí</span>
              </button>
            </div>

            <PWAInstallButton />
          </section>

          {/* Right column: Manual quick drop + Sent items */}
          <section className="lg:col-span-7 space-y-6">
            <div className="rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 space-y-5">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Subida rápida manual
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Pega un enlace, nota o captura de pantalla, o elige fotos y archivos
                </p>
              </div>

              <form onSubmit={handleSendText} className="space-y-3">
                <textarea
                  rows={3}
                  value={textInput}
                  onChange={(e) => setTextInput(e.target.value)}
                  placeholder="Pega aquí un enlace (https://...), código o texto rápido..."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500 focus:bg-white transition-colors resize-none"
                />
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={!textInput.trim() || sendingText}
                    className="min-h-[44px] w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-sky-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-sky-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Send className="w-4 h-4" />
                    <span>{sendingText ? 'Enviando…' : 'Enviar a la PC'}</span>
                  </button>
                </div>
              </form>

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  if (e.dataTransfer.files?.length) {
                    void handleFilesSelected(e.dataTransfer.files);
                  }
                }}
                className={`rounded-xl border-2 border-dashed p-5 text-center transition-colors ${
                  dragOver
                    ? 'border-sky-500 bg-sky-50'
                    : 'border-slate-200 bg-slate-50/70'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files?.length) {
                      void handleFilesSelected(e.target.files);
                    }
                  }}
                />

                {uploadProgress !== null ? (
                  <div className="space-y-2 py-1">
                    <p className="text-sm font-medium text-slate-900 truncate">
                      Subiendo {uploadingName}…
                    </p>
                    <div className="h-2 w-full rounded-full bg-slate-200 overflow-hidden">
                      <div
                        className="h-full bg-sky-600 transition-all duration-150"
                        style={{ width: `${uploadProgress}%` }}
                      />
                    </div>
                    <p className="text-xs text-slate-500 tabular-nums">
                      {uploadProgress}%
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-sm font-medium text-slate-900 hover:bg-slate-50 transition-colors cursor-pointer"
                    >
                      <Upload className="w-4 h-4 text-sky-600" />
                      <span>Subir fotos, capturas o archivos</span>
                    </button>
                    <p className="text-xs text-slate-500">
                      Arrastra aquí o pega capturas con Ctrl+V · Máximo 25 MB por archivo
                    </p>
                  </div>
                )}
              </div>
            </div>

            <div className="rounded-2xl bg-white border border-slate-200 overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-4">
                <div>
                  <h2 className="font-display text-sm font-semibold text-slate-900">
                    Enviados en este enlace
                  </h2>
                  <p className="text-xs text-slate-500 tabular-nums mt-0.5">
                    {items.length} {items.length === 1 ? 'elemento' : 'elementos'} · {formatBytes(totalStorageUsed)} en uso
                  </p>
                </div>

                {items.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleClearAll()}
                    disabled={clearingAll}
                    className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-red-600 hover:border-red-200 hover:bg-red-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{clearingAll ? 'Vaciando…' : 'Vaciar todo'}</span>
                  </button>
                )}
              </div>

              {items.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">
                  Aún no has enviado elementos. Usa el menú Compartir del teléfono o sube algo arriba.
                </div>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {items.map((item) => (
                    <li
                      key={item.id}
                      className="px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-slate-50/60 transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-lg bg-slate-100 flex items-center justify-center text-slate-600 shrink-0 overflow-hidden">
                          {item.type === 'image' && item.file_url ? (
                            <img
                              src={item.file_url}
                              alt={item.title}
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          ) : item.type === 'image' ? (
                            <ImageIcon className="w-4 h-4" />
                          ) : item.type === 'link' ? (
                            <Link2 className="w-4 h-4" />
                          ) : (
                            <FileIcon className="w-4 h-4" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-900 truncate">
                            {item.title}
                          </p>
                          <p className="text-xs text-slate-500 truncate tabular-nums">
                            {item.type === 'text' || item.type === 'link'
                              ? item.content
                              : `${formatBytes(item.file_size)} · ${item.mime_type || 'archivo'}`}
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => void handleDeleteItem(item)}
                        className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors shrink-0 cursor-pointer"
                        aria-label={`Eliminar ${item.title}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </div>
      </main>

      {confirmRegen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-xs p-0 sm:p-4"
          onClick={() => !regenerating && setConfirmRegen(false)}
        >
          <div
            className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white border border-slate-200 p-6 shadow-xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <h3 className="font-display text-lg font-semibold text-slate-900">
                ¿Regenerar enlace de PC?
              </h3>
              <button
                type="button"
                onClick={() => setConfirmRegen(false)}
                disabled={regenerating}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                aria-label="Cerrar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-sm text-slate-600 leading-relaxed">
              Por seguridad, el enlace actual dejará de funcionar inmediatamente en cualquier computadora donde esté abierto. Se creará un enlace nuevo.
            </p>
            <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setConfirmRegen(false)}
                disabled={regenerating}
                className="flex-1 min-h-[44px] rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void handleRegenerate()}
                disabled={regenerating}
                className="flex-1 min-h-[44px] rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
              >
                {regenerating ? 'Regenerando…' : 'Sí, regenerar enlace'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
