import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import * as WebBrowser from 'expo-web-browser';
import { Linking, Platform } from 'react-native';

import { auth } from '@/lib/firebase';

export const MAX_LEAVE_ATTACHMENT_BYTES = Math.floor(2.5 * 1024 * 1024); // 2.5 MB

const FALLBACK_BACKEND_URL = 'https://ppk-labportal-backend.vercel.app';

export interface PickedLeaveAttachment {
  uri: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  webFile?: Blob;
}

export interface UploadedLeaveAttachment {
  attachmentId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  url: string;
}

const IMAGE_EXT_REGEX = /\.(jpe?g|png|webp|gif|bmp|heic)$/i;

const MIME_TO_EXT: Record<string, string> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'text/plain': 'txt',
};

function getBackendBaseUrl(): string {
  const raw = process.env.EXPO_PUBLIC_PAYMENT_API_URL?.trim() || FALLBACK_BACKEND_URL;
  return raw.replace(/\/+$/, '');
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function guessExtension(mimeType?: string, fileName?: string): string {
  const cleanName = (fileName ?? '').trim();
  const dotIdx = cleanName.lastIndexOf('.');
  if (dotIdx > 0 && dotIdx < cleanName.length - 1) {
    return cleanName.slice(dotIdx + 1).toLowerCase().replace(/[^a-z0-9]/g, '');
  }
  const cleanMime = (mimeType ?? '').split(';')[0].trim().toLowerCase();
  return MIME_TO_EXT[cleanMime] ?? '';
}

function buildSafeLocalCacheName(url: string, fileName?: string, mimeType?: string): string {
  let hash = 0;
  for (let i = 0; i < url.length; i += 1) {
    hash = (hash * 31 + url.charCodeAt(i)) >>> 0;
  }
  const rawBase = (fileName ?? 'lampiran-izin')
    .split(/[/\\]/)
    .pop()
    ?.replace(/[^\w.\-]+/g, '_')
    .slice(0, 60) || 'lampiran-izin';

  const ext = guessExtension(mimeType, rawBase);
  const hasExt = /\.[a-z0-9]{1,8}$/i.test(rawBase);
  const withExt = hasExt || !ext ? rawBase : `${rawBase}.${ext}`;
  return `izin_${hash.toString(36)}_${withExt}`;
}

export function isImageAttachment(
  mimeType?: string,
  fileName?: string,
  url?: string
): boolean {
  const mime = (mimeType ?? '').toLowerCase();
  if (mime.startsWith('image/')) return true;

  const cleanFileName = (fileName ?? '').trim();
  if (IMAGE_EXT_REGEX.test(cleanFileName)) return true;

  const cleanUrl = (url ?? '').split('?')[0].split('#')[0];
  return IMAGE_EXT_REGEX.test(cleanUrl);
}

export function formatAttachmentSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}

export function getAttachmentTypeLabel(
  mimeType?: string,
  fileName?: string,
  url?: string
): string {
  if (isImageAttachment(mimeType, fileName, url)) return 'GAMBAR';
  const ext = guessExtension(mimeType, fileName || (url ?? '').split('?')[0]);
  if (ext === 'pdf') return 'PDF';
  if (ext === 'doc' || ext === 'docx') return 'DOC';
  if (ext === 'txt') return 'TXT';
  return 'BERKAS';
}

export function getDisplayAttachmentName(fileName?: string, url?: string): string {
  if (fileName?.trim()) return fileName.trim();
  if (!url) return 'Berkas Lampiran';
  const cleanPath = url.split('?')[0].split('#')[0];
  const segment = cleanPath.split('/').pop() ?? '';
  if (segment && !segment.startsWith('att-')) {
    try {
      return decodeURIComponent(segment);
    } catch {
      return segment;
    }
  }
  return isImageAttachment(undefined, fileName, url)
    ? 'Foto / Gambar Lampiran'
    : 'Dokumen Lampiran Izin';
}

/**
 * Membuka pemilih file perangkat (gambar, PDF, atau dokumen) tanpa memerlukan tautan eksternal.
 */
