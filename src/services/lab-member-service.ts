import { getApps, initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  signOut,
  updateProfile,
} from 'firebase/auth';
import {
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  onSnapshot,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';

import { DEFAULT_COURSE_ID } from '@/constants/praktikum-config';
import { auth, db, firebaseConfig } from '@/lib/firebase';
import { buildFallbackDefaultLabs, getAllLabs } from '@/services/lab-service';
import type {
  LabLocationDocument,
  LabMemberDocument,
  LabMemberRole,
  LabTransferDocument,
  UserDocument,
} from '@/types/praktikum';
import { normalizeEmailLower, normalizeNim, sanitizeDocKey } from '@/utils/format';

export const LAB_MEMBERS_COLLECTION = 'lab_members';
export const LAB_TRANSFERS_COLLECTION = 'lab_transfers';
export const USERS_COLLECTION = 'users';

export function buildPraktikanMemberId(courseId: string, nim: string): string {
  return `${sanitizeDocKey(courseId)}_praktikan_${sanitizeDocKey(normalizeNim(nim))}`;
}

export function buildAsprakMemberId(labId: string, email: string): string {
  return `${sanitizeDocKey(labId)}_asprak_${sanitizeDocKey(normalizeEmailLower(email))}`;
}

/**
 * Menautkan dokumen `lab_members` yang memiliki `emailLower` sama dan `uid == null`
 * saat login pertama, lalu menyinkronkan `users.labId` (praktikan) atau `users.labIds` (asprak).
 * Kegagalan penautan bersifat non-fatal dan tidak menggagalkan proses login (FR-P1-01.3).
 */
export async function linkLabMembersOnLogin(params: {
  uid: string;
  email?: string | null;
  currentUserDoc?: UserDocument | null;
}): Promise<void> {
  const emailLower = normalizeEmailLower(params.email ?? '');
  if (!params.uid || !emailLower) {
    return;
  }

  try {
    const q = query(
      collection(db, LAB_MEMBERS_COLLECTION),
      where('emailLower', '==', emailLower),
      where('status', '==', 'active')
    );
    const snap = await getDocs(q);
    if (snap.empty) {
      if (
        params.currentUserDoc &&
        (params.currentUserDoc.peran === 'praktikan' ||
          params.currentUserDoc.peran === 'asprak' ||
          params.currentUserDoc.peran === 'asisten')
      ) {
        const anyForEmailSnap = await getDocs(
          query(
            collection(db, LAB_MEMBERS_COLLECTION),
            where('emailLower', '==', emailLower)
          )
        );
        if (anyForEmailSnap.empty) {
          await syncSelfRegisteredMemberToLabMembers({
            uid: params.uid,
            email: emailLower,
            nama: params.currentUserDoc.nama,
            role: params.currentUserDoc.peran === 'praktikan' ? 'praktikan' : 'asprak',
            nim: params.currentUserDoc.nim,
            kelas: params.currentUserDoc.kelas ?? null,
            labId: params.currentUserDoc.labId,
            labIds: params.currentUserDoc.labIds,
          });
        }
      }
      return;
    }

    const now = new Date().toISOString();
    const batch = writeBatch(db);
    let hasMemberUpdates = false;

    let praktikanLabId: string | undefined;
    let praktikanNim: string | undefined;
    let memberKelas: 'A' | 'B' | undefined;
    const asprakLabIds: string[] = [];

    for (const d of snap.docs) {
      const data = d.data() as LabMemberDocument;
      if (data.uid == null) {
        batch.update(d.ref, { uid: params.uid, updatedAt: now });
        hasMemberUpdates = true;
      }

      if (data.role === 'praktikan') {
        praktikanLabId = data.labId;
        if (data.nim) praktikanNim = data.nim;
        if (data.kelas === 'A' || data.kelas === 'B') memberKelas = data.kelas;
      } else if (data.role === 'asprak' && data.labId) {
        asprakLabIds.push(data.labId);
        if (data.kelas === 'A' || data.kelas === 'B') memberKelas = data.kelas;
      }
    }

    if (hasMemberUpdates) {
      await batch.commit();
    }

    const userRef = doc(db, USERS_COLLECTION, params.uid);
    const existingSnap = params.currentUserDoc ? null : await getDoc(userRef);
    const currentData =
      params.currentUserDoc ??
      (existingSnap?.exists() ? (existingSnap.data() as UserDocument) : null);

    if (!currentData) {
      return;
    }

    const userUpdates: Record<string, unknown> = {
      emailLower,
      updatedAt: now,
    };
    let needsUserUpdate = currentData.emailLower !== emailLower;

    if (praktikanLabId && currentData.labId !== praktikanLabId) {
      userUpdates.labId = praktikanLabId;
      needsUserUpdate = true;
    }
    if (praktikanNim && !currentData.nim) {
      userUpdates.nim = praktikanNim;
      needsUserUpdate = true;
    }
    if (asprakLabIds.length > 0) {
      const existingLabIds = new Set(currentData.labIds ?? []);
      if (asprakLabIds.some((id) => !existingLabIds.has(id))) {
        userUpdates.labIds = arrayUnion(...asprakLabIds);
        needsUserUpdate = true;
      }
    }
    if (memberKelas && currentData.kelas !== memberKelas) {
      userUpdates.kelas = memberKelas;
      needsUserUpdate = true;
    }

    if (needsUserUpdate) {
      await updateDoc(userRef, userUpdates);
    }
  } catch (error) {
    console.warn('Penautan lab_members saat login dilewati (non-fatal):', error);
  }
}

/**
 * Mendaftarkan akun baru (registrasi manual / Google Sign-In) ke koleksi `/lab_members`
 * agar muncul di dashboard Anggota Aslab dan dapat dikelola (ubah kelas, pindah role, hapus).
 */
export async function syncSelfRegisteredMemberToLabMembers(params: {
  uid: string;
  email?: string | null;
  nama: string;
  role: LabMemberRole;
  nim?: string;
  kelas?: 'A' | 'B' | null;
  labId?: string;
  labIds?: string[];
  courseId?: string;
}): Promise<void> {
  const emailLower = normalizeEmailLower(params.email ?? '');
  const cleanNama = params.nama.trim();
  const cleanNim = params.nim ? normalizeNim(params.nim) : undefined;
  if (!params.uid || !emailLower || cleanNama.length < 2) {
    return;
  }

  try {
    const [existingByEmail, existingByUid] = await Promise.all([
      getDocs(
        query(
          collection(db, LAB_MEMBERS_COLLECTION),
          where('emailLower', '==', emailLower)
        )
      ).catch(() => null),
      getDocs(
        query(
          collection(db, LAB_MEMBERS_COLLECTION),
          where('uid', '==', params.uid)
        )
      ).catch(() => null),
    ]);
    if (
      (existingByEmail && !existingByEmail.empty) ||
      (existingByUid && !existingByUid.empty)
    ) {
      return;
    }

    let allLabs: LabLocationDocument[] = [];
    try {
      allLabs = await getAllLabs();
    } catch {
      allLabs = [];
    }
    if (allLabs.length === 0) {
      allLabs = buildFallbackDefaultLabs().map((item) => ({
        ...item,
        updatedBy: params.uid,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }));
    }

    const now = new Date().toISOString();
    const labById = new Map(allLabs.map((l) => [l.id, l]));

    if (params.role === 'praktikan') {
      const targetLabId = params.labId?.trim() || allLabs[0]?.id || 'lab-komputasi-1';
      const labObj = labById.get(targetLabId);
      const courseId = params.courseId ?? labObj?.courseId ?? DEFAULT_COURSE_ID;
      const preferredId = cleanNim
        ? buildPraktikanMemberId(courseId, cleanNim)
        : `${sanitizeDocKey(courseId)}_praktikan_${params.uid}`;
      const fallbackUidId = `${sanitizeDocKey(courseId)}_praktikan_${params.uid}`;
      const buildPayload = (memberId: string): LabMemberDocument => ({
        id: memberId,
        courseId,
        labId: targetLabId,
        role: 'praktikan',
        ...(cleanNim ? { nim: cleanNim } : {}),
        kelas: params.kelas === 'B' ? 'B' : 'A',
        nama: cleanNama,
        email: emailLower,
        emailLower,
        uid: params.uid,
        status: 'active',
        createdBy: params.uid,
        createdAt: now,
        updatedAt: now,
      });

      try {
        await setDoc(doc(db, LAB_MEMBERS_COLLECTION, preferredId), buildPayload(preferredId));
      } catch {
        if (fallbackUidId !== preferredId) {
          await setDoc(
            doc(db, LAB_MEMBERS_COLLECTION, fallbackUidId),
            buildPayload(fallbackUidId)
          );
        }
      }
      return;
    }

    const chosenLabIds = Array.from(
      new Set((params.labIds ?? []).map((id) => id.trim()).filter(Boolean))
    );
    const targetLabIds =
      chosenLabIds.length > 0
        ? chosenLabIds
        : [params.labId?.trim() || allLabs[0]?.id || 'lab-komputasi-1'];

    for (const labId of targetLabIds) {
      const labObj = labById.get(labId);
      const courseId = params.courseId ?? labObj?.courseId ?? DEFAULT_COURSE_ID;
      const memberId = buildAsprakMemberId(labId, emailLower);
      const payload: LabMemberDocument = {
        id: memberId,
        courseId,
        labId,
        role: 'asprak',
        ...(cleanNim ? { nim: cleanNim } : {}),
        ...(params.kelas === 'A' || params.kelas === 'B' ? { kelas: params.kelas } : {}),
        nama: cleanNama,
        email: emailLower,
        emailLower,
        uid: params.uid,
        status: 'active',
        createdBy: params.uid,
        createdAt: now,
        updatedAt: now,
      };
      try {
        await setDoc(doc(db, LAB_MEMBERS_COLLECTION, memberId), payload);
      } catch {
        const uidMemberId = `${sanitizeDocKey(labId)}_asprak_${params.uid}`;
        await setDoc(doc(db, LAB_MEMBERS_COLLECTION, uidMemberId), {
          ...payload,
          id: uidMemberId,
        });
      }
    }
  } catch (error) {
    console.warn('Sinkronisasi registrasi mandiri ke /lab_members dilewati:', error);
  }
}

export function subscribeMembersByCourse(
  courseId: string,
  onData: (members: LabMemberDocument[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, LAB_MEMBERS_COLLECTION),
    where('courseId', '==', courseId),
    where('status', '==', 'active')
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((d) => ({
        ...(d.data() as LabMemberDocument),
        id: d.id,
      }));
      list.sort((a, b) => a.nama.localeCompare(b.nama));
      onData(list);
    },
    (error) => {
      if (onError) onError(error);
    }
  );
}

