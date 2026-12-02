import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';

import { db } from '@/lib/firebase';
import { AttendanceDocument, SessionDocument } from '@/types/praktikum';
import { formatWibWithSeconds } from '@/utils/wib';

export interface ManualAttendanceInput {
  session: SessionDocument;
  studentId: string;
  studentName: string;
  studentNim: string;
  studentClass: 'A' | 'B';
  asprakUid: string;
  note: string;
}

function formatWibNow(): string {
  return formatWibWithSeconds(new Date());
}

/**
 * Mencatat presensi manual oleh Asprak bagi praktikan yang belum memiliki catatan presensi.
 * Menggunakan verificationMethod: 'manual-asprak', attendanceStatus: 'hadir', dan tidak pernah menerbitkan denda.
 */
export async function recordManualAttendance(
  input: ManualAttendanceInput
): Promise<AttendanceDocument> {
  const cleanNote = input.note.trim();
  if (cleanNote.length < 3) {
    throw new Error('Catatan alasan presensi manual wajib diisi minimal 3 karakter.');
  }
  if (!input.asprakUid.trim()) {
    throw new Error('Identitas Asprak tidak valid.');
  }

  const attendanceId = `${input.session.id}_${input.studentId}`;
  const attRef = doc(db, 'attendances', attendanceId);
  const existing = await getDoc(attRef);
  if (existing.exists()) {
    throw new Error(
      'Mahasiswa ini sudah memiliki catatan kehadiran atau izin pada sesi ini dan tidak dapat ditimpa.'
    );
  }

  const nowIso = new Date().toISOString();
  const timestamp = Date.now();
  const waktuKehadiran = formatWibNow();

  const firestoreDoc: Record<string, unknown> = {
    id: attendanceId,
    sessionId: input.session.id,
    ...(input.session.labId ? { labId: input.session.labId } : {}),
    ...(input.session.courseId ? { courseId: input.session.courseId } : {}),
    studentId: input.studentId,
    studentName: input.studentName,
    studentNim: input.studentNim,
    studentClass: input.studentClass,
    waktuKehadiran,
    timestamp,
    catatan: cleanNote,
    verifiedByCode: false,
    verifiedByLocation: false,
    verificationMethod: 'manual-asprak',
    attendanceStatus: 'hadir',
    checkedInAt: serverTimestamp(),
    manualEntry: {
      by: input.asprakUid,
      note: cleanNote,
      at: nowIso,
    },
  };

  await setDoc(attRef, firestoreDoc);

  return {
    id: attendanceId,
    sessionId: input.session.id,
    ...(input.session.labId ? { labId: input.session.labId } : {}),
    ...(input.session.courseId ? { courseId: input.session.courseId } : {}),
    studentId: input.studentId,
    studentName: input.studentName,
    studentNim: input.studentNim,
    studentClass: input.studentClass,
    waktuKehadiran,
    timestamp,
    catatan: cleanNote,
    verifiedByCode: false,
    verifiedByLocation: false,
    verificationMethod: 'manual-asprak',
    attendanceStatus: 'hadir',
    manualEntry: {
      by: input.asprakUid,
      note: cleanNote,
      at: nowIso,
    },
  };
}
