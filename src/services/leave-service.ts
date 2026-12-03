/**
 * ==============================================================================
 * PPK LabPortal — Layanan Pengajuan & Moderasi Izin Praktikum
 * ==============================================================================
 * Mengelola alur pengajuan izin praktikan, penyimpanan dokumen ke Cloud Firestore
 * koleksi /leave_requests, inferensi analisis AI on-device, dan moderasi asisten.
 */

import {
  collection,
  doc,
  getDoc,
  setDoc,
  query,
  where,
  onSnapshot,
  getDocs,
  runTransaction,
  serverTimestamp,
  Unsubscribe,
} from 'firebase/firestore';

import { auth, db } from '@/lib/firebase';
import { AICategory, AISentiment, analyzeLeaveReason } from './ai-service';
import { notifyLeaveDecision } from './notification-service';

export type LeaveStatus = 'menunggu' | 'disetujui' | 'ditolak';

export interface LeaveRequestDocument {
  id: string; // Document ID
  sessionId: string; // Relasi ke sesi praktikum
  sessionName: string; // Denormalisasi nama praktikum / modul
  studentId: string; // UID / ID praktikan pemohon
  studentName: string; // Denormalisasi nama praktikan
  studentNim: string; // Denormalisasi NIM
  studentClass: string; // Kelas praktikan (mis. 'A' | 'B')
  alasan: string; // Deskripsi alasan tertulis
  lampiranId?: string; // ID dokumen berkas di backend (/leave_attachments)
  lampiranUrl?: string; // Tautan / URL file bukti surat dokter / gambar
  lampiranName?: string; // Nama asli file lampiran
  lampiranMimeType?: string; // Tipe MIME file (image/*, application/pdf, dll)
  lampiranSizeBytes?: number; // Ukuran file dalam byte
  status: LeaveStatus; // 'menunggu' | 'disetujui' | 'ditolak'

  // Hasil Analisis Model AI Pengajar (Decision Support Metadata)
  aiClassification: {
    category: AICategory;
    confidence: number;
    sentiment?: AISentiment;
    rawSummary?: string;
    processedAt: string;
    isFallback: boolean;
  };

  // Keputusan Asisten Laboratorium (Human in the Loop)
  reviewedBy?: string; // UID / ID asisten peninjau
  reviewerName?: string; // Nama asisten peninjau
  reviewNotes?: string; // Catatan alasan penolakan/persetujuan
  reviewedAt?: string; // ISO timestamp verifikasi

  createdAt: string; // ISO timestamp
  updatedAt: string; // ISO timestamp
}

export interface CreateLeaveRequestInput {
  sessionId: string;
  sessionName: string;
  studentId: string;
  studentName: string;
  studentNim: string;
  studentClass: string;
  studentLabId?: string;
  alasan: string;
  lampiranId?: string;
  lampiranUrl?: string;
  lampiranName?: string;
  lampiranMimeType?: string;
  lampiranSizeBytes?: number;
}