export function subscribeAllActiveMembers(
  onData: (members: LabMemberDocument[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, LAB_MEMBERS_COLLECTION),
    where('status', '==', 'active')
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((d) => ({
        ...(d.data() as LabMemberDocument),
        id: d.id,
      }));
      onData(list);
    },
    (error) => {
      if (onError) onError(error);
    }
  );
}

/**
 * Listener real-time praktikan aktif yang berada pada daftar lab tertentu (`labIds`).
 * Menggunakan `where('labId', 'in', chunk)` agar selaras dengan rule `teachesLab(labId)` bagi Asprak.
 */
export function subscribePraktikanMembersByLabIds(
  labIds: string[],
  onData: (members: LabMemberDocument[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const cleanLabIds = Array.from(new Set(labIds.map((id) => id.trim()).filter(Boolean)));
  if (cleanLabIds.length === 0) {
    onData([]);
    return () => {};
  }

  const chunks: string[][] = [];
  for (let i = 0; i < cleanLabIds.length; i += 30) {
    chunks.push(cleanLabIds.slice(i, i + 30));
  }

  const chunkResults = new Map<number, LabMemberDocument[]>();
  const emitMerged = () => {
    const byId = new Map<string, LabMemberDocument>();
    chunkResults.forEach((items) => {
      items.forEach((m) => byId.set(m.id, m));
    });
    const list = Array.from(byId.values()).sort((a, b) => a.nama.localeCompare(b.nama));
    onData(list);
  };

  const unsubscribes = chunks.map((chunk, idx) =>
    onSnapshot(
      query(collection(db, LAB_MEMBERS_COLLECTION), where('labId', 'in', chunk)),
      (snapshot) => {
        const items = snapshot.docs
          .map((d) => ({ ...(d.data() as LabMemberDocument), id: d.id }))
          .filter((m) => m.role === 'praktikan' && m.status !== 'removed');
        chunkResults.set(idx, items);
        emitMerged();
      },
      (error) => {
        chunkResults.set(idx, []);
        emitMerged();
        if (onError) onError(error);
      }
    )
  );

  return () => {
    unsubscribes.forEach((unsub) => unsub());
  };
}

export async function updateLabMemberProfile(
  memberId: string,
  updates: { nama: string; email: string; kelas?: 'A' | 'B' | null; uid?: string | null }
): Promise<void> {
  const cleanNama = updates.nama.trim();
  const cleanEmail = normalizeEmailLower(updates.email);
  if (cleanNama.length < 2) {
    throw new Error('Nama anggota wajib diisi minimal 2 karakter.');
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('Format email anggota tidak valid.');
  }

  const now = new Date().toISOString();
  await updateDoc(doc(db, LAB_MEMBERS_COLLECTION, memberId), {
    nama: cleanNama,
    email: cleanEmail,
    emailLower: cleanEmail,
    ...(updates.kelas !== undefined
      ? { kelas: updates.kelas ? updates.kelas : deleteField() }
      : {}),
    updatedAt: now,
  });

  if (updates.uid) {
    try {
      const siblingSnap = await getDocs(
        query(
          collection(db, LAB_MEMBERS_COLLECTION),
          where('uid', '==', updates.uid),
          where('status', '==', 'active')
        )
      );
      if (!siblingSnap.empty) {
        const batch = writeBatch(db);
        siblingSnap.docs.forEach((d) => {
          if (d.id === memberId) return;
          batch.update(d.ref, {
            nama: cleanNama,
            email: cleanEmail,
            emailLower: cleanEmail,
            ...(updates.kelas !== undefined
              ? { kelas: updates.kelas ? updates.kelas : deleteField() }
              : {}),
            updatedAt: now,
          });
        });
        await batch.commit();
      }
    } catch {
      // non-fatal
    }

    try {
      await updateDoc(doc(db, USERS_COLLECTION, updates.uid), {
        nama: cleanNama,
        emailLower: cleanEmail,
        ...(updates.kelas !== undefined
          ? { kelas: updates.kelas ? updates.kelas : deleteField() }
          : {}),
        updatedAt: now,
      });
    } catch {
      // non-fatal
    }
  }
}

export async function softRemoveLabMember(member: LabMemberDocument): Promise<void> {
  const emailLower = normalizeEmailLower(member.emailLower || member.email || '');
  const uidSet = new Set<string>();
  const nimSet = new Set<string>();
  if (member.uid) uidSet.add(member.uid);
  if (member.nim) nimSet.add(normalizeNim(member.nim));

  // Kumpulkan semua uid & nim terkait akun tersebut
  const memberIdsToDelete = new Set<string>([member.id]);
  if (emailLower) {
    try {
      const byEmailSnap = await getDocs(
        query(collection(db, LAB_MEMBERS_COLLECTION), where('emailLower', '==', emailLower))
      );
      byEmailSnap.docs.forEach((d) => {
        memberIdsToDelete.add(d.id);
        const data = d.data() as LabMemberDocument;
        if (data.uid) uidSet.add(data.uid);
        if (data.nim) nimSet.add(normalizeNim(data.nim));
      });
    } catch {
      // tetap lanjut
    }
  }
  if (member.uid) {
    try {
      const byUidSnap = await getDocs(
        query(collection(db, LAB_MEMBERS_COLLECTION), where('uid', '==', member.uid))
      );
      byUidSnap.docs.forEach((d) => {
        memberIdsToDelete.add(d.id);
        const data = d.data() as LabMemberDocument;
        if (data.nim) nimSet.add(normalizeNim(data.nim));
      });
    } catch {
      // abaikan
    }
  }

  if (emailLower) {
    try {
      const [uByEmail, uByEmailLower] = await Promise.all([
        getDocs(query(collection(db, USERS_COLLECTION), where('email', '==', emailLower))),
        getDocs(query(collection(db, USERS_COLLECTION), where('emailLower', '==', emailLower))),
      ]);
      [...uByEmail.docs, ...uByEmailLower.docs].forEach((d) => {
        const uData = d.data() as UserDocument;
        const peran = String(uData.peran ?? '').toLowerCase();
        if (peran !== 'aslab') {
          uidSet.add(d.id);
          if (uData.nim) nimSet.add(normalizeNim(uData.nim));
        }
      });
    } catch {
      // abaikan
    }
  }

  // Hapus semua histori presensi, izin, denda, pembayaran, dan notifikasi di Firestore
  const deleteByStudentField = async (
    colName: string,
    field: 'studentId' | 'studentNim' | 'targetUserId',
    value: string
  ) => {
    if (!value) return;
    try {
      const snap = await getDocs(query(collection(db, colName), where(field, '==', value)));
      await Promise.all(snap.docs.map((d) => deleteDoc(d.ref).catch(() => {})));
    } catch {
      // non-fatal, dituntaskan juga oleh backend
    }
  };

  for (const targetUid of uidSet) {
    await Promise.all([
      deleteByStudentField('attendances', 'studentId', targetUid),
      deleteByStudentField('leave_requests', 'studentId', targetUid),
      deleteByStudentField('fines', 'studentId', targetUid),
      deleteByStudentField('payments', 'studentId', targetUid),
      deleteByStudentField('notifications', 'targetUserId', targetUid),
    ]);
  }
  for (const targetNim of nimSet) {
    await Promise.all([
      deleteByStudentField('attendances', 'studentNim', targetNim),
      deleteByStudentField('attendances', 'studentId', targetNim),
      deleteByStudentField('leave_requests', 'studentNim', targetNim),
      deleteByStudentField('leave_requests', 'studentId', targetNim),
      deleteByStudentField('fines', 'studentNim', targetNim),
      deleteByStudentField('fines', 'studentId', targetNim),
      deleteByStudentField('payments', 'studentNim', targetNim),
    ]);
  }

  for (const id of memberIdsToDelete) {
    await deleteDoc(doc(db, LAB_MEMBERS_COLLECTION, id)).catch(() => {});
  }

  for (const targetUid of uidSet) {
    try {
      const userSnap = await getDoc(doc(db, USERS_COLLECTION, targetUid));
      if (userSnap.exists()) {
        const peran = String((userSnap.data() as UserDocument).peran ?? '').toLowerCase();
        if (peran === 'aslab') continue;
        await deleteDoc(doc(db, USERS_COLLECTION, targetUid));
      }
    } catch (error) {
      console.warn('Gagal menghapus dokumen /users:', error);
    }
  }

  // Panggil backend Admin SDK untuk menghapus akun dari Firebase Authentication + memastikan seluruh data bersih
  const apiBase = (process.env.EXPO_PUBLIC_PAYMENT_API_URL?.trim() || '').replace(/\/+$/, '');
  if (apiBase && auth.currentUser) {
    try {
      const idToken = await auth.currentUser.getIdToken();
      await fetch(`${apiBase}/api/admin/delete-user`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          uid: Array.from(uidSet)[0] || '',
          email: emailLower,
          nim: Array.from(nimSet)[0] || '',
        }),
      });
    } catch {
      // Non-fatal bila backend sedang tidak terjangkau
    }
  }
}

