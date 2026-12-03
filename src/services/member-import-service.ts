import {
  arrayUnion,
  collection,
  deleteField,
  doc,
  getDocs,
  query,
  where,
  writeBatch,
} from 'firebase/firestore';

import { IMPORT_BATCH_SIZE } from '@/constants/praktikum-config';
import { db } from '@/lib/firebase';
import { IMPORT_BATCHES_COLLECTION } from '@/services/lab-import-service';
import {
  buildAsprakMemberId,
  buildPraktikanMemberId,
  LAB_MEMBERS_COLLECTION,
  LAB_TRANSFERS_COLLECTION,
  provisionMemberAuthAccount,
  USERS_COLLECTION,
} from '@/services/lab-member-service';
import type {
  CourseDocument,
  ImportBatchDocument,
  ImportRowItem,
  LabLocationDocument,
  LabMemberDocument,
  LabTransferDocument,
} from '@/types/praktikum';
import {
  isTruncatedScientificNim,
  normalizeEmailLower,
  normalizeKodeLab,
  normalizeNim,
} from '@/utils/format';

export interface PraktikanImportDraftData {
  nim: string;
  nama: string;
  email: string;
  password: string;
  kelas: string;
  kodeLab: string;
}

export interface AsprakImportDraftData {
  nama: string;
  email: string;
  password: string;
  kelas: string;
  nim: string;
  kodeLab: string;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const NIM_IMPORT_REGEX = /^\d{14}$/;
const MIN_PASSWORD_LENGTH = 6;

function parsePraktikanKelasInput(raw: string): string {
  const cleaned = raw.trim().toUpperCase().replace(/^KELAS\s+/i, '');
  if (!cleaned) return '';
  if (cleaned === 'A' || cleaned === 'B') return cleaned;
  return raw.trim();
}

function parseAsprakKelasInput(raw: string): string {
  const cleaned = raw.trim().toUpperCase().replace(/^KELAS\s+/i, '');
  if (!cleaned || cleaned === 'ALL' || cleaned === 'SEMUA' || cleaned === 'SEMUA KELAS' || cleaned === '-') {
    return 'all';
  }
  if (cleaned === 'A' || cleaned === 'B') return cleaned;
  return raw.trim();
}

export function createEmptyPraktikanDraftRow(
  defaultKodeLab = '',
  defaultKelas: 'A' | 'B' = 'A'
): PraktikanImportDraftData {
  return { nim: '', nama: '', email: '', password: '', kelas: defaultKelas, kodeLab: defaultKodeLab };
}

export function createEmptyAsprakDraftRow(defaultKodeLab = ''): AsprakImportDraftData {
  return { nama: '', email: '', password: '', kelas: 'all', nim: '', kodeLab: defaultKodeLab };
}

function pickFirstField(raw: Record<string, string>, keys: string[]): string {
  for (const k of keys) {
    const val = raw[k];
    if (typeof val === 'string' && val.trim()) {
      return val.trim();
    }
  }
  return '';
}

const PASSWORD_KEYS = ['password', 'kata_sandi', 'kata_sandi_login', 'sandi', 'pass'];
const EMAIL_KEYS = ['email', 'email_mahasiswa', 'email_praktikan', 'email_asprak', 'email_asisten', 'e_mail', 'mail'];
const NIM_KEYS = ['nim', 'nim_mahasiswa', 'nim_praktikan', 'nim_asprak', 'no_induk', 'nomor_induk'];
const LAB_KEYS = ['kode_lab', 'kode', 'lab', 'laboratorium', 'laboratorium_tujuan', 'laboratorium_diampu'];

export function parsePraktikanSpreadsheetRows(
  rows: Record<string, string>[]
): { raw: Record<string, string>; data: PraktikanImportDraftData }[] {
  return rows.map((raw) => ({
    raw,
    data: {
      nim: normalizeNim(pickFirstField(raw, NIM_KEYS)),
      nama: pickFirstField(raw, [
        'nama',
        'nama_lengkap',
        'nama_mahasiswa',
        'nama_praktikan',
        'nama_anggota',
        'nama_user',
        'full_name',
        'fullname',
        'name',
        'mahasiswa',
        'praktikan',
      ]),
      email: normalizeEmailLower(pickFirstField(raw, EMAIL_KEYS)),
      password: pickFirstField(raw, PASSWORD_KEYS),
      kelas: parsePraktikanKelasInput(pickFirstField(raw, ['kelas', 'kelas_praktikum'])),
      kodeLab: pickFirstField(raw, LAB_KEYS).toUpperCase(),
    },
  }));
}

export function parseAsprakSpreadsheetRows(
  rows: Record<string, string>[]
): { raw: Record<string, string>; data: AsprakImportDraftData }[] {
  return rows.map((raw) => ({
    raw,
    data: {
      nama: pickFirstField(raw, [
        'nama',
        'nama_lengkap',
        'nama_asprak',
        'nama_asisten',
        'nama_anggota',
        'nama_user',
        'full_name',
        'fullname',
        'name',
        'asprak',
        'asisten',
      ]),
      email: normalizeEmailLower(pickFirstField(raw, EMAIL_KEYS)),
      password: pickFirstField(raw, PASSWORD_KEYS),
      kelas: parseAsprakKelasInput(pickFirstField(raw, ['kelas', 'kelas_diampu'])),
      nim: normalizeNim(pickFirstField(raw, NIM_KEYS)),
      kodeLab: pickFirstField(raw, LAB_KEYS).toUpperCase(),
    },
  }));
}

function resolveLabFromRow(
  kodeLab: string,
  targetLab: LabLocationDocument | null,
  courseLabs: LabLocationDocument[]
): { lab: LabLocationDocument | null; error?: string } {
  const cleanCode = kodeLab.trim();
  if (!cleanCode) {
    return { lab: targetLab };
  }
  const normalized = normalizeKodeLab(cleanCode);
  const matched = courseLabs.find(
    (l) =>
      normalizeKodeLab(l.kode) === normalized ||
      l.nama.trim().toLowerCase() === cleanCode.toLowerCase()
  );
  if (!matched) {
    return {
      lab: null,
      error: `Kode lab "${cleanCode}" tidak ditemukan pada mata kuliah terpilih.`,
    };
  }
  return { lab: matched };
}

function resolveLabsFromRow(
  kodeLab: string,
  targetLab: LabLocationDocument | null,
  courseLabs: LabLocationDocument[]
): { labs: LabLocationDocument[]; error?: string } {
  const tokens = kodeLab
    .split(/[,;]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  if (tokens.length === 0) {
    return { labs: targetLab ? [targetLab] : [] };
  }

  const resolved: LabLocationDocument[] = [];
  const seenIds = new Set<string>();

  for (const token of tokens) {
    const { lab, error } = resolveLabFromRow(token, null, courseLabs);
    if (error || !lab) {
      return { labs: [], error: error || `Kode lab "${token}" tidak valid.` };
    }
    if (!seenIds.has(lab.id)) {
      seenIds.add(lab.id);
      resolved.push(lab);
    }
  }

  return { labs: resolved };
}

function validateNimText(nim: string, isRequired: boolean): string | null {
  if (!nim) {
    return isRequired ? null : null;
  }
  if (isTruncatedScientificNim(nim)) {
    return `NIM terbaca notasi ilmiah (${nim}) dan digit terakhir terpotong Excel. Format kolom NIM sebagai Text atau pakai file .XLSX.`;
  }
  if (!NIM_IMPORT_REGEX.test(nim)) {
    return isRequired
      ? 'NIM harus berupa 14 digit angka.'
      : 'NIM opsional harus berupa 14 digit angka bila diisi.';
  }
  return null;
}

export function validatePraktikanImportRows(
  items: ImportRowItem<PraktikanImportDraftData>[],
  context: {
    targetLab: LabLocationDocument | null;
    courseLabs: LabLocationDocument[];
    existingMembers: LabMemberDocument[];
  }
): ImportRowItem<PraktikanImportDraftData>[] {
  const labNameById = new Map(context.courseLabs.map((l) => [l.id, l.nama]));
  const existingPraktikanByNim = new Map<string, LabMemberDocument>();
  for (const m of context.existingMembers) {
    if (m.role === 'praktikan' && m.status === 'active' && m.nim) {
      existingPraktikanByNim.set(normalizeNim(m.nim), m);
    }
  }

  const seenNimInFile = new Map<string, number>();

  return items.map((item) => {
    const d = item.data;
    const missingFields: string[] = [];
    const errors: string[] = [];
    const warnings: string[] = [];

    const nim = normalizeNim(d.nim);
    const email = normalizeEmailLower(d.email);
    const nama = d.nama.trim();
    const password = d.password.trim();
    const kelas = parsePraktikanKelasInput(d.kelas);

    if (!nim) missingFields.push('nim');
    if (!nama) missingFields.push('nama');
    if (!email) missingFields.push('email');
    if (!kelas) missingFields.push('kelas');

    const { lab: resolvedLab, error: labError } = resolveLabFromRow(
      d.kodeLab,
      context.targetLab,
      context.courseLabs
    );
    if (labError) errors.push(labError);
    else if (!resolvedLab) missingFields.push('kodeLab');

    const nimErr = validateNimText(nim, true);
    if (nimErr) errors.push(nimErr);
    if (nama && nama.length < 2) errors.push('Nama minimal 2 karakter.');
    if (email && !EMAIL_REGEX.test(email)) errors.push('Format email tidak valid.');
    if (kelas && kelas !== 'A' && kelas !== 'B') {
      errors.push('Kelas praktikan harus A atau B.');
    }
    if (password && password.length < MIN_PASSWORD_LENGTH) {
      errors.push(`Kata sandi minimal ${MIN_PASSWORD_LENGTH} karakter agar bisa digunakan untuk login.`);
    }

    let isDuplicate = false;
    let conflictInfo = item.conflictInfo;

    if (nim && !nimErr) {
      const firstRow = seenNimInFile.get(nim);
      if (firstRow !== undefined) {
        isDuplicate = true;
        errors.push(`NIM ${nim} ganda dengan Baris #${firstRow} dalam berkas ini.`);
      } else {
        seenNimInFile.set(nim, item.rowNumber);
        const existing = existingPraktikanByNim.get(nim);
        if (existing && resolvedLab) {
          if (existing.labId === resolvedLab.id) {
            isDuplicate = true;
            errors.push(`NIM ${nim} sudah terdaftar aktif di ${resolvedLab.nama}.`);
          } else {
            const existingLabNama = labNameById.get(existing.labId) ?? existing.labId;
            const resolveTransfer = Boolean(item.conflictInfo?.resolveTransfer);
            conflictInfo = {
              existingMemberId: existing.id,
              existingLabId: existing.labId,
              existingLabNama,
              resolveTransfer,
            };
            warnings.push(
              `Konflik lintas lab: terdaftar di ${existingLabNama}. Default ditolak; aktifkan "Pindahkan ke lab ini" untuk memindahkan ke ${resolvedLab.nama}.`
            );
          }
        } else {
          conflictInfo = undefined;
        }
      }
    } else {
      conflictInfo = undefined;
    }

    let status = item.status;
    if (isDuplicate) status = 'duplicate';
    else if (errors.length > 0) status = 'error';
    else if (missingFields.length > 0) status = 'needs_input';
    else if (conflictInfo) status = 'conflict';
    else status = 'valid';

    const acceptable =
      status === 'valid' || (status === 'conflict' && Boolean(conflictInfo?.resolveTransfer));

    return {
      ...item,
      status,
      missingFields,
      errors,
      warnings,
      conflictInfo,
      decision: acceptable
        ? item.decision === 'denied'
          ? 'denied'
          : 'accepted'
        : 'denied',
    };
  });
}

export function validateAsprakImportRows(
  items: ImportRowItem<AsprakImportDraftData>[],
  context: {
    targetLab: LabLocationDocument | null;
    courseLabs: LabLocationDocument[];
    existingMembers: LabMemberDocument[];
  }
): ImportRowItem<AsprakImportDraftData>[] {
  const labNameById = new Map(context.courseLabs.map((l) => [l.id, l.nama]));
  const existingAsprakByEmail = new Map<string, LabMemberDocument[]>();
  for (const m of context.existingMembers) {
    if (m.role === 'asprak' && m.status === 'active') {
      const arr = existingAsprakByEmail.get(m.emailLower) ?? [];
      arr.push(m);
      existingAsprakByEmail.set(m.emailLower, arr);
    }
  }

  const seenEmailLabInFile = new Map<string, number>();

  return items.map((item) => {
    const d = item.data;
    const missingFields: string[] = [];
    const errors: string[] = [];
    const warnings: string[] = [];

    const nama = d.nama.trim();
    const email = normalizeEmailLower(d.email);
    const nim = normalizeNim(d.nim);
    const password = d.password.trim();
    const kelas = parseAsprakKelasInput(d.kelas);

    if (!nama) missingFields.push('nama');
    if (!email) missingFields.push('email');

    const { labs: resolvedLabs, error: labError } = resolveLabsFromRow(
      d.kodeLab,
      context.targetLab,
      context.courseLabs
    );
    if (labError) errors.push(labError);
    else if (resolvedLabs.length === 0) missingFields.push('kodeLab');

    if (nama && nama.length < 2) errors.push('Nama minimal 2 karakter.');
    if (email && !EMAIL_REGEX.test(email)) errors.push('Format email tidak valid.');
    if (kelas !== 'all' && kelas !== 'A' && kelas !== 'B') {
      errors.push('Kelas asprak harus A, B, atau kosong/Semua.');
    }
    if (password && password.length < MIN_PASSWORD_LENGTH) {
      errors.push(`Kata sandi minimal ${MIN_PASSWORD_LENGTH} karakter agar bisa digunakan untuk login.`);
    }

    const nimErr = validateNimText(nim, false);
    if (nimErr) errors.push(nimErr);

    let isDuplicate = false;
    if (email && resolvedLabs.length > 0) {
      for (const lab of resolvedLabs) {
        const composite = `${email}::${lab.id}`;
        const firstRow = seenEmailLabInFile.get(composite);
        if (firstRow !== undefined) {
          isDuplicate = true;
          errors.push(`Email ${email} duplikat untuk ${lab.nama} (Baris #${firstRow}).`);
        } else {
          seenEmailLabInFile.set(composite, item.rowNumber);
          const existingEntries = existingAsprakByEmail.get(email) ?? [];
          const sameLab = existingEntries.find((e) => e.labId === lab.id);
          if (sameLab) {
            isDuplicate = true;
            errors.push(`Asprak ${email} sudah terdaftar aktif di ${lab.nama}.`);
          } else if (existingEntries.length > 0) {
            const otherNames = existingEntries
              .map((e) => labNameById.get(e.labId) ?? e.labId)
              .join(', ');
            warnings.push(
              `Informasi: Asprak ini juga mengampu lab lain (${otherNames}). Multi-lab diperbolehkan.`
            );
          }
        }
      }
    }

    let status = item.status;
    if (isDuplicate) status = 'duplicate';
    else if (errors.length > 0) status = 'error';
    else if (missingFields.length > 0) status = 'needs_input';
    else status = 'valid';

    return {
      ...item,
      status,
      missingFields,
      errors,
      warnings,
      conflictInfo: undefined,
      decision:
        status === 'valid'
          ? item.decision === 'denied'
            ? 'denied'
            : 'accepted'
          : 'denied',
    };
  });
}

async function lookupUidsByEmails(emails: string[]): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  const unique = Array.from(new Set(emails.map(normalizeEmailLower).filter(Boolean)));
  const CHUNK_IN = 25;

  for (let i = 0; i < unique.length; i += CHUNK_IN) {
    const slice = unique.slice(i, i + CHUNK_IN);
    try {
      const snap = await getDocs(
        query(collection(db, USERS_COLLECTION), where('email', 'in', slice))
      );
      for (const d of snap.docs) {
        const data = d.data() as { email?: string; emailLower?: string };
        const key = normalizeEmailLower(data.emailLower ?? data.email ?? '');
        if (key) result.set(key, d.id);
      }
    } catch {
      // Non-fatal: uid tetap null & ditautkan otomatis saat login pertama
    }
  }
  return result;
}

export async function commitPraktikanImportBatch(params: {
  rows: ImportRowItem<PraktikanImportDraftData>[];
  course: CourseDocument;
  targetLab: LabLocationDocument | null;
  courseLabs: LabLocationDocument[];
  actorUid: string;
  fileName?: string | null;
}): Promise<{
  savedRowNumbers: Set<number>;
  failedRowNumbers: Set<number>;
  errorByRow: Map<number, string>;
  batchId: string;
}> {
  const acceptedRows = params.rows.filter(
    (r) =>
      r.decision === 'accepted' &&
      (r.status === 'valid' || (r.status === 'conflict' && r.conflictInfo?.resolveTransfer))
  );
  if (acceptedRows.length === 0) {
    throw new Error('Tidak ada baris praktikan yang diterima dan valid untuk disimpan.');
  }

  const emailToUid = await lookupUidsByEmails(acceptedRows.map((r) => r.data.email));
  const now = new Date().toISOString();
  const batchRef = doc(collection(db, IMPORT_BATCHES_COLLECTION));
  const savedRowNumbers = new Set<number>();
  const failedRowNumbers = new Set<number>();
  const errorByRow = new Map<number, string>();

  for (let i = 0; i < acceptedRows.length; i += IMPORT_BATCH_SIZE) {
    const chunk = acceptedRows.slice(i, i + IMPORT_BATCH_SIZE);
    const batch = writeBatch(db);
    const stagedRows: ImportRowItem<PraktikanImportDraftData>[] = [];

    for (const row of chunk) {
      const { lab } = resolveLabFromRow(row.data.kodeLab, params.targetLab, params.courseLabs);
      if (!lab) {
        failedRowNumbers.add(row.rowNumber);
        errorByRow.set(row.rowNumber, 'Lab tujuan tidak valid.');
        continue;
      }

      const nim = normalizeNim(row.data.nim);
      const emailLower = normalizeEmailLower(row.data.email);
      const password = row.data.password.trim();
      const kelasParsed = parsePraktikanKelasInput(row.data.kelas);
      const kelasValue: 'A' | 'B' = kelasParsed === 'B' ? 'B' : 'A';
      const memberId = buildPraktikanMemberId(params.course.id, nim);

      let matchedUid = emailToUid.get(emailLower) ?? null;
      let newlyProvisioned = false;

      if (password) {
        try {
          matchedUid = await provisionMemberAuthAccount({
            email: emailLower,
            password,
            nama: row.data.nama.trim(),
            role: 'praktikan',
            nim,
            kelas: kelasValue,
            labId: lab.id,
          });
          emailToUid.set(emailLower, matchedUid);
          newlyProvisioned = true;
        } catch (err) {
          failedRowNumbers.add(row.rowNumber);
          errorByRow.set(
            row.rowNumber,
            err instanceof Error ? err.message : 'Gagal membuat akun login praktikan.'
          );
          continue;
        }
      }

      const memberDoc: LabMemberDocument = {
        id: memberId,
        courseId: params.course.id,
        labId: lab.id,
        role: 'praktikan',
        nim,
        kelas: kelasValue,
        nama: row.data.nama.trim(),
        email: emailLower,
        emailLower,
        uid: matchedUid,
        status: 'active',
        importBatchId: batchRef.id,
        createdBy: params.actorUid,
        createdAt: now,
        updatedAt: now,
      };

      batch.set(doc(db, LAB_MEMBERS_COLLECTION, memberId), memberDoc, { merge: true });

      if (matchedUid && !newlyProvisioned) {
        batch.update(doc(db, USERS_COLLECTION, matchedUid), {
          labId: lab.id,
          kelas: kelasValue,
          nim,
          updatedAt: now,
        });
      }

      if (row.conflictInfo?.resolveTransfer && row.conflictInfo.existingLabId !== lab.id) {
        const transferRef = doc(collection(db, LAB_TRANSFERS_COLLECTION));
        const transferLog: LabTransferDocument = {
          id: transferRef.id,
          memberId,
          role: 'praktikan',
          fromLabId: row.conflictInfo.existingLabId,
          toLabId: lab.id,
          courseId: params.course.id,
          movedBy: params.actorUid,
          reason: 'Pemindahan otomatis melalui impor praktikan',
          createdAt: now,
        };
        batch.set(transferRef, transferLog);
      }

      stagedRows.push(row);
    }

    if (stagedRows.length > 0) {
      try {
        await batch.commit();
        stagedRows.forEach((r) => {
          savedRowNumbers.add(r.rowNumber);
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Gagal menyimpan batch praktikan.';
        stagedRows.forEach((r) => {
          failedRowNumbers.add(r.rowNumber);
          errorByRow.set(r.rowNumber, msg);
        });
      }
    }
  }

  try {
    const logDoc: ImportBatchDocument = {
      id: batchRef.id,
      type: 'praktikan',
      courseId: params.course.id,
      ...(params.targetLab ? { targetLabId: params.targetLab.id } : {}),
      ...(params.fileName ? { fileName: params.fileName } : {}),
      totalRows: params.rows.length,
      acceptedRows: acceptedRows.length,
      deniedRows: params.rows.length - acceptedRows.length,
      savedRows: savedRowNumbers.size,
      failedRows: failedRowNumbers.size,
      createdBy: params.actorUid,
      createdAt: now,
    };
    const logBatch = writeBatch(db);
    logBatch.set(batchRef, logDoc);
    await logBatch.commit();
  } catch {
    // non-fatal
  }

  return { savedRowNumbers, failedRowNumbers, errorByRow, batchId: batchRef.id };
}

export async function commitAsprakImportBatch(params: {
  rows: ImportRowItem<AsprakImportDraftData>[];
  course: CourseDocument;
  targetLab: LabLocationDocument | null;
  courseLabs: LabLocationDocument[];
  actorUid: string;
  fileName?: string | null;
}): Promise<{
  savedRowNumbers: Set<number>;
  failedRowNumbers: Set<number>;
  errorByRow: Map<number, string>;
  batchId: string;
}> {
  const acceptedRows = params.rows.filter(
    (r) => r.decision === 'accepted' && r.status === 'valid'
  );
  if (acceptedRows.length === 0) {
    throw new Error('Tidak ada baris asprak yang diterima dan valid untuk disimpan.');
  }

  const emailToUid = await lookupUidsByEmails(acceptedRows.map((r) => r.data.email));
  const provisionedThisRun = new Set<string>();
  const now = new Date().toISOString();
  const batchRef = doc(collection(db, IMPORT_BATCHES_COLLECTION));
  const savedRowNumbers = new Set<number>();
  const failedRowNumbers = new Set<number>();
  const errorByRow = new Map<number, string>();

  for (let i = 0; i < acceptedRows.length; i += IMPORT_BATCH_SIZE) {
    const chunk = acceptedRows.slice(i, i + IMPORT_BATCH_SIZE);
    const batch = writeBatch(db);
    const stagedRows: ImportRowItem<AsprakImportDraftData>[] = [];

    for (const row of chunk) {
      const { labs } = resolveLabsFromRow(row.data.kodeLab, params.targetLab, params.courseLabs);
      if (labs.length === 0) {
        failedRowNumbers.add(row.rowNumber);
        errorByRow.set(row.rowNumber, 'Lab tujuan tidak valid.');
        continue;
      }

      const emailLower = normalizeEmailLower(row.data.email);
      const nim = normalizeNim(row.data.nim);
      const password = row.data.password.trim();
      const kelasParsed = parseAsprakKelasInput(row.data.kelas);
      const kelasValue: 'A' | 'B' | null =
        kelasParsed === 'A' || kelasParsed === 'B' ? kelasParsed : null;

      let matchedUid = emailToUid.get(emailLower) ?? null;
      let justProvisionedNow = false;

      if (password && !provisionedThisRun.has(emailLower)) {
        try {
          matchedUid = await provisionMemberAuthAccount({
            email: emailLower,
            password,
            nama: row.data.nama.trim(),
            role: 'asprak',
            nim: nim || undefined,
            kelas: kelasValue,
            labIds: labs.map((l) => l.id),
          });
          emailToUid.set(emailLower, matchedUid);
          provisionedThisRun.add(emailLower);
          justProvisionedNow = true;
        } catch (err) {
          failedRowNumbers.add(row.rowNumber);
          errorByRow.set(
            row.rowNumber,
            err instanceof Error ? err.message : 'Gagal membuat akun login asprak.'
          );
          continue;
        }
      }

      for (const lab of labs) {
        const memberId = buildAsprakMemberId(lab.id, emailLower);
        const memberDoc: LabMemberDocument = {
          id: memberId,
          courseId: params.course.id,
          labId: lab.id,
          role: 'asprak',
          ...(nim ? { nim } : {}),
          ...(kelasValue ? { kelas: kelasValue } : {}),
          nama: row.data.nama.trim(),
          email: emailLower,
          emailLower,
          uid: matchedUid,
          status: 'active',
          importBatchId: batchRef.id,
          createdBy: params.actorUid,
          createdAt: now,
          updatedAt: now,
        };
        batch.set(doc(db, LAB_MEMBERS_COLLECTION, memberId), memberDoc, { merge: true });
      }

      if (matchedUid && !justProvisionedNow) {
        batch.update(doc(db, USERS_COLLECTION, matchedUid), {
          labIds: arrayUnion(...labs.map((l) => l.id)),
          kelas: kelasValue ?? deleteField(),
          ...(nim ? { nim } : {}),
          updatedAt: now,
        });
      }

      stagedRows.push(row);
    }

    if (stagedRows.length > 0) {
      try {
        await batch.commit();
        stagedRows.forEach((r) => {
          savedRowNumbers.add(r.rowNumber);
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Gagal menyimpan batch asprak.';
        stagedRows.forEach((r) => {
          failedRowNumbers.add(r.rowNumber);
          errorByRow.set(r.rowNumber, msg);
        });
      }
    }
  }

  try {
    const logDoc: ImportBatchDocument = {
      id: batchRef.id,
      type: 'asprak',
      courseId: params.course.id,
      ...(params.targetLab ? { targetLabId: params.targetLab.id } : {}),
      ...(params.fileName ? { fileName: params.fileName } : {}),
      totalRows: params.rows.length,
      acceptedRows: acceptedRows.length,
      deniedRows: params.rows.length - acceptedRows.length,
      savedRows: savedRowNumbers.size,
      failedRows: failedRowNumbers.size,
      createdBy: params.actorUid,
      createdAt: now,
    };
    const logBatch = writeBatch(db);
    logBatch.set(batchRef, logDoc);
    await logBatch.commit();
  } catch {
    // non-fatal
  }

  return { savedRowNumbers, failedRowNumbers, errorByRow, batchId: batchRef.id };
}