// Template Permohonan Izin Standar (Data Lama / Referensi Praktikum)
export const DEFAULT_DEMO_LEAVES: LeaveRequestDocument[] = [
  {
    id: 'leave-demo-1',
    sessionId: 'sesi-2',
    sessionName: 'Modul 2: Komponen Interaktif, State & Context Management',
    studentId: 'prak-3',
    studentName: 'Citra Dewi',
    studentNim: '24060122130003',
    studentClass: 'Kelas A',
    alasan: 'Mohon izin tidak dapat hadir praktikum karena sakit demam tinggi dan harus rawat jalan.',
    lampiranUrl: 'https://undip.ac.id/surat-dokter-citra.pdf',
    status: 'menunggu',
    aiClassification: {
      category: 'Sakit',
      confidence: 0.94,
      sentiment: 'negatif',
      rawSummary: 'Terdeteksi indikasi masalah kesehatan (sentimen: negatif).',
      processedAt: new Date(Date.now() - 3600000).toISOString(),
      isFallback: false,
    },
    createdAt: new Date(Date.now() - 3600000).toISOString(),
    updatedAt: new Date(Date.now() - 3600000).toISOString(),
  },
  {
    id: 'leave-demo-2',
    sessionId: 'sesi-2',
    sessionName: 'Modul 2: Komponen Interaktif, State & Context Management',
    studentId: 'prak-6',
    studentName: 'Fajar Nugraha',
    studentNim: '24060122130006',
    studentClass: 'Kelas A',
    alasan: 'Mengikuti seleksi delegasi olimpiade sains mahasiswa mewakili universitas.',
    status: 'menunggu',
    aiClassification: {
      category: 'Akademik',
      confidence: 0.91,
      sentiment: 'netral',
      rawSummary: 'Terdeteksi penugasan akademik atau bentrok kuliah (sentimen: netral).',
      processedAt: new Date(Date.now() - 7200000).toISOString(),
      isFallback: false,
    },
    createdAt: new Date(Date.now() - 7200000).toISOString(),
    updatedAt: new Date(Date.now() - 7200000).toISOString(),
  },
  {
    id: 'leave-demo-3',
    sessionId: 'sesi-4',
    sessionName: 'Modul 4: Replikasi & Sharding Basis Data MongoDB',
    studentId: 'prak-4',
    studentName: 'Dimas Prasetyo',
    studentNim: '24060122140004',
    studentClass: 'Kelas B',
    alasan: 'Bertugas sebagai panitia inti seminar nasional Dies Natalis Fakultas FSM.',
    status: 'disetujui',
    aiClassification: {
      category: 'Akademik',
      confidence: 0.89,
      sentiment: 'netral',
      rawSummary: 'Terdeteksi penugasan kegiatan akademik universitas/fakultas (sentimen: netral).',
      processedAt: new Date(Date.now() - 86400000).toISOString(),
      isFallback: false,
    },
    reviewedBy: 'ast-1',
    reviewerName: 'Kak Dzaki M.',
    reviewNotes: 'Disetujui. Surat dispensasi akademik kepanitiaan telah diverifikasi lengkap.',
    reviewedAt: new Date(Date.now() - 80000000).toISOString(),
    createdAt: new Date(Date.now() - 86400000).toISOString(),
    updatedAt: new Date(Date.now() - 80000000).toISOString(),
  },
  {
    id: 'leave-demo-4',
    sessionId: 'sesi-1',
    sessionName: 'Modul 1: Arsitektur Platform Khusus & Pengenalan Expo',
    studentId: 'prak-7',
    studentName: 'Gita Permata',
    studentNim: '24060122140007',
    studentClass: 'Kelas B',
    alasan: 'Izin rawat inap rumah sakit karena demam berdarah (DBD).',
    lampiranUrl: 'https://undip.ac.id/surat-rs-gita.pdf',
    status: 'disetujui',
    aiClassification: {
      category: 'Sakit',
      confidence: 0.96,
      sentiment: 'negatif',
      rawSummary: 'Terdeteksi kondisi rawat inap medis (sentimen: negatif).',
      processedAt: new Date(Date.now() - 172800000).toISOString(),
      isFallback: false,
    },
    reviewedBy: 'ast-2',
    reviewerName: 'Kak Akmal R.',
    reviewNotes: 'Disetujui. Surat rawat inap valid, lekas sembuh.',
    reviewedAt: new Date(Date.now() - 160000000).toISOString(),
    createdAt: new Date(Date.now() - 172800000).toISOString(),
    updatedAt: new Date(Date.now() - 160000000).toISOString(),
  },
];

// In-Memory Storage Fallback (untuk ketahanan saat Firestore offline / dev mode)
const inMemoryStore: LeaveRequestDocument[] = [...DEFAULT_DEMO_LEAVES];

const listeners = new Set<() => void>();

function notifyLocalListeners() {
  listeners.forEach((listener) => {
    try {
      listener();
    } catch (err) {
      console.warn('Gagal memicu listener izin lokal:', err);
    }
  });
}

/**
 * 1. Membuat pengajuan izin baru:
 *    - Menjalankan analisis model AI EDOM on-device (< 20ms)
 *    - Menyimpan dokumen ke Cloud Firestore /leave_requests dengan status awal 'menunggu'
 */