/**
 * Memindahkan satu atau banyak praktikan/asprak ke laboratorium lain pada mata kuliah yang sama.
 * Jadwal praktikum tidak dipindahkan (FR-P1-08.3). Mencatat audit ke `/lab_transfers`
 * dan menyinkronkan `users.labId` / `users.labIds`.
 */
export async function transferLabMembers(params: {
  members: LabMemberDocument[];
  targetLab: LabLocationDocument;
  reason?: string;
  movedBy: string;
}): Promise<number> {
  const { members, targetLab, reason, movedBy } = params;
  const eligible = members.filter(
    (m) => m.status === 'active' && m.labId !== targetLab.id
  );
  if (eligible.length === 0) {
    throw new Error('Pilih minimal satu anggota yang berada di lab berbeda dari lab tujuan.');
  }

  for (const m of eligible) {
    if (targetLab.courseId && m.courseId !== targetLab.courseId) {
      throw new Error(
        `Anggota ${m.nama} terdaftar pada mata kuliah berbeda sehingga tidak dapat dipindahkan ke ${targetLab.nama}.`
      );
    }
  }

  const now = new Date().toISOString();
  const CHUNK_LIMIT = 80;
  let transferredCount = 0;

  for (let i = 0; i < eligible.length; i += CHUNK_LIMIT) {
    const chunk = eligible.slice(i, i + CHUNK_LIMIT);
    const batch = writeBatch(db);

    for (const member of chunk) {
      const fromLabId = member.labId;
      let nextMemberId = member.id;

      if (member.role === 'asprak') {
        nextMemberId = buildAsprakMemberId(targetLab.id, member.emailLower);
        if (nextMemberId !== member.id) {
          batch.update(doc(db, LAB_MEMBERS_COLLECTION, member.id), {
            status: 'removed',
            updatedAt: now,
          });
          const nextDoc: LabMemberDocument = {
            ...member,
            id: nextMemberId,
            labId: targetLab.id,
            status: 'active',
            updatedAt: now,
          };
          batch.set(doc(db, LAB_MEMBERS_COLLECTION, nextMemberId), nextDoc, { merge: true });
        } else {
          batch.update(doc(db, LAB_MEMBERS_COLLECTION, member.id), {
            labId: targetLab.id,
            updatedAt: now,
          });
        }
      } else {
        batch.update(doc(db, LAB_MEMBERS_COLLECTION, member.id), {
          labId: targetLab.id,
          updatedAt: now,
        });
      }

      const transferRef = doc(collection(db, LAB_TRANSFERS_COLLECTION));
      const transferLog: LabTransferDocument = {
        id: transferRef.id,
        memberId: nextMemberId,
        role: member.role,
        fromLabId,
        toLabId: targetLab.id,
        courseId: member.courseId,
        movedBy,
        ...(reason?.trim() ? { reason: reason.trim() } : {}),
        createdAt: now,
      };
      batch.set(transferRef, transferLog);

      if (member.uid) {
        const userRef = doc(db, USERS_COLLECTION, member.uid);
        if (member.role === 'praktikan') {
          batch.update(userRef, {
            labId: targetLab.id,
            updatedAt: now,
          });
        } else {
          batch.update(userRef, {
            labIds: arrayUnion(targetLab.id),
            updatedAt: now,
          });
        }
      }

      transferredCount += 1;
    }

    await batch.commit();

    // Lepas labId asal dari users.labIds asprak pada operasi terpisah
    for (const member of chunk) {
      if (member.role === 'asprak' && member.uid && member.labId !== targetLab.id) {
        try {
          await updateDoc(doc(db, USERS_COLLECTION, member.uid), {
            labIds: arrayRemove(member.labId),
            updatedAt: now,
          });
        } catch (err) {
          console.warn('Gagal melepas labIds lama asprak:', err);
        }
      }
    }
  }

  return transferredCount;
}

