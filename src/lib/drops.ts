import type { User } from '@supabase/supabase-js';
import { getSupabaseClient } from './supabase';

export const TOKEN_REGEX = /^[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}$/;
export const MAX_TITLE_LENGTH = 200;
export const MAX_CONTENT_LENGTH = 50000;
export const MAX_FILE_SIZE = 26214400; // 25 MB max (protege cuota gratuita de 1 GB y 5 GB egress)
export const STORAGE_BUCKET = 'drop-files';

export type DropType = 'text' | 'link' | 'image' | 'file';

export interface UserProfile {
  id: string;
  email: string;
  display_name: string;
  avatar_url: string;
  share_token: string;
  created_at?: string;
  updated_at?: string;
}

export interface DropItem {
  id: string;
  owner_id: string;
  share_token: string;
  type: DropType;
  title: string;
  content: string;
  file_url: string;
  storage_path: string;
  file_name: string;
  mime_type: string;
  file_size: number;
  created_at: string;
  updated_at: string;
}

export interface PublicChannelResponse {
  active: boolean;
  owner_id: string | null;
  items: DropItem[];
}

export function generateShareToken(): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let raw = '';
  for (let i = 0; i < 16; i++) {
    raw += alphabet[bytes[i] % alphabet.length];
  }
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}-${raw.slice(12, 16)}`;
}

export function isValidShareToken(token: string): boolean {
  return TOKEN_REGEX.test(token);
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / Math.pow(1024, i);
  return `${val >= 10 || i === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[i]}`;
}

export function isLikelyUrl(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || /\s/.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export async function notifyChannelSync(shareToken: string): Promise<void> {
  const sb = getSupabaseClient();
  const channel = sb.channel(`room:${shareToken}`);
  try {
    await new Promise<void>((resolve) => {
      const timeout = window.setTimeout(() => resolve(), 1200);
      channel.subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          window.clearTimeout(timeout);
          void channel
            .send({
              type: 'broadcast',
              event: 'sync',
              payload: { ts: Date.now() },
            })
            .finally(() => resolve());
        }
      });
    });
  } finally {
    await sb.removeChannel(channel);
  }
}

export async function ensureUserProfile(user: User): Promise<UserProfile> {
  const sb = getSupabaseClient();

  const { data: existing, error: fetchError } = await sb
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .maybeSingle();

  if (fetchError) {
    throw new Error(`No se pudo leer tu perfil: ${fetchError.message}`);
  }

  if (existing) {
    const profile = existing as UserProfile;
    const { data: channelRow } = await sb
      .from('share_channels')
      .select('token, active')
      .eq('token', profile.share_token)
      .maybeSingle();

    if (!channelRow) {
      await sb.from('share_channels').insert({
        token: profile.share_token,
        owner_id: user.id,
        active: true,
      });
    } else if (!channelRow.active) {
      await sb
        .from('share_channels')
        .update({ active: true, updated_at: new Date().toISOString() })
        .eq('token', profile.share_token)
        .eq('owner_id', user.id);
    }

    return profile;
  }

  const shareToken = generateShareToken();
  const meta = user.user_metadata as { full_name?: string; avatar_url?: string } | undefined;

  const { error: channelErr } = await sb.from('share_channels').insert({
    token: shareToken,
    owner_id: user.id,
    active: true,
  });
  if (channelErr) {
    throw new Error(`No se pudo crear tu canal: ${channelErr.message}`);
  }

  const newProfile = {
    id: user.id,
    email: (user.email || 'usuario@alapc.local').slice(0, 254),
    display_name: (meta?.full_name || 'Usuario A LA PC').slice(0, 120),
    avatar_url: (meta?.avatar_url || '').slice(0, 1024),
    share_token: shareToken,
  };

  const { data: inserted, error: profileErr } = await sb
    .from('profiles')
    .insert(newProfile)
    .select('*')
    .single();

  if (profileErr) {
    throw new Error(`No se pudo guardar tu perfil: ${profileErr.message}`);
  }

  return inserted as UserProfile;
}

export async function regenerateShareToken(
  user: User,
  oldToken: string
): Promise<string> {
  const sb = getSupabaseClient();
  const newToken = generateShareToken();

  if (isValidShareToken(oldToken)) {
    await sb
      .from('share_channels')
      .update({ active: false, updated_at: new Date().toISOString() })
      .eq('token', oldToken)
      .eq('owner_id', user.id);
  }

  const { error: insertErr } = await sb.from('share_channels').insert({
    token: newToken,
    owner_id: user.id,
    active: true,
  });
  if (insertErr) {
    throw new Error(`No se pudo generar el nuevo canal: ${insertErr.message}`);
  }

  const { error: updateErr } = await sb
    .from('profiles')
    .update({ share_token: newToken, updated_at: new Date().toISOString() })
    .eq('id', user.id);
  if (updateErr) {
    throw new Error(`No se pudo actualizar tu enlace: ${updateErr.message}`);
  }

  if (isValidShareToken(oldToken)) {
    void notifyChannelSync(oldToken);
  }

  return newToken;
}

export async function fetchOwnerItems(
  userId: string,
  shareToken: string
): Promise<DropItem[]> {
  const sb = getSupabaseClient();
  const { data, error } = await sb
    .from('drop_items')
    .select('*')
    .eq('owner_id', userId)
    .eq('share_token', shareToken)
    .order('created_at', { ascending: false })
    .limit(50);

  if (error) {
    throw new Error(`No se pudieron cargar los envíos: ${error.message}`);
  }
  return (data as DropItem[]) || [];
}

export async function fetchPublicChannel(
  shareToken: string
): Promise<PublicChannelResponse> {
  const sb = getSupabaseClient();
  const { data, error } = await sb.rpc('get_public_channel', {
    p_token: shareToken,
  });

  if (error) {
    throw new Error(`No se pudo leer la sala: ${error.message}`);
  }

  const parsed = data as PublicChannelResponse | null;
  if (!parsed) {
    return { active: false, owner_id: null, items: [] };
  }
  return {
    active: Boolean(parsed.active),
    owner_id: parsed.owner_id || null,
    items: Array.isArray(parsed.items) ? parsed.items : [],
  };
}

export async function sendTextOrLinkDrop(
  user: User,
  shareToken: string,
  rawText: string,
  explicitTitle?: string
): Promise<string> {
  const sb = getSupabaseClient();
  const trimmed = rawText.trim().slice(0, MAX_CONTENT_LENGTH);
  if (!trimmed) {
    throw new Error('El texto o enlace no puede estar vacío.');
  }

  const isUrl = isLikelyUrl(trimmed);
  let derivedTitle = explicitTitle?.trim() || '';
  if (!derivedTitle) {
    if (isUrl) {
      try {
        derivedTitle = new URL(trimmed).hostname.replace(/^www\./, '');
      } catch {
        derivedTitle = 'Enlace compartido';
      }
    } else {
      const firstLine = trimmed.split('\n')[0] || 'Nota rápida';
      derivedTitle = firstLine.slice(0, 72) + (firstLine.length > 72 ? '…' : '');
    }
  }

  const safeTitle = derivedTitle.slice(0, MAX_TITLE_LENGTH) || 'Elemento';

  const { data, error } = await sb
    .from('drop_items')
    .insert({
      owner_id: user.id,
      share_token: shareToken,
      type: isUrl ? 'link' : 'text',
      title: safeTitle,
      content: trimmed,
      file_url: '',
      storage_path: '',
      file_name: '',
      mime_type: isUrl ? 'text/uri-list' : 'text/plain',
      file_size: 0,
    })
    .select('id')
    .single();

  if (error) {
    throw new Error(`Error al enviar a Supabase: ${error.message}`);
  }

  void notifyChannelSync(shareToken);
  return (data as { id: string }).id;
}

export async function uploadFileDrop(
  user: User,
  shareToken: string,
  file: File,
  onProgress?: (progress: number) => void,
  caption = ''
): Promise<string> {
  if (file.size > MAX_FILE_SIZE) {
    throw new Error(
      `El archivo "${file.name}" supera el límite de ${formatBytes(MAX_FILE_SIZE)} para proteger la cuota gratuita.`
    );
  }

  const sb = getSupabaseClient();
  if (onProgress) onProgress(15);

  const rawName = file.name || 'archivo';
  const dotIdx = rawName.lastIndexOf('.');
  const rawExt = dotIdx >= 0 ? rawName.slice(dotIdx) : '';
  const safeExt = rawExt.replace(/[^a-zA-Z0-9.]/g, '').slice(0, 16);
  const uniquePart =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  const storedName = `${Date.now()}_${uniquePart}${safeExt}`;
  const storagePath = `${user.id}/${shareToken}/${storedName}`;

  const { error: uploadErr } = await sb.storage
    .from(STORAGE_BUCKET)
    .upload(storagePath, file, {
      contentType: file.type || 'application/octet-stream',
      cacheControl: '3600',
      upsert: false,
    });

  if (uploadErr) {
    throw new Error(`Error al subir archivo a Supabase Storage: ${uploadErr.message}`);
  }

  if (onProgress) onProgress(85);

  const { data: urlData } = sb.storage.from(STORAGE_BUCKET).getPublicUrl(storagePath);
  const publicUrl = urlData.publicUrl;

  const isImage = (file.type || '').startsWith('image/');
  const { data, error: insertErr } = await sb
    .from('drop_items')
    .insert({
      owner_id: user.id,
      share_token: shareToken,
      type: isImage ? 'image' : 'file',
      title: rawName.slice(0, MAX_TITLE_LENGTH),
      content: caption.trim().slice(0, MAX_CONTENT_LENGTH),
      file_url: publicUrl.slice(0, 2048),
      storage_path: storagePath.slice(0, 512),
      file_name: rawName.slice(0, 255),
      mime_type: (file.type || 'application/octet-stream').slice(0, 128),
      file_size: Math.max(0, Math.min(file.size, MAX_FILE_SIZE)),
    })
    .select('id')
    .single();

  if (insertErr) {
    // Rollback storage object on DB failure to avoid orphan storage usage
    await sb.storage.from(STORAGE_BUCKET).remove([storagePath]);
    throw new Error(`Error al registrar archivo: ${insertErr.message}`);
  }

  if (onProgress) onProgress(100);
  void notifyChannelSync(shareToken);
  return (data as { id: string }).id;
}

export async function deleteDropItem(shareToken: string, item: DropItem): Promise<void> {
  const sb = getSupabaseClient();
  const { error } = await sb
    .from('drop_items')
    .delete()
    .eq('id', item.id)
    .eq('share_token', shareToken);

  if (error) {
    throw new Error(`No se pudo eliminar el elemento: ${error.message}`);
  }

  if (item.storage_path) {
    await sb.storage.from(STORAGE_BUCKET).remove([item.storage_path]);
  }

  void notifyChannelSync(shareToken);
}

export async function clearChannelDrops(
  userId: string,
  shareToken: string,
  items: DropItem[]
): Promise<void> {
  const sb = getSupabaseClient();
  const paths = items.map((i) => i.storage_path).filter(Boolean);

  if (paths.length > 0) {
    await sb.storage.from(STORAGE_BUCKET).remove(paths);
  }

  const { error } = await sb
    .from('drop_items')
    .delete()
    .eq('owner_id', userId)
    .eq('share_token', shareToken);

  if (error) {
    throw new Error(`No se pudo vaciar la bandeja: ${error.message}`);
  }

  void notifyChannelSync(shareToken);
}