export async function createLeaveRequest(
  input: CreateLeaveRequestInput
): Promise<LeaveRequestDocument> {
  const cleanAlasan = (input.alasan || '').trim();
  if (cleanAlasan.length < 10) {
    throw new Error('Alasan izin minimal harus 10 karakter.');
  }

  // Validasi kesesuaian lab dan kelas sesi di Firestore
  try {
    const sessSnap = await getDoc(doc(db, 'sessions', input.sessionId));
    if (sessSnap.exists()) {
      const sData = sessSnap.data() as Record<string, unknown>;
      const sessLabId = typeof sData.labId === 'string' ? sData.labId.trim() : '';
      const studLabId = input.studentLabId?.trim() || '';
      if (studLabId && sessLabId !== studLabId) {
        throw new Error('Pengajuan izin ditolak. Sesi ini berada di luar laboratorium terdaftar Anda.');
      }
      const sessClass = typeof sData.kelas === 'string'
        ? sData.kelas.replace(/[^A-Za-z]/g, '').slice(-1).toUpperCase()
        : '';
      const studClass = input.studentClass.replace(/[^A-Za-z]/g, '').slice(-1).toUpperCase();
      if (studClass && sessClass && studClass !== sessClass) {
        throw new Error(`Pengajuan izin ditolak. Sesi ini khusus untuk Kelas ${sessClass}.`);
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('Pengajuan izin ditolak')) {
      throw err;
    }
  }

  // Jalankan inferensi AI lokal on-device
  const aiResult = await analyzeLeaveReason(cleanAlasan);

  const docId = `leave-${Date.now()}-${Math.random().toString(36).substring(2, 8)}`;
  const now = new Date().toISOString();

  const newDoc: LeaveRequestDocument = {
    id: docId,
    sessionId: input.sessionId,
    sessionName: input.sessionName || 'Sesi Praktikum',
    studentId: input.studentId,
    studentName: input.studentName || 'Mahasiswa',
    studentNim: input.studentNim || '-',
    studentClass: input.studentClass || 'A',
    alasan: cleanAlasan,
    lampiranId: input.lampiranId?.trim() || undefined,
    lampiranUrl: input.lampiranUrl?.trim() || undefined,
    lampiranName: input.lampiranName?.trim() || undefined,
    lampiranMimeType: input.lampiranMimeType?.trim() || undefined,
    lampiranSizeBytes:
      typeof input.lampiranSizeBytes === 'number' && input.lampiranSizeBytes > 0
        ? input.lampiranSizeBytes
        : undefined,
    status: 'menunggu',
    aiClassification: {
      category: aiResult.kategori,
      confidence: aiResult.confidence,
      sentiment: aiResult.sentimen,
      rawSummary: aiResult.ringkasan,
      processedAt: aiResult.processedAt,
      isFallback: aiResult.isFallback,
    },
    createdAt: now,
    updatedAt: now,
  };

  // Simpan ke in-memory store terlebih dahulu
  inMemoryStore.unshift(newDoc);
  notifyLocalListeners();

  // Simpan ke Firestore jika tersedia (tanpa menyertakan field undefined)
  try {
    const docRef = doc(db, 'leave_requests', docId);
    const firestoreData: Record<string, unknown> = {
      id: docId,
      sessionId: input.sessionId,
      sessionName: input.sessionName || 'Sesi Praktikum',
      studentId: input.studentId,
      studentName: input.studentName || 'Mahasiswa',
      studentNim: input.studentNim || '-',
      studentClass: input.studentClass || 'A',
      alasan: cleanAlasan,
      status: 'menunggu',
      aiClassification: {
        category: aiResult.kategori,
        confidence: aiResult.confidence,
        sentiment: aiResult.sentimen,
        rawSummary: aiResult.ringkasan,
        processedAt: aiResult.processedAt,
        isFallback: aiResult.isFallback,
      },
      createdAt: now,
      updatedAt: now,
    };

    if (input.lampiranUrl?.trim()) {
      firestoreData.lampiranUrl = input.lampiranUrl.trim();
    }
    if (input.lampiranId?.trim()) {
      firestoreData.lampiranId = input.lampiranId.trim();
    }
    if (input.lampiranName?.trim()) {
      firestoreData.lampiranName = input.lampiranName.trim();
    }
    if (input.lampiranMimeType?.trim()) {
      firestoreData.lampiranMimeType = input.lampiranMimeType.trim();
    }
    if (typeof input.lampiranSizeBytes === 'number' && input.lampiranSizeBytes > 0) {
      firestoreData.lampiranSizeBytes = input.lampiranSizeBytes;
    }

    await setDoc(docRef, firestoreData);
  } catch (error) {
    console.error('Gagal menyimpan izin ke Firestore, menggunakan penyimpanan lokal:', error);
  }

  return newDoc;
}

/**
 * 2. Mendengarkan antrean permohonan izin secara real-time (untuk Panel Asisten)
 */
export function subscribeLeaveRequests(
  callback: (requests: LeaveRequestDocument[]) => void,
  statusFilter?: LeaveStatus
): Unsubscribe {
  let isFirestoreActive = false;

  const emitFilteredLocal = () => {
    const sorted = [...inMemoryStore].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
    const filtered = statusFilter
      ? sorted.filter((r) => r.status === statusFilter)
      : sorted;
    callback(filtered);
  };

  // Langsung kirim state lokal agar antarmuka tidak blank
  emitFilteredLocal();

  const localListener = () => {
    if (!isFirestoreActive) {
      emitFilteredLocal();
    }
  };
  listeners.add(localListener);

  let unsubscribeFirestore: Unsubscribe = () => {};

  try {
    const colRef = collection(db, 'leave_requests');
    // Tidak menggabungkan where dan orderBy pada field berbeda di query Firestore
    // agar tidak mewajibkan pembuatan composite index manual di Firebase Console.
    const q = statusFilter
      ? query(colRef, where('status', '==', statusFilter))
      : query(colRef);

    unsubscribeFirestore = onSnapshot(
      q,
      (snapshot) => {
        isFirestoreActive = true;
        const docs: LeaveRequestDocument[] = [];
        snapshot.forEach((snapDoc) => {
          docs.push({ id: snapDoc.id, ...snapDoc.data() } as LeaveRequestDocument);
        });

        // Sertakan data demo awal hanya saat tidak ada sesi Firebase Auth (mode preview Sprint 1)
        const mergedDocs = [...docs];
        if (!auth.currentUser) {
          DEFAULT_DEMO_LEAVES.forEach((demo) => {
            if (!mergedDocs.some((d) => d.id === demo.id)) {
              if (!statusFilter || demo.status === statusFilter) {
                mergedDocs.push(demo);
              }
            }
          });
        }

        // Urutkan dokumen terbaru di atas secara in-memory (0ms)
        mergedDocs.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

        mergedDocs.forEach((docItem) => {
          const idx = inMemoryStore.findIndex((x) => x.id === docItem.id);
          if (idx >= 0) {
            inMemoryStore[idx] = docItem;
          } else {
            inMemoryStore.push(docItem);
          }
        });

        callback(mergedDocs);
      },
      (error) => {
        console.warn('Firestore onSnapshot error (subscribeLeaveRequests), menggunakan fallback memori:', error);
        isFirestoreActive = false;
        emitFilteredLocal();
      }
    );
  } catch (err) {
    console.warn('Gagal menginisialisasi listener Firestore:', err);
  }

  return () => {
    listeners.delete(localListener);
    unsubscribeFirestore();
  };
}

/**
 * 3. Mendengarkan riwayat permohonan izin praktikan tertentu secara real-time
 */
export function subscribeStudentLeaveRequests(
  studentId: string,
  callback: (requests: LeaveRequestDocument[]) => void,
  studentNim?: string
): Unsubscribe {
  let isFirestoreActive = false;

  const emitLocal = () => {
    const studentRequests = inMemoryStore
      .filter((r) => r.studentId === studentId || (studentNim && r.studentNim === studentNim))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    callback(studentRequests);
  };

  emitLocal();

  const localListener = () => {
    if (!isFirestoreActive) {
      emitLocal();
    }
  };
  listeners.add(localListener);

  let unsubscribeFirestore: Unsubscribe = () => {};

  try {
    const q = query(
      collection(db, 'leave_requests'),
      where('studentId', '==', studentId)
    );

    unsubscribeFirestore = onSnapshot(
      q,
      (snapshot) => {
        isFirestoreActive = true;
        const docs: LeaveRequestDocument[] = [];
        snapshot.forEach((snapDoc) => {
          const item = { id: snapDoc.id, ...snapDoc.data() } as LeaveRequestDocument;
          if (item.studentId === studentId || (studentNim && item.studentNim === studentNim)) {
            docs.push(item);
          }
        });

        // Sertakan hanya pengajuan lokal milik pengguna non-dummy saat fallback
        inMemoryStore
          .filter(
            (r) =>
              !r.id.startsWith('leave-demo-') &&
              (r.studentId === studentId || (studentNim && r.studentNim === studentNim)) &&
              !docs.some((d) => d.id === r.id)
          )
          .forEach((localItem) => {
            docs.push(localItem);
          });

        docs.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        callback(docs);
      },
      (error) => {
        console.warn('Firestore onSnapshot error (subscribeStudentLeaveRequests):', error);
        isFirestoreActive = false;
        emitLocal();
      }
    );
  } catch (err) {
    console.warn('Gagal menginisialisasi listener riwayat izin praktikan:', err);
  }

  return () => {
    listeners.delete(localListener);
    unsubscribeFirestore();
  };
}

/**
 * 4. Menyimpan keputusan moderasi asisten (Human-in-the-Loop):
 *    - Mengubah status ke 'disetujui' | 'ditolak'
 *    - Menyimpan catatan/alasan review dan identitas asisten
 */
export async function reviewLeaveRequest(
  requestId: string,
  decision: 'disetujui' | 'ditolak',
  notes?: string,
  reviewerUid?: string,
  reviewerName?: string
): Promise<boolean> {
  const now = new Date().toISOString();
  const docRef = doc(db, 'leave_requests', requestId);
  const targetIndex = inMemoryStore.findIndex((r) => r.id === requestId);
  let targetDoc: LeaveRequestDocument | undefined =
    targetIndex >= 0 ? inMemoryStore[targetIndex] : undefined;

  if (!targetDoc) {
    try {
      const snap = await getDoc(docRef);
      if (snap.exists()) {
        targetDoc = { id: snap.id, ...(snap.data() as Omit<LeaveRequestDocument, 'id'>) };
      }
    } catch {
      // Abaikan bila offline
    }
  }

  const firestorePayload: Record<string, unknown> = {
    status: decision,
    reviewNotes: notes?.trim() || '',
    reviewedBy: reviewerUid || '',
    reviewerName: reviewerName || '',
    reviewedAt: now,
    updatedAt: now,
  };

  if (targetDoc) {
    firestorePayload.id = targetDoc.id;
    firestorePayload.sessionId = targetDoc.sessionId;
    firestorePayload.sessionName = targetDoc.sessionName;
    firestorePayload.studentId = targetDoc.studentId;
    firestorePayload.studentName = targetDoc.studentName;
    firestorePayload.studentNim = targetDoc.studentNim;
    firestorePayload.studentClass = targetDoc.studentClass;
    firestorePayload.alasan = targetDoc.alasan;
    firestorePayload.aiClassification = targetDoc.aiClassification;
    firestorePayload.createdAt = targetDoc.createdAt;
    if (targetDoc.lampiranUrl) {
      firestorePayload.lampiranUrl = targetDoc.lampiranUrl;
    }
    if (targetDoc.lampiranId) {
      firestorePayload.lampiranId = targetDoc.lampiranId;
    }
    if (targetDoc.lampiranName) {
      firestorePayload.lampiranName = targetDoc.lampiranName;
    }
    if (targetDoc.lampiranMimeType) {
      firestorePayload.lampiranMimeType = targetDoc.lampiranMimeType;
    }
    if (typeof targetDoc.lampiranSizeBytes === 'number' && targetDoc.lampiranSizeBytes > 0) {
      firestorePayload.lampiranSizeBytes = targetDoc.lampiranSizeBytes;
    }
  }

  if (decision === 'disetujui') {
    if (!targetDoc?.sessionId || !targetDoc?.studentId) {
      throw new Error('Data pengajuan izin tidak lengkap untuk membuat catatan izin.');
    }

    const attendanceId = `${targetDoc.sessionId}_${targetDoc.studentId}`;
    const attendanceRef = doc(db, 'attendances', attendanceId);
    const normalizedClass = targetDoc.studentClass.includes('B') ? 'B' : 'A';
    let sessionLabId: string | undefined;
    let sessionCourseId: string | undefined;
    try {
      const sessionSnap = await getDoc(doc(db, 'sessions', targetDoc.sessionId));
      if (sessionSnap.exists()) {
        const sData = sessionSnap.data() as Record<string, unknown>;
        if (typeof sData.labId === 'string' && sData.labId) sessionLabId = sData.labId;
        if (typeof sData.courseId === 'string' && sData.courseId) sessionCourseId = sData.courseId;
      }
    } catch {
      // Abaikan bila offline
    }

    await runTransaction(db, async (tx) => {
      const attSnap = await tx.get(attendanceRef);
      if (attSnap.exists()) {
        const existingStatus = attSnap.data()?.attendanceStatus;
        if (existingStatus === 'izin') {
          throw new Error('Mahasiswa ini sudah tercatat izin pada sesi praktikum ini.');
        }
        throw new Error(
          'Tidak dapat menyetujui izin karena mahasiswa sudah tercatat hadir atau terlambat pada sesi ini.'
        );
      }

      const approvedTimeLabel = `${new Date(now).toLocaleDateString('id-ID', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Asia/Jakarta',
      })} WIB`;

      tx.set(docRef, firestorePayload, { merge: true });
      tx.set(attendanceRef, {
        id: attendanceId,
        sessionId: targetDoc.sessionId,
        ...(sessionLabId ? { labId: sessionLabId } : {}),
        ...(sessionCourseId ? { courseId: sessionCourseId } : {}),
        studentId: targetDoc.studentId,
        studentName: targetDoc.studentName || 'Praktikan',
        studentNim: targetDoc.studentNim || '-',
        studentClass: normalizedClass,
        waktuKehadiran: approvedTimeLabel,
        timestamp: Date.now(),
        verifiedByCode: false,
        verifiedByLocation: false,
        verificationMethod: 'leave-approved',
        attendanceStatus: 'izin',
        excusedByLeaveId: requestId,
        checkedInAt: serverTimestamp(),
      });
    });
  } else {
    await setDoc(docRef, firestorePayload, { merge: true });
  }

  if (targetIndex >= 0 && targetDoc) {
    inMemoryStore[targetIndex] = {
      ...targetDoc,
      status: decision,
      reviewNotes: notes?.trim() || '',
      reviewedBy: reviewerUid || '',
      reviewerName: reviewerName || '',
      reviewedAt: now,
      updatedAt: now,
    };
    notifyLocalListeners();
  }

  if (targetDoc?.studentId) {
    void notifyLeaveDecision(
      {
        id: requestId,
        studentId: targetDoc.studentId,
        sessionName: targetDoc.sessionName,
        reviewNotes: notes,
      },
      decision,
      notes
    ).catch((error) => console.warn('Gagal menyiapkan notifikasi keputusan izin:', error));
  }

  return true;
}

/**
 * 5. Memeriksa apakah praktikan sudah pernah mengajukan izin untuk sesi ini
 */
export async function checkExistingLeaveRequest(
  sessionId: string,
  studentId: string
): Promise<boolean> {
  const status = await getExistingLeaveRequestStatus(sessionId, studentId);
  return status !== null;
}

/**
 * Mengambil status pengajuan izin terakhir praktikan untuk sesi tertentu (`null` jika belum ada).
 */
export async function getExistingLeaveRequestStatus(
  sessionId: string,
  studentId: string
): Promise<LeaveStatus | null> {
  const localMatch = inMemoryStore.find(
    (r) => r.sessionId === sessionId && r.studentId === studentId
  );
  if (localMatch) return localMatch.status;

  try {
    const colRef = collection(db, 'leave_requests');
    const q = query(
      colRef,
      where('sessionId', '==', sessionId),
      where('studentId', '==', studentId)
    );
    const snap = await getDocs(q);
    if (snap.empty) return null;
    const rawStatus = snap.docs[0]?.data()?.status;
    if (rawStatus === 'disetujui' || rawStatus === 'ditolak' || rawStatus === 'menunggu') {
      return rawStatus;
    }
    return 'menunggu';
  } catch {
    return null;
  }
}

/**
 * 6. Mengambil daftar permohonan izin yang disetujui untuk sesi tertentu
 *    (Digunakan untuk sinkronisasi rekap kelas asisten — FR-P2-06.3)
 */
export function getApprovedLeaveForSession(
  sessionId: string,
  studentId: string,
  studentNim?: string
): LeaveRequestDocument | undefined {
  return inMemoryStore.find(
    (r) =>
      r.sessionId === sessionId &&
      (r.studentId === studentId || (studentNim && r.studentNim === studentNim)) &&
      r.status === 'disetujui'
  );
}