export function subscribeRecentTransfers(
  courseId: string,
  onData: (transfers: LabTransferDocument[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, LAB_TRANSFERS_COLLECTION),
    where('courseId', '==', courseId)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) => ({
        ...(d.data() as LabTransferDocument),
        id: d.id,
      }));
      items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      onData(items.slice(0, 20));
    },
    (error) => {
      if (onError) onError(error);
    }
  );
}

export async function upsertSingleLabMember(params: {
  courseId: string;
  lab: LabLocationDocument;
  role: LabMemberRole;
  nama: string;
  email: string;
  nim?: string;
  kelas?: 'A' | 'B' | null;
  createdBy: string;
  knownUid?: string | null;
}): Promise<LabMemberDocument> {
  const cleanNama = params.nama.trim();
  const emailLower = normalizeEmailLower(params.email);
  const cleanNim = params.nim ? normalizeNim(params.nim) : undefined;

  if (cleanNama.length < 2) {
    throw new Error('Nama anggota wajib diisi minimal 2 karakter.');
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailLower)) {
    throw new Error('Format email tidak valid.');
  }
  if (params.role === 'praktikan' && (!cleanNim || !/^\d{14}$/.test(cleanNim))) {
    throw new Error('NIM praktikan wajib berupa 14 digit angka.');
  }

  let matchedUid: string | null = params.knownUid ?? null;
  if (!matchedUid) {
    try {
      const userSnap = await getDocs(
        query(collection(db, USERS_COLLECTION), where('email', '==', emailLower))
      );
      if (!userSnap.empty) {
        matchedUid = userSnap.docs[0].id;
      }
    } catch {
      matchedUid = null;
    }
  }

  const now = new Date().toISOString();
  const id =
    params.role === 'praktikan'
      ? buildPraktikanMemberId(params.courseId, cleanNim!)
      : buildAsprakMemberId(params.lab.id, emailLower);

  const payload: LabMemberDocument = {
    id,
    courseId: params.courseId,
    labId: params.lab.id,
    role: params.role,
    ...(cleanNim ? { nim: cleanNim } : {}),
    ...(params.kelas === 'A' || params.kelas === 'B' ? { kelas: params.kelas } : {}),
    nama: cleanNama,
    email: emailLower,
    emailLower,
    uid: matchedUid,
    status: 'active',
    createdBy: params.createdBy,
    createdAt: now,
    updatedAt: now,
  };

  await setDoc(doc(db, LAB_MEMBERS_COLLECTION, id), payload, { merge: true });

  if (matchedUid) {
    try {
      const kelasUpdate =
        params.kelas !== undefined
          ? { kelas: params.kelas ? params.kelas : deleteField() }
          : {};
      if (params.role === 'praktikan') {
        await updateDoc(doc(db, USERS_COLLECTION, matchedUid), {
          labId: params.lab.id,
          ...kelasUpdate,
          updatedAt: now,
        });
      } else {
        await updateDoc(doc(db, USERS_COLLECTION, matchedUid), {
          labIds: arrayUnion(params.lab.id),
          ...kelasUpdate,
          updatedAt: now,
        });
      }
    } catch {
      // non-fatal
    }
  }

  return payload;
}