export async function pickLeaveAttachmentFile(): Promise<PickedLeaveAttachment | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: '*/*',
    copyToCacheDirectory: true,
    multiple: false,
  });

  if (result.canceled || !result.assets || result.assets.length === 0) {
    return null;
  }

  const asset = result.assets[0];
  const fileName = asset.name || 'lampiran-izin';
  const mimeType = asset.mimeType || 'application/octet-stream';
  const webFile = (asset as { file?: Blob }).file;

  let sizeBytes = asset.size ?? 0;
  if (Platform.OS === 'web') {
    if (webFile && webFile.size > 0) {
      sizeBytes = webFile.size;
    }
  } else if (!sizeBytes) {
    const nativeFile = new File(asset.uri);
    sizeBytes = nativeFile.size ?? 0;
  }

  if (sizeBytes > MAX_LEAVE_ATTACHMENT_BYTES) {
    throw new Error(
      'Ukuran file maksimal 2,5 MB. Silakan pilih file atau foto yang lebih kecil.'
    );
  }

  return {
    uri: asset.uri,
    fileName,
    mimeType,
    sizeBytes,
    webFile,
  };
}

/**
 * Mengunggah berkas yang dipilih ke backend LabPortal dan mengembalikan URL & metadata persisten.
 */
export async function uploadLeaveAttachment(
  picked: PickedLeaveAttachment
): Promise<UploadedLeaveAttachment> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Silakan masuk dengan akun Firebase terlebih dahulu untuk mengunggah berkas.');
  }

  let base64Data = '';
  let actualSize = picked.sizeBytes;

  if (Platform.OS === 'web') {
    const blob = picked.webFile ?? (await (await fetch(picked.uri)).blob());
    actualSize = actualSize || blob.size;
    if (actualSize > MAX_LEAVE_ATTACHMENT_BYTES) {
      throw new Error('Ukuran file maksimal 2,5 MB.');
    }
    const buf = await blob.arrayBuffer();
    base64Data = arrayBufferToBase64(buf);
  } else {
    const nativeFile = new File(picked.uri);
    actualSize = actualSize || nativeFile.size || 0;
    if (actualSize > MAX_LEAVE_ATTACHMENT_BYTES) {
      throw new Error('Ukuran file maksimal 2,5 MB.');
    }
    base64Data = await nativeFile.base64();
  }

  if (!base64Data) {
    throw new Error('Gagal membaca isi berkas dari perangkat.');
  }

  const token = await currentUser.getIdToken();
  const baseUrl = getBackendBaseUrl();
  const res = await fetch(`${baseUrl}/api/leaves/attachments`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      fileName: picked.fileName,
      mimeType: picked.mimeType,
      base64Data,
    }),
  });

  const payload = (await res.json().catch(() => ({}))) as Partial<UploadedLeaveAttachment> & {
    error?: string;
  };

  if (!res.ok || !payload.url || !payload.attachmentId) {
    throw new Error(payload.error || 'Gagal mengunggah berkas lampiran ke server.');
  }

  return {
    attachmentId: payload.attachmentId,
    fileName: payload.fileName || picked.fileName,
    mimeType: payload.mimeType || picked.mimeType,
    sizeBytes: payload.sizeBytes ?? actualSize,
    url: payload.url,
  };
}

/**
 * Membuka atau menyimpan/membagikan berkas lampiran pada Android, iOS, maupun Web.
 */
export async function openLeaveAttachment(params: {
  url: string;
  fileName?: string;
  mimeType?: string;
}): Promise<void> {
  const { url, fileName, mimeType } = params;
  if (!url) return;

  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined') {
      window.open(url, '_blank', 'noopener,noreferrer');
    } else {
      await Linking.openURL(url);
    }
    return;
  }

  const isBackendFile = url.includes('/api/leaves/attachments/');
  if (isBackendFile) {
    try {
      const localName = buildSafeLocalCacheName(url, fileName, mimeType);
      const targetFile = new File(Paths.cache, localName);
      const headers: Record<string, string> = {};
      if (auth.currentUser) {
        const token = await auth.currentUser.getIdToken().catch(() => '');
        if (token) {
          headers.Authorization = `Bearer ${token}`;
        }
      }

      const downloaded = await File.downloadFileAsync(url, targetFile, {
        idempotent: true,
        ...(Object.keys(headers).length > 0 ? { headers } : {}),
      });

      const canShare = await Sharing.isAvailableAsync();
      if (canShare) {
        await Sharing.shareAsync(downloaded.uri, {
          dialogTitle: fileName || 'Buka Lampiran Izin',
          ...(mimeType ? { mimeType } : {}),
        });
        return;
      }
    } catch {
      // Fallback ke browser bila unduh/share gagal
    }
  }

  try {
    await WebBrowser.openBrowserAsync(url);
  } catch {
    await Linking.openURL(url);
  }
}
