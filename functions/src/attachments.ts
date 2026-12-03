import crypto from 'node:crypto';
import { adminAuth, adminDb } from './config.js';

export const MAX_LEAVE_ATTACHMENT_BYTES = Math.floor(2.5 * 1024 * 1024); // 2.5 MB
const CHUNK_CHAR_SIZE = 500_000;

const INLINE_PREVIEW_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'application/pdf',
  'text/plain',
]);

const EXTENSION_MIME_MAP: Record<string, string> = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  txt: 'text/plain',
};

export interface SaveLeaveAttachmentInput {
  ownerUid: string;
  fileName: string;
  mimeType?: string;
  base64Data: string;
  publicBaseUrl: string;
}

export interface SaveLeaveAttachmentResult {
  attachmentId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  url: string;
}

export interface ReadLeaveAttachmentResult {
  buffer: Buffer;
  fileName: string;
  mimeType: string;
  disposition: 'inline' | 'attachment';
}

export function sanitizeAttachmentFileName(raw: string): string {
  const base = raw.split(/[/\\]/).pop() ?? '';
  const cleaned = base
    .replace(/[^\w.\- ]+/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return 'lampiran-izin';
  return cleaned.slice(0, 120);
}

export function resolveAttachmentMimeType(rawMime: string | undefined, fileName: string): string {
  const cleanMime = (rawMime ?? '').split(';')[0].trim().toLowerCase();
  if (cleanMime && cleanMime !== 'application/octet-stream') {
    return cleanMime;
  }
  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  return EXTENSION_MIME_MAP[ext] ?? 'application/octet-stream';
}

function stripBase64Header(raw: string): string {
  const trimmed = raw.trim();
  const commaIdx = trimmed.indexOf(',');
  if (trimmed.startsWith('data:') && commaIdx >= 0) {
    return trimmed.slice(commaIdx + 1).replace(/\s+/g, '');
  }
  return trimmed.replace(/\s+/g, '');
}

function constantTimeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Menyimpan berkas lampiran pengajuan izin (gambar, PDF, atau dokumen) ke Cloud Firestore secara terpecah (chunked).
 */
export async function saveLeaveAttachment(
  input: SaveLeaveAttachmentInput
): Promise<SaveLeaveAttachmentResult> {
  const fileName = sanitizeAttachmentFileName(input.fileName);
  const mimeType = resolveAttachmentMimeType(input.mimeType, fileName);
  const cleanBase64 = stripBase64Header(input.base64Data);

  if (!cleanBase64) {
    throw new Error('Isi berkas tidak boleh kosong.');
  }

  const buffer = Buffer.from(cleanBase64, 'base64');
  if (buffer.byteLength === 0) {
    throw new Error('Berkas tidak valid atau rusak saat dibaca.');
  }
  if (buffer.byteLength > MAX_LEAVE_ATTACHMENT_BYTES) {
    throw new Error('Ukuran berkas maksimal 2,5 MB.');
  }

  const canonicalBase64 = buffer.toString('base64');
  const chunks: string[] = [];
  for (let i = 0; i < canonicalBase64.length; i += CHUNK_CHAR_SIZE) {
    chunks.push(canonicalBase64.slice(i, i + CHUNK_CHAR_SIZE));
  }

  const attachmentId = `att-${crypto.randomUUID()}`;
  const accessToken = crypto.randomBytes(24).toString('hex');
  const nowIso = new Date().toISOString();

  const attachmentRef = adminDb.collection('leave_attachments').doc(attachmentId);
  const batch = adminDb.batch();

  batch.set(attachmentRef, {
    id: attachmentId,
    ownerUid: input.ownerUid,
    fileName,
    mimeType,
    sizeBytes: buffer.byteLength,
    chunkCount: chunks.length,
    accessToken,
    createdAt: nowIso,
  });

  chunks.forEach((data, index) => {
    const chunkRef = attachmentRef.collection('chunks').doc(String(index));
    batch.set(chunkRef, { index, data });
  });

  await batch.commit();

  const base = input.publicBaseUrl.replace(/\/+$/, '');
  const url = `${base}/api/leaves/attachments/${encodeURIComponent(
    attachmentId
  )}?token=${encodeURIComponent(accessToken)}`;

  return {
    attachmentId,
    fileName,
    mimeType,
    sizeBytes: buffer.byteLength,
    url,
  };
}

/**
 * Mengambil berkas lampiran izin dari Firestore setelah memvalidasi token URL atau Firebase Auth Bearer token.
 */
export async function readLeaveAttachment(params: {
  attachmentId: string;
  queryToken?: string;
  bearerToken?: string;
}): Promise<ReadLeaveAttachmentResult> {
  const cleanId = params.attachmentId.trim();
  if (!cleanId) {
    throw new Error('NOT_FOUND:ID berkas tidak valid.');
  }

  const attachmentRef = adminDb.collection('leave_attachments').doc(cleanId);
  const metaSnap = await attachmentRef.get();
  if (!metaSnap.exists) {
    throw new Error('NOT_FOUND:Berkas lampiran tidak ditemukan.');
  }

  const meta = metaSnap.data() as Record<string, unknown>;
  const expectedToken = String(meta.accessToken ?? '');
  const tokenMatched =
    Boolean(params.queryToken && expectedToken) &&
    constantTimeEquals(String(params.queryToken), expectedToken);

  if (!tokenMatched) {
    if (!params.bearerToken) {
      throw new Error('UNAUTHORIZED:Akses berkas memerlukan token autentikasi.');
    }
    try {
      await adminAuth.verifyIdToken(params.bearerToken);
    } catch {
      throw new Error('UNAUTHORIZED:Token autentikasi tidak valid.');
    }
  }

  const chunksSnap = await attachmentRef
    .collection('chunks')
    .orderBy('index', 'asc')
    .get();

  if (chunksSnap.empty) {
    throw new Error('NOT_FOUND:Konten berkas tidak tersedia.');
  }

  const joinedBase64 = chunksSnap.docs
    .map((d) => String(d.data()?.data ?? ''))
    .join('');

  const buffer = Buffer.from(joinedBase64, 'base64');
  const fileName = sanitizeAttachmentFileName(String(meta.fileName ?? 'lampiran-izin'));
  const rawMime = String(meta.mimeType ?? 'application/octet-stream').toLowerCase();
  const isUnsafeInline =
    rawMime.includes('html') || rawMime.includes('svg') || rawMime.includes('javascript');
  const safeMimeType = isUnsafeInline ? 'application/octet-stream' : rawMime;
  const disposition =
    !isUnsafeInline && INLINE_PREVIEW_MIME_TYPES.has(safeMimeType)
      ? 'inline'
      : 'attachment';

  return {
    buffer,
    fileName,
    mimeType: safeMimeType,
    disposition,
  };
}