/**
 * Menyelaraskan seluruh laboratorium dan kelas (opsional A/B atau Semua) yang diampu
 * oleh satu akun Asprak pada suatu mata kuliah.
 */
export async function syncAsprakLabAssignments(params: {
  courseId: string;
  nama: string;
  email: string;
  labIds: string[];
  kelas?: 'A' | 'B' | null;
  createdBy: string;
  existingCourseMembers: LabMemberDocument[];
  knownUid?: string | null;
}): Promise<void> {
  const cleanNama = params.nama.trim();
  const emailLower = normalizeEmailLower(params.email);
  const targetLabIds = Array.from(new Set(params.labIds.map((id) => id.trim()).filter(Boolean)));

  if (cleanNama.length < 2) {
    throw new Error('Nama asprak wajib diisi minimal 2 karakter.');
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailLower)) {
    throw new Error('Format email asprak tidak valid.');
  }
  if (targetLabIds.length === 0) {
    throw new Error('Pilih minimal satu laboratorium untuk diampu oleh asprak.');
  }

  let matchedUid: string | null = params.knownUid ?? null;
  if (!matchedUid) {
    try {
      const userSnap = await getDocs(
        query(collection(db, USERS_COLLECTION), where('email', '==', emailLower))
      );
      if (!userSnap.empty) {
        matchedUid = userSnap.docs[0].id;
      }
    } catch {
      matchedUid = null;
    }
  }

  const now = new Date().toISOString();
  const batch = writeBatch(db);
  const targetSet = new Set(targetLabIds);

  const existingForEmail = params.existingCourseMembers.filter(
    (m) => m.role === 'asprak' && m.emailLower === emailLower && m.status === 'active'
  );

  for (const oldDoc of existingForEmail) {
    if (!targetSet.has(oldDoc.labId)) {
      batch.update(doc(db, LAB_MEMBERS_COLLECTION, oldDoc.id), {
        status: 'removed',
        updatedAt: now,
      });
    }
  }

  for (const labId of targetLabIds) {
    const memberId = buildAsprakMemberId(labId, emailLower);
    const existing = existingForEmail.find((m) => m.id === memberId || m.labId === labId);
    batch.set(
      doc(db, LAB_MEMBERS_COLLECTION, memberId),
      {
        id: memberId,
        courseId: params.courseId,
        labId,
        role: 'asprak',
        nama: cleanNama,
        email: emailLower,
        emailLower,
        uid: matchedUid ?? existing?.uid ?? null,
        status: 'active',
        kelas: params.kelas ? params.kelas : deleteField(),
        createdBy: existing?.createdBy ?? params.createdBy,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      },
      { merge: true }
    );
  }

  await batch.commit();

  if (matchedUid) {
    try {
      // Gabungkan seluruh labIds aktif asprak ini di semua mata kuliah
      let mergedLabIds = targetLabIds;
      try {
        const allAsprakSnap = await getDocs(
          query(
            collection(db, LAB_MEMBERS_COLLECTION),
            where('emailLower', '==', emailLower),
            where('status', '==', 'active')
          )
        );
        const acrossCourses = allAsprakSnap.docs
          .map((d) => d.data() as LabMemberDocument)
          .filter((m) => m.role === 'asprak' && m.labId)
          .map((m) => m.labId);
        if (acrossCourses.length > 0) {
          mergedLabIds = Array.from(new Set([...acrossCourses, ...targetLabIds]));
        }
      } catch {
        // Fallback ke targetLabIds mata kuliah ini bila query lintas mata kuliah gagal
      }

      await updateDoc(doc(db, USERS_COLLECTION, matchedUid), {
        labIds: mergedLabIds,
        kelas: params.kelas ? params.kelas : deleteField(),
        emailLower,
        updatedAt: now,
      });
    } catch (err) {
      console.warn('Gagal menyinkronkan labIds/kelas asprak ke /users:', err);
    }
  }
}

