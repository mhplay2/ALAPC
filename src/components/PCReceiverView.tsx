import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import {
  ArrowLeft,
  Check,
  Copy,
  Download,
  ExternalLink,
  File as FileIcon,
  FileText,
  Image as ImageIcon,
  Link2,
  Lock,
  Maximize2,
  ShieldAlert,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  deleteDropItem,
  type DropItem,
  fetchPublicChannel,
  formatBytes,
  isValidShareToken,
} from '../lib/drops';
import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabase';

interface PCReceiverViewProps {
  token: string;
  currentUser: User | null;
  onGoHome: () => void;
  onGoogleLogin: () => Promise<void>;
}

type FilterType = 'all' | 'image' | 'text_link' | 'file';

export const PCReceiverView: React.FC<PCReceiverViewProps> = ({
  token,
  currentUser,
  onGoHome,
  onGoogleLogin,
}) => {
  const [channelState, setChannelState] = useState<'loading' | 'active' | 'invalid'>('loading');
  const [channelOwnerId, setChannelOwnerId] = useState<string | null>(null);
  const [items, setItems] = useState<DropItem[]>([]);
  const [filter, setFilter] = useState<FilterType>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedImageId, setCopiedImageId] = useState<string | null>(null);
  const [lightboxItem, setLightboxItem] = useState<DropItem | null>(null);
  const [lightboxZoom, setLightboxZoom] = useState(false);
  const [textModalItem, setTextModalItem] = useState<DropItem | null>(null);
  const [authPromptForDelete, setAuthPromptForDelete] = useState<DropItem | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const isOwnerAuthenticated = Boolean(
    currentUser && channelOwnerId && currentUser.id === channelOwnerId
  );

  const loadChannel = useCallback(async () => {
    if (!isSupabaseConfigured || !isValidShareToken(token)) {
      setChannelState('invalid');
      setChannelOwnerId(null);
      setItems([]);
      return;
    }

    try {
      const res = await fetchPublicChannel(token);
      if (!res.active) {
        setChannelState('invalid');
        setChannelOwnerId(null);
        setItems([]);
        return;
      }
      setChannelOwnerId(res.owner_id);
      setItems(res.items);
      setChannelState('active');
    } catch (err) {
      console.error('Error loading public channel:', err);
      setChannelState('invalid');
    }
  }, [token]);

  useEffect(() => {
    setChannelState('loading');
    void loadChannel();

    if (!isSupabaseConfigured || !isValidShareToken(token)) {
      return;
    }

    const sb = getSupabaseClient();
    const channel = sb
      .channel(`room:${token}`)
      .on('broadcast', { event: 'sync' }, () => {
        void loadChannel();
      })
      .subscribe();

    return () => {
      void sb.removeChannel(channel);
    };
  }, [loadChannel, token]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLightboxItem(null);
        setLightboxZoom(false);
        setTextModalItem(null);
        setAuthPromptForDelete(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const filteredItems = useMemo(() => {
    if (filter === 'all') return items;
    if (filter === 'image') return items.filter((i) => i.type === 'image');
    if (filter === 'text_link') return items.filter((i) => i.type === 'text' || i.type === 'link');
    return items.filter((i) => i.type === 'file');
  }, [filter, items]);

  const handleCopyText = async (item: DropItem) => {
    const value = item.content || item.title || '';
    let copied = false;
    try {
      await navigator.clipboard.writeText(value);
      copied = true;
    } catch {
      try {
        const textarea = document.createElement('textarea');
        textarea.value = value;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.focus();
        textarea.select();
        copied = document.execCommand('copy');
        textarea.remove();
      } catch {
        copied = false;
      }
    }

    if (copied) {
      setCopiedId(item.id);
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === item.id ? null : prev));
      }, 2000);
    }
  };

  const handleCopyImage = async (item: DropItem) => {
    if (!item.file_url || typeof ClipboardItem === 'undefined') return;
    try {
      const response = await fetch(item.file_url);
      const blob = await response.blob();
      let pngBlob = blob;
      if (blob.type !== 'image/png') {
        const bitmap = await createImageBitmap(blob);
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(bitmap, 0, 0);
          pngBlob = await new Promise<Blob>((resolve, reject) => {
            canvas.toBlob((res) => (res ? resolve(res) : reject(new Error('toBlob failed'))), 'image/png');
          });
        }
      }
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
      setCopiedImageId(item.id);
      window.setTimeout(() => {
        setCopiedImageId((prev) => (prev === item.id ? null : prev));
      }, 2000);
    } catch {
      // Browser does not allow clipboard image write
    }
  };

  const handleDownload = (item: DropItem) => {
    if (!item.file_url) return;
    const sep = item.file_url.includes('?') ? '&' : '?';
    const downloadUrl = `${item.file_url}${sep}download=${encodeURIComponent(
      item.file_name || item.title || 'archivo'
    )}`;
    const a = document.createElement('a');
    a.href = downloadUrl;
    a.download = item.file_name || item.title || 'descarga';
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const handleDeleteRequest = async (item: DropItem) => {
    if (!isOwnerAuthenticated) {
      setAuthPromptForDelete(item);
      return;
    }

    setDeletingId(item.id);
    try {
      await deleteDropItem(token, item);
      setItems((prev) => prev.filter((x) => x.id !== item.id));
    } finally {
      setDeletingId(null);
    }
  };

  const formatTimestamp = (item: DropItem) => {
    if (!item.created_at) return 'Ahora';
    const date = new Date(item.created_at);
    if (Number.isNaN(date.getTime())) return 'Ahora';
    return new Intl.DateTimeFormat('es-ES', {
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: 'short',
    }).format(date);
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-xs">
        <div className="max-w-7xl mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-6">
          <div className="flex items-center gap-4 min-w-0">
            <button
              type="button"
              onClick={onGoHome}
              className="min-h-[40px] inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <img
                src="/assets/aistudio/logo_c4cc5883.png"
                alt="Logo MH SERVHM APP"
                className="w-8 h-8 rounded-lg object-cover bg-black shrink-0 ring-1 ring-slate-900/10"
              />
              <span className="font-display font-bold text-slate-900 text-base">A LA PC</span>
            </button>
            <span className="hidden sm:inline text-slate-300">/</span>
            <span className="hidden sm:inline font-mono text-xs text-slate-500 tabular-nums truncate">
              {token}
            </span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="text-xs text-slate-500 hidden md:inline">
              {isOwnerAuthenticated
                ? 'Sesión de propietario activa'
                : 'Modo lectura pública sin login'}
            </span>
            {!currentUser && isSupabaseConfigured && (
              <button
                type="button"
                onClick={() => void onGoogleLogin()}
                className="min-h-[40px] inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5 text-slate-500" />
                <span>Soy el propietario</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-5 sm:px-8 py-8 space-y-6">
        {channelState === 'loading' && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className="h-56 rounded-2xl bg-white border border-slate-200 p-5 animate-pulse space-y-3"
              >
                <div className="h-4 w-1/2 bg-slate-100 rounded" />
                <div className="h-28 w-full bg-slate-100 rounded-xl" />
                <div className="h-8 w-1/3 bg-slate-100 rounded-lg" />
              </div>
            ))}
          </div>
        )}

        {channelState === 'invalid' && (
          <div className="max-w-lg mx-auto my-16 rounded-2xl bg-white border border-slate-200 p-8 text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center mx-auto">
              <ShieldAlert className="w-6 h-6" />
            </div>
            <h1 className="font-display text-xl font-semibold text-slate-900">
              Enlace inválido o regenerado
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              Este código de recepción no existe o fue invalidado desde el teléfono emisor. Solicita el nuevo enlace desde tu panel de A LA PC.
            </p>
            <button
              type="button"
              onClick={onGoHome}
              className="min-h-[44px] inline-flex items-center justify-center rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-medium text-white hover:bg-slate-800 transition-colors cursor-pointer"
            >
              Volver al inicio
            </button>
          </div>
        )}

        {channelState === 'active' && (
          <>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-slate-200">
              <div>
                <h1 className="font-display text-2xl font-bold text-slate-900">
                  Bandeja de recepción en PC
                </h1>
                <p className="text-xs text-slate-500 mt-1 tabular-nums">
                  Sincronización en tiempo real · {items.length}{' '}
                  {items.length === 1 ? 'elemento recibido' : 'elementos recibidos'}
                </p>
              </div>

              <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl self-start sm:self-auto overflow-x-auto max-w-full">
                {(
                  [
                    { id: 'all', label: 'Todos' },
                    { id: 'image', label: 'Imágenes' },
                    { id: 'text_link', label: 'Textos y Enlaces' },
                    { id: 'file', label: 'Archivos' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilter(tab.id)}
                    className={`min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      filter === tab.id
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {filteredItems.length === 0 ? (
              <div className="rounded-2xl bg-white border border-slate-200 p-12 text-center space-y-2">
                <p className="font-display text-base font-semibold text-slate-900">
                  Esperando envíos desde tu teléfono
                </p>
                <p className="text-sm text-slate-500 max-w-md mx-auto">
                  Comparte una foto, captura de pantalla, enlace o archivo hacia A LA PC desde tu móvil y aparecerá aquí automáticamente sin recargar.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {filteredItems.map((item) => (
                  <article
                    key={item.id}
                    className="rounded-2xl bg-white border border-slate-200 overflow-hidden flex flex-col justify-between"
                  >
                    <div>
                      {item.type === 'image' && item.file_url && (
                        <div
                          role="button"
                          tabIndex={0}
                          onClick={() => {
                            setLightboxZoom(false);
                            setLightboxItem(item);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setLightboxZoom(false);
                              setLightboxItem(item);
                            }
                          }}
                          className="relative aspect-[4/3] bg-slate-100 group overflow-hidden cursor-zoom-in"
                          aria-label={`Ver imagen completa: ${item.title}`}
                        >
                          <img
                            src={item.file_url}
                            alt={item.title}
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-contain"
                          />
                          <span className="absolute bottom-3 right-3 min-h-[34px] px-2.5 rounded-lg bg-slate-900/80 text-white text-xs font-medium inline-flex items-center gap-1.5 shadow-xs group-hover:bg-slate-900 transition-colors">
                            <Maximize2 className="w-3.5 h-3.5" />
                            <span>Ver completa</span>
                          </span>
                        </div>
                      )}

                      <div className="p-5 space-y-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-2.5 min-w-0">
                            {item.type === 'image' ? (
                              <ImageIcon className="w-4 h-4 text-sky-600 shrink-0" />
                            ) : item.type === 'link' ? (
                              <Link2 className="w-4 h-4 text-sky-600 shrink-0" />
                            ) : item.type === 'text' ? (
                              <FileText className="w-4 h-4 text-sky-600 shrink-0" />
                            ) : (
                              <FileIcon className="w-4 h-4 text-sky-600 shrink-0" />
                            )}
                            <h2 className="font-display text-sm font-semibold text-slate-900 truncate">
                              {item.title}
                            </h2>
                          </div>
                        </div>

                        <p className="text-xs text-slate-500 tabular-nums">
                          {formatTimestamp(item)}
                          {item.file_size > 0 && (
                            <>
                              {' '}
                              · {formatBytes(item.file_size)}
                            </>
                          )}
                        </p>

                        {(item.type === 'text' || item.type === 'link') && (
                          <div className="relative rounded-xl bg-slate-50 border border-slate-100 p-3 max-h-44 overflow-y-auto group">
                            <p
                              className={`text-sm text-slate-800 break-words whitespace-pre-wrap select-text pr-8 ${
                                item.type === 'link' ? 'font-mono text-xs text-sky-700' : ''
                              }`}
                            >
                              {item.content}
                            </p>
                            <button
                              type="button"
                              onClick={() => setTextModalItem(item)}
                              className="absolute top-2 right-2 min-h-[28px] min-w-[28px] rounded-md bg-white/90 border border-slate-200 text-slate-500 hover:text-slate-900 flex items-center justify-center cursor-pointer"
                              aria-label="Ver texto completo"
                              title="Ver completo"
                            >
                              <Maximize2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}

                        {(item.type === 'image' || item.type === 'file') && item.content && (
                          <p className="text-xs text-slate-600 break-words select-text">
                            {item.content}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="px-5 py-3.5 border-t border-slate-100 flex items-center justify-between gap-2 bg-slate-50/40">
                      <div className="flex items-center gap-2 min-w-0 flex-wrap">
                        {(item.type === 'text' || item.type === 'link') && (
                          <button
                            type="button"
                            onClick={() => void handleCopyText(item)}
                            className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            {copiedId === item.id ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-emerald-400" />
                                <span>Copiado</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                <span>{item.type === 'link' ? 'Copiar enlace' : 'Copiar texto'}</span>
                              </>
                            )}
                          </button>
                        )}

                        {item.type === 'link' && (
                          <a
                            href={item.content}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            <span>Abrir</span>
                          </a>
                        )}

                        {item.type === 'image' && (
                          <button
                            type="button"
                            onClick={() => {
                              setLightboxZoom(false);
                              setLightboxItem(item);
                            }}
                            className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <Maximize2 className="w-3.5 h-3.5" />
                            <span>Ver completa</span>
                          </button>
                        )}

                        {(item.type === 'image' || item.type === 'file') && (
                          <button
                            type="button"
                            onClick={() => handleDownload(item)}
                            className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>Descargar</span>
                          </button>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => void handleDeleteRequest(item)}
                        disabled={deletingId === item.id}
                        className="min-h-[38px] inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-red-600 hover:border-red-200 hover:bg-red-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        aria-label={`Eliminar ${item.title}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Eliminar</span>
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </>
        )}
      </main>

      {lightboxItem && lightboxItem.file_url && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/92 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => {
            setLightboxItem(null);
            setLightboxZoom(false);
          }}
        >
          <div
            className="relative max-w-6xl w-full max-h-[92vh] flex flex-col items-center gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-full flex flex-wrap items-center justify-between gap-2 text-white">
              <span className="text-sm font-medium truncate max-w-md">{lightboxItem.title}</span>
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => setLightboxZoom((z) => !z)}
                  className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-white/10 hover:bg-white/20 px-3 py-1.5 text-xs font-medium text-white cursor-pointer"
                >
                  {lightboxZoom ? (
                    <>
                      <ZoomOut className="w-4 h-4" />
                      <span>Ajustar</span>
                    </>
                  ) : (
                    <>
                      <ZoomIn className="w-4 h-4" />
                      <span>Tamaño real</span>
                    </>
                  )}
                </button>
                {typeof ClipboardItem !== 'undefined' && (
                  <button
                    type="button"
                    onClick={() => void handleCopyImage(lightboxItem)}
                    className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-white/10 hover:bg-white/20 px-3 py-1.5 text-xs font-medium text-white cursor-pointer"
                  >
                    {copiedImageId === lightboxItem.id ? (
                      <>
                        <Check className="w-4 h-4 text-emerald-400" />
                        <span>Imagen copiada</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-4 h-4" />
                        <span>Copiar imagen</span>
                      </>
                    )}
                  </button>
                )}
                <a
                  href={lightboxItem.file_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-white/10 hover:bg-white/20 px-3 py-1.5 text-xs font-medium text-white"
                >
                  <ExternalLink className="w-4 h-4" />
                  <span>Abrir</span>
                </a>
                <button
                  type="button"
                  onClick={() => handleDownload(lightboxItem)}
                  className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-white/15 hover:bg-white/25 px-3 py-1.5 text-xs font-medium text-white cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>Descargar</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLightboxItem(null);
                    setLightboxZoom(false);
                  }}
                  className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                  aria-label="Cerrar vista previa"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
            <div
              className={`w-full flex justify-center ${
                lightboxZoom ? 'overflow-auto max-h-[82vh] rounded-xl bg-black/40 p-2' : ''
              }`}
            >
              <img
                src={lightboxItem.file_url}
                alt={lightboxItem.title}
                referrerPolicy="no-referrer"
                onClick={() => setLightboxZoom((z) => !z)}
                className={
                  lightboxZoom
                    ? 'max-w-none w-auto h-auto rounded-lg cursor-zoom-out'
                    : 'max-h-[82vh] w-auto max-w-full rounded-xl object-contain cursor-zoom-in'
                }
              />
            </div>
          </div>
        </div>
      )}

      {textModalItem && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setTextModalItem(null)}
        >
          <div
            className="w-full max-w-2xl max-h-[86vh] rounded-2xl bg-white border border-slate-200 shadow-xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-4">
              <h3 className="font-display text-base font-semibold text-slate-900 truncate">
                {textModalItem.title}
              </h3>
              <button
                type="button"
                onClick={() => setTextModalItem(null)}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                aria-label="Cerrar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 overflow-y-auto flex-1 bg-slate-50/50">
              <p
                className={`text-sm text-slate-800 whitespace-pre-wrap break-words select-text leading-relaxed ${
                  textModalItem.type === 'link' ? 'font-mono text-sky-700' : ''
                }`}
              >
                {textModalItem.content}
              </p>
            </div>
            <div className="px-6 py-4 border-t border-slate-100 bg-white flex items-center justify-end gap-2.5">
              {textModalItem.type === 'link' && (
                <a
                  href={textModalItem.content}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <ExternalLink className="w-4 h-4" />
                  <span>Abrir enlace</span>
                </a>
              )}
              <button
                type="button"
                onClick={() => void handleCopyText(textModalItem)}
                className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 cursor-pointer"
              >
                {copiedId === textModalItem.id ? (
                  <>
                    <Check className="w-4 h-4 text-emerald-400" />
                    <span>Copiado</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4" />
                    <span>{textModalItem.type === 'link' ? 'Copiar enlace' : 'Copiar texto'}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {authPromptForDelete && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setAuthPromptForDelete(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white border border-slate-200 p-6 shadow-xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <h3 className="font-display text-lg font-semibold text-slate-900">
                Se requiere cuenta del propietario
              </h3>
              <button
                type="button"
                onClick={() => setAuthPromptForDelete(null)}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                aria-label="Cerrar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-sm text-slate-600 leading-relaxed">
              Las reglas de seguridad permiten leer los archivos con el enlace, pero solo el propietario autenticado puede eliminarlos permanentemente. Puedes borrarlo desde tu teléfono o iniciar sesión aquí.
            </p>
            <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setAuthPromptForDelete(null)}
                className="flex-1 min-h-[44px] rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={async () => {
                  setAuthPromptForDelete(null);
                  await onGoogleLogin();
                }}
                className="flex-1 min-h-[44px] rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 cursor-pointer"
              >
                Iniciar sesión con Google
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
