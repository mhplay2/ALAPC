import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  Timestamp,
  writeBatch,
  setDoc,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';

export const TOKEN_REGEX = /^[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}$/;
export const MAX_TITLE_LENGTH = 200;
export const MAX_CONTENT_LENGTH = 50000;
export const MAX_FILE_SIZE = 104857600; // 100 MB

export type DropType = 'text' | 'link' | 'image' | 'file';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
  shareToken: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ShareChannel {
  token: string;
  ownerId: string;
  active: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface DropItem {
  id: string;
  ownerId: string;
  shareToken: string;
  type: DropType;
  title: string;
  content: string;
  fileUrl: string;
  storagePath: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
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

export async function ensureUserProfile(user: User): Promise<UserProfile> {
  const userPath = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);

  let existingSnap;
  try {
    existingSnap = await getDoc(userRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userPath);
  }

  if (existingSnap.exists()) {
    const data = existingSnap.data() as UserProfile;
    const shareRef = doc(db, 'shares', data.shareToken);
    try {
      const shareSnap = await getDoc(shareRef);
      if (!shareSnap.exists() || shareSnap.data()?.active !== true) {
        await setDoc(shareRef, {
          token: data.shareToken,
          ownerId: user.uid,
          active: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `shares/${data.shareToken}`);
    }
    return data;
  }

  const shareToken = generateShareToken();
  const profile: Record<string, unknown> = {
    uid: user.uid,
    email: (user.email || 'usuario@quickdrop.local').slice(0, 254),
    displayName: (user.displayName || 'Usuario A LA PC').slice(0, 120),
    photoURL: (user.photoURL || '').slice(0, 1024),
    shareToken,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const batch = writeBatch(db);
  batch.set(doc(db, 'shares', shareToken), {
    token: shareToken,
    ownerId: user.uid,
    active: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(userRef, profile);

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, userPath);
  }

  return {
    uid: user.uid,
    email: String(profile.email),
    displayName: String(profile.displayName),
    photoURL: String(profile.photoURL),
    shareToken,
  };
}

export async function regenerateShareToken(
  user: User,
  oldToken: string
): Promise<string> {
  const newToken = generateShareToken();
  const batch = writeBatch(db);

  if (isValidShareToken(oldToken)) {
    const oldShareRef = doc(db, 'shares', oldToken);
    batch.update(oldShareRef, {
      active: false,
      updatedAt: serverTimestamp(),
    });
  }

  batch.set(doc(db, 'shares', newToken), {
    token: newToken,
    ownerId: user.uid,
    active: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.update(doc(db, 'users', user.uid), {
    shareToken: newToken,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${user.uid}`);
  }

  return newToken;
}

export async function sendTextOrLinkDrop(
  user: User,
  shareToken: string,
  rawText: string,
  explicitTitle?: string
): Promise<string> {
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
  const itemRef = doc(collection(db, 'shares', shareToken, 'items'));
  const path = `shares/${shareToken}/items/${itemRef.id}`;

  try {
    await setDoc(itemRef, {
      ownerId: user.uid,
      shareToken,
      type: isUrl ? 'link' : 'text',
      title: safeTitle,
      content: trimmed,
      fileUrl: '',
      storagePath: '',
      fileName: '',
      mimeType: isUrl ? 'text/uri-list' : 'text/plain',
      fileSize: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  return itemRef.id;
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
      `El archivo "${file.name}" supera el límite de ${formatBytes(MAX_FILE_SIZE)}.`
    );
  }

  const idToken = await user.getIdToken();

  const uploaded = await new Promise<{
    fileUrl: string;
    storagePath: string;
    fileName: string;
    mimeType: string;
    fileSize: number;
  }>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/files/upload', true);
    xhr.setRequestHeader('Authorization', `Bearer ${idToken}`);
    xhr.setRequestHeader('X-Share-Token', shareToken);

    xhr.upload.onprogress = (event) => {
      if (onProgress && event.lengthComputable && event.total > 0) {
        onProgress(Math.round((event.loaded / event.total) * 100));
      }
    };

    xhr.onload = () => {
      try {
        const parsed = JSON.parse(xhr.responseText || '{}') as {
          error?: string;
          fileUrl?: string;
          storagePath?: string;
          fileName?: string;
          mimeType?: string;
          fileSize?: number;
        };
        if (xhr.status >= 200 && xhr.status < 300 && parsed.fileUrl && parsed.storagePath) {
          resolve({
            fileUrl: parsed.fileUrl,
            storagePath: parsed.storagePath,
            fileName: parsed.fileName || file.name || 'archivo',
            mimeType: parsed.mimeType || file.type || 'application/octet-stream',
            fileSize: parsed.fileSize ?? file.size,
          });
        } else {
          reject(new Error(parsed.error || `Error al subir archivo (${xhr.status}).`));
        }
      } catch {
        reject(new Error(`Error inesperado del servidor (${xhr.status}).`));
      }
    };

    xhr.onerror = () => {
      reject(new Error('No se pudo conectar con el servidor para subir el archivo.'));
    };

    const formData = new FormData();
    formData.append('file', file, file.name || 'archivo');
    xhr.send(formData);
  });

  const isImage = uploaded.mimeType.startsWith('image/');
  const itemRef = doc(collection(db, 'shares', shareToken, 'items'));
  const path = `shares/${shareToken}/items/${itemRef.id}`;

  try {
    await setDoc(itemRef, {
      ownerId: user.uid,
      shareToken,
      type: isImage ? 'image' : 'file',
      title: (uploaded.fileName || 'Archivo').slice(0, MAX_TITLE_LENGTH),
      content: caption.trim().slice(0, MAX_CONTENT_LENGTH),
      fileUrl: uploaded.fileUrl.slice(0, 2048),
      storagePath: uploaded.storagePath.slice(0, 512),
      fileName: uploaded.fileName.slice(0, 255),
      mimeType: uploaded.mimeType.slice(0, 128),
      fileSize: Math.max(0, Math.min(uploaded.fileSize, MAX_FILE_SIZE)),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  return itemRef.id;
}

export async function deleteDropItem(shareToken: string, item: DropItem): Promise<void> {
  const path = `shares/${shareToken}/items/${item.id}`;
  try {
    await deleteDoc(doc(db, 'shares', shareToken, 'items', item.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }

  if (item.storagePath && auth.currentUser) {
    try {
      const idToken = await auth.currentUser.getIdToken();
      await fetch(`/api/files/${item.storagePath}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${idToken}`,
        },
      });
    } catch (err) {
      console.warn('File cleanup warning:', err);
    }
  }
}