/**
 * Membuat akun Firebase Authentication baru menggunakan secondary app instance
 * agar sesi Aslab yang sedang login tidak ter-sign-out, lalu menyimpan dokumen `/users/{uid}`.
 */
export async function provisionMemberAuthAccount(params: {
  email: string;
  password: string;
  nama: string;
  role: LabMemberRole;
  nim?: string;
  kelas?: 'A' | 'B' | null;
  labId?: string;
  labIds?: string[];
}): Promise<string> {
  const emailLower = normalizeEmailLower(params.email);
  const cleanNama = params.nama.trim();
  const cleanNim = params.nim ? normalizeNim(params.nim) : undefined;

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailLower)) {
    throw new Error('Format email anggota tidak valid.');
  }
  if (params.password.length < 6) {
    throw new Error('Kata sandi anggota minimal 6 karakter.');
  }
  if (cleanNama.length < 2) {
    throw new Error('Nama anggota wajib diisi minimal 2 karakter.');
  }
  if (params.role === 'praktikan') {
    if (!cleanNim || !/^\d{14}$/.test(cleanNim)) {
      throw new Error('NIM praktikan wajib berupa 14 digit angka.');
    }
    if (params.kelas !== 'A' && params.kelas !== 'B') {
      throw new Error('Praktikan wajib memilih Kelas A atau Kelas B.');
    }
  }

  const provisionApp =
    getApps().find((a) => a.name === 'member-provision') ??
    initializeApp(firebaseConfig, 'member-provision');
  const secondaryAuth = getAuth(provisionApp);
  const secondaryDb = getFirestore(provisionApp);

  try {
    const cred = await createUserWithEmailAndPassword(secondaryAuth, emailLower, params.password);
    try {
      await updateProfile(cred.user, { displayName: cleanNama });
    } catch {
      // non-fatal
    }

    const now = new Date().toISOString();
    const userPayload: Record<string, unknown> = {
      uid: cred.user.uid,
      email: emailLower,
      emailLower,
      nama: cleanNama,
      peran: params.role,
      createdAt: now,
      updatedAt: now,
    };

    if (cleanNim) {
      userPayload.nim = cleanNim;
    }
    if (params.kelas === 'A' || params.kelas === 'B') {
      userPayload.kelas = params.kelas;
    }
    if (params.role === 'praktikan' && params.labId) {
      userPayload.labId = params.labId;
    } else if (params.role === 'asprak' && params.labIds && params.labIds.length > 0) {
      userPayload.labIds = params.labIds;
    }

    await setDoc(doc(secondaryDb, USERS_COLLECTION, cred.user.uid), userPayload);
    return cred.user.uid;
  } catch (error: any) {
    const code = error?.code ?? '';
    if (code === 'auth/email-already-in-use') {
      throw new Error(
        'Email sudah terdaftar di sistem autentikasi. Kosongkan kolom kata sandi untuk menautkan akun yang sudah ada.'
      );
    }
    if (code === 'auth/weak-password') {
      throw new Error('Kata sandi terlalu lemah. Gunakan minimal 6 karakter.');
    }
    if (code === 'auth/invalid-email') {
      throw new Error('Format email tidak valid.');
    }
    throw error;
  } finally {
    try {
      await signOut(secondaryAuth);
    } catch {
      // abaikan
    }
  }
}

/**
 * Mengubah peran anggota (`praktikan` <-> `asprak`) beserta penugasan lab & kelasnya,
 * sekaligus menyinkronkan perubahan `peran` di `/users/{uid}`.
 */
export async function changeLabMemberRole(params: {
  member: LabMemberDocument;
  nextRole: LabMemberRole;
  courseId: string;
  nama: string;
  email: string;
  nim?: string;
  kelas?: 'A' | 'B' | null;
  lab?: LabLocationDocument;
  labIds?: string[];
  createdBy: string;
  existingCourseMembers: LabMemberDocument[];
}): Promise<void> {
  const cleanNama = params.nama.trim();
  const emailLower = normalizeEmailLower(params.email);
  const cleanNim = params.nim ? normalizeNim(params.nim) : undefined;

  if (cleanNama.length < 2) {
    throw new Error('Nama anggota wajib diisi minimal 2 karakter.');
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailLower)) {
    throw new Error('Format email anggota tidak valid.');
  }

  if (params.nextRole === 'praktikan') {
    if (!params.lab) {
      throw new Error('Pilih laboratorium tujuan untuk praktikan.');
    }
    if (!cleanNim || !/^\d{14}$/.test(cleanNim)) {
      throw new Error('NIM praktikan wajib berupa 14 digit angka.');
    }
    if (params.kelas !== 'A' && params.kelas !== 'B') {
      throw new Error('Praktikan wajib memilih Kelas A atau Kelas B.');
    }
  } else {
    if (!params.labIds || params.labIds.length === 0) {
      throw new Error('Pilih minimal satu laboratorium untuk diampu oleh asprak.');
    }
  }

  let matchedUid: string | null = params.member.uid ?? null;
  if (!matchedUid) {
    try {
      const userSnap = await getDocs(
        query(collection(db, USERS_COLLECTION), where('email', '==', emailLower))
      );
      if (!userSnap.empty) {
        matchedUid = userSnap.docs[0].id;
      }
    } catch {
      matchedUid = null;
    }
  }

  const now = new Date().toISOString();
  const batch = writeBatch(db);

  // Nonaktifkan entri role lama untuk email/member ini
  const oldDocs = params.existingCourseMembers.filter(
    (m) =>
      m.status === 'active' &&
      m.role === params.member.role &&
      (m.id === params.member.id || m.emailLower === params.member.emailLower)
  );
  for (const oldDoc of oldDocs) {
    batch.update(doc(db, LAB_MEMBERS_COLLECTION, oldDoc.id), {
      status: 'removed',
      updatedAt: now,
    });
  }

  if (params.nextRole === 'praktikan' && params.lab) {
    const newId = buildPraktikanMemberId(params.courseId, cleanNim!);
    const nextDoc: LabMemberDocument = {
      id: newId,
      courseId: params.courseId,
      labId: params.lab.id,
      role: 'praktikan',
      nim: cleanNim,
      kelas: params.kelas!,
      nama: cleanNama,
      email: emailLower,
      emailLower,
      uid: matchedUid,
      status: 'active',
      createdBy: params.member.createdBy ?? params.createdBy,
      createdAt: params.member.createdAt ?? now,
      updatedAt: now,
    };
    batch.set(doc(db, LAB_MEMBERS_COLLECTION, newId), nextDoc, { merge: true });
  } else if (params.nextRole === 'asprak' && params.labIds) {
    const targetLabIds = Array.from(new Set(params.labIds));
    for (const labId of targetLabIds) {
      const memberId = buildAsprakMemberId(labId, emailLower);
      batch.set(
        doc(db, LAB_MEMBERS_COLLECTION, memberId),
        {
          id: memberId,
          courseId: params.courseId,
          labId,
          role: 'asprak',
          nama: cleanNama,
          email: emailLower,
          emailLower,
          uid: matchedUid,
          status: 'active',
          kelas: params.kelas ? params.kelas : deleteField(),
          createdBy: params.member.createdBy ?? params.createdBy,
          createdAt: params.member.createdAt ?? now,
          updatedAt: now,
        },
        { merge: true }
      );
    }
  }

  await batch.commit();

  if (matchedUid) {
    try {
      const userUpdates: Record<string, unknown> = {
        peran: params.nextRole,
        nama: cleanNama,
        emailLower,
        updatedAt: now,
      };
      if (params.nextRole === 'praktikan' && params.lab) {
        userUpdates.labId = params.lab.id;
        userUpdates.labIds = deleteField();
        userUpdates.kelas = params.kelas;
        if (cleanNim) userUpdates.nim = cleanNim;
      } else if (params.nextRole === 'asprak' && params.labIds) {
        userUpdates.labIds = Array.from(new Set(params.labIds));
        userUpdates.labId = deleteField();
        userUpdates.kelas = params.kelas ? params.kelas : deleteField();
      }
      await updateDoc(doc(db, USERS_COLLECTION, matchedUid), userUpdates);
    } catch (err) {
      console.warn('Gagal menyinkronkan perubahan peran ke /users:', err);
    }
  }
}
