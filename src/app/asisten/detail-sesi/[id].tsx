import { router, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
// Mengimpor navigasi Expo Router, hooks React, komponen UI React Native, dan safe area insets

import {
  AttendanceRoster,
  AttendanceRosterRow,
} from '@/components/attendance-roster';
import { ConfirmationModal } from '@/components/confirmation-modal';
import { EmptyState } from '@/components/empty-state';
import { SessionQRCode } from '@/components/session-qr-code';
import { StatusBadge } from '@/components/status-badge';
import { useAuth } from '@/context/auth-context';
import { recordManualAttendance } from '@/services/attendance-admin-service';
import {
  normalizeClassCode,
  subscribePraktikanUsers,
  subscribeSessionAttendances,
} from '@/services/attendance-service';
import { subscribePraktikanMembersByLabIds } from '@/services/lab-member-service';
import { buildFallbackDefaultLabs, subscribeLabs } from '@/services/lab-service';
import { LeaveRequestDocument, subscribeLeaveRequests } from '@/services/leave-service';
import { subscribeSessionById, updateSessionStatus } from '@/services/session-service';
import {
  AttendanceDocument,
  LabLocationDocument,
  LabMemberDocument,
  SessionDocument,
  UserDocument,
} from '@/types/praktikum';
import { buildSessionQrPayload } from '@/utils/qr-payload';
import { formatWib } from '@/utils/wib';
// Mengimpor komponen roster/QR/modal, konteks autentikasi, layanan Firestore, tipe data, serta utilitas QR dan waktu WIB

type ModalAction = 'buka' | 'tutup' | 'buka-kembali';
// Tipe aksi konfirmasi status sesi pada modal (buka, tutup, atau buka kembali)

export default function DetailSesiAsprakScreen() {
  // Mendeklarasikan layar detail pelaksanaan sesi praktikum dan roster presensi untuk Asprak
  const insets = useSafeAreaInsets();
  // Mengambil jarak safe area layar untuk padding bagian atas
  const { userDoc } = useAuth();
  // Mengambil data profil Asprak yang sedang login
  const { id } = useLocalSearchParams<{ id: string }>();
  // Mengambil parameter dinamis ID sesi dari URL rute
  const sessionId = Array.isArray(id) ? id[0] : id;
  // Menormalkan ID sesi agar selalu berbentuk string tunggal

  const [sesi, setSesi] = useState<SessionDocument | null>(null);
  // Menyimpan dokumen detail sesi praktikum yang sedang dibuka
  const [labs, setLabs] = useState<LabLocationDocument[]>([]);
  // Menyimpan daftar laboratorium untuk mencocokkan informasi ruang dan radius
  const [loadingSession, setLoadingSession] = useState(Boolean(sessionId));
  // Menandakan status pemuatan awal detail sesi dari Firestore
  const [presensiSesi, setPresensiSesi] = useState<AttendanceDocument[]>([]);
  // Menyimpan daftar presensi mahasiswa khusus pada sesi ini
  const [praktikanUsers, setPraktikanUsers] = useState<UserDocument[]>([]);
  // Menyimpan daftar akun pengguna praktikan terdaftar dari koleksi users
  const [labMembers, setLabMembers] = useState<LabMemberDocument[]>([]);
  // Menyimpan daftar anggota lab hasil impor dari koleksi lab_members
  const [sessionLeaves, setSessionLeaves] = useState<LeaveRequestDocument[]>([]);
  // Menyimpan daftar pengajuan izin yang terkait dengan sesi ini
  const [showQrCode, setShowQrCode] = useState(false);
  // Mengontrol tampilan tampil/sembunyi QR Code presensi sesi

  const [modalAction, setModalAction] = useState<ModalAction | null>(null);
  // Menyimpan jenis aksi sesi yang sedang menunggu konfirmasi pada modal
  const [actionLoading, setActionLoading] = useState(false);
  // Menandakan apakah proses pembaruan status sesi sedang berjalan
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);
  // Menyimpan pesan umpan balik hasil aksi (buka/tutup sesi atau presensi manual)

  useEffect(() => {
    if (!sessionId) return;
    // Menghentikan inisialisasi listener jika ID sesi tidak tersedia

    const unsubSession = subscribeSessionById(
      sessionId,
      (item) => {
        setSesi(item);
        setLoadingSession(false);
      },
      () => setLoadingSession(false)
    );
    // Berlangganan real-time perubahan dokumen sesi berdasarkan sessionId

    const unsubLabs = subscribeLabs(
      (items) => setLabs(items.length > 0 ? items : buildFallbackDefaultLabs()),
      () => setLabs(buildFallbackDefaultLabs())
    );
    // Berlangganan real-time data laboratorium dengan fallback default bila kosong

    const unsubAttendances = subscribeSessionAttendances(sessionId, (items) => {
      setPresensiSesi(items);
    });
    // Berlangganan real-time catatan presensi mahasiswa untuk sesi ini

    const unsubStudents = subscribePraktikanUsers((students) => {
      setPraktikanUsers(students);
    });
    // Berlangganan real-time daftar akun praktikan aktif

    const unsubLeaves = subscribeLeaveRequests((leaves) => {
      setSessionLeaves(leaves.filter((l) => l.sessionId === sessionId));
    });
    // Berlangganan real-time pengajuan izin dan menyaringnya khusus untuk sesi ini

    return () => {
      unsubSession();
      unsubLabs();
      unsubAttendances();
      unsubStudents();
      unsubLeaves();
    };
    // Membersihkan semua listener Firestore saat komponen dibongkar atau sessionId berubah
  }, [sessionId]);

  const rawLabIds = userDoc?.labIds;
  const rawLabId = userDoc?.labId;
  // Mengambil daftar ID lab yang ditugaskan kepada Asprak
  const assignedLabIds = useMemo(() => {
    if (rawLabIds && rawLabIds.length > 0) return rawLabIds;
    if (rawLabId) return [rawLabId];
    return [];
  }, [rawLabIds, rawLabId]);
  // Menormalkan daftar ID laboratorium Asprak menjadi array

  useEffect(() => {
    return subscribePraktikanMembersByLabIds(
      assignedLabIds,
      (items) => setLabMembers(items),
      () => setLabMembers([])
    );
    // Berlangganan real-time data anggota lab praktikan berdasarkan lab yang diampu
  }, [assignedLabIds]);

  const isOutOfScope = useMemo(() => {
    if (!sesi) return false;
    if (assignedLabIds.length === 0) return true;
    if (sesi.labId && !assignedLabIds.includes(sesi.labId)) return true;
    return false;
  }, [sesi, assignedLabIds]);
  // Memeriksa apakah sesi ini berada di luar cakupan laboratorium yang diampu Asprak

  const mahasiswaKelas = useMemo(() => {
    if (!sesi) return [];
    const kodeKelas = normalizeClassCode(sesi.kelas);
    // Menormalkan kode kelas sesi agar pencocokan kelas konsisten

    // Gabungkan /users dan /lab_members agar praktikan hasil impor yang belum login tetap masuk roster
    const mergedByKey = new Map<
      string,
      { uid: string; nama: string; nim: string; kelas: string; labId?: string; emailLower: string }
    >();
    // Peta deduplikasi untuk menggabungkan data praktikan dari akun terdaftar dan anggota lab

    praktikanUsers.forEach((p) => {
      if (sesi.labId && p.labId !== sesi.labId) return;
      if (normalizeClassCode(p.kelas) !== kodeKelas) return;
      const emailLower = (p.emailLower ?? p.email ?? '').trim().toLowerCase();
      mergedByKey.set(p.uid, {
        uid: p.uid,
        nama: p.nama,
        nim: p.nim || '-',
        kelas: p.kelas || kodeKelas,
        labId: p.labId,
        emailLower,
      });
    });
    // Memasukkan praktikan terdaftar yang cocok dengan lab dan kelas sesi ke dalam peta roster

    const linkedEmails = new Set<string>();
    const linkedNims = new Set<string>();
    mergedByKey.forEach((entry) => {
      if (entry.emailLower) linkedEmails.add(entry.emailLower);
      if (entry.nim && entry.nim !== '-') linkedNims.add(entry.nim);
    });
    // Mencatat email dan NIM yang sudah masuk agar tidak terjadi duplikasi saat menggabungkan labMembers

    labMembers.forEach((m) => {
      if (sesi.labId && m.labId !== sesi.labId) return;
      const memberClass = normalizeClassCode(m.kelas);
      if (memberClass !== kodeKelas) return;
      const emailLower = (m.emailLower ?? m.email ?? '').trim().toLowerCase();
      const memberNim = (m.nim ?? '').trim();
      if (m.uid && mergedByKey.has(m.uid)) return;
      if (emailLower && linkedEmails.has(emailLower)) return;
      if (memberNim && linkedNims.has(memberNim)) return;

      const rosterId = m.uid || m.id;
      mergedByKey.set(rosterId, {
        uid: rosterId,
        nama: m.nama,
        nim: memberNim || '-',
        kelas: m.kelas || kodeKelas,
        labId: m.labId,
        emailLower,
      });
    });
    // Menambahkan praktikan dari lab_members yang belum terhubung ke akun users

    return Array.from(mergedByKey.values()).sort((a, b) => a.nama.localeCompare(b.nama));
    // Mengembalikan daftar mahasiswa gabungan yang diurutkan berdasarkan nama secara alfabetis
  }, [sesi, praktikanUsers, labMembers]);

  const rosterRows = useMemo<AttendanceRosterRow[]>(() => {
    const attendanceMap = new Map<string, AttendanceDocument>();
    presensiSesi.forEach((rec) => {
      attendanceMap.set(rec.studentId, rec);
    });
    // Memetakan catatan presensi berdasarkan studentId untuk pencocokan cepat

    const leaveMap = new Map<string, LeaveRequestDocument>();
    sessionLeaves.forEach((l) => {
      leaveMap.set(l.studentId, l);
    });
    // Memetakan pengajuan izin berdasarkan studentId

    const rows: AttendanceRosterRow[] = mahasiswaKelas.map((p) => {
      const record = attendanceMap.get(p.uid);
      if (record) {
        attendanceMap.delete(p.uid);
      }
      const leave = leaveMap.get(p.uid);
      const effectiveStatus = record
        ? record.attendanceStatus ?? 'hadir'
        : leave?.status === 'disetujui'
        ? 'izin'
        : undefined;
      // Menentukan status kehadiran efektif berdasarkan catatan presensi atau izin yang disetujui

      return {
        id: p.uid,
        nama: p.nama,
        nim: p.nim ?? '-',
        kelas: p.kelas ?? '-',
        attendanceStatus: effectiveStatus,
        lateMinutes: record?.lateness?.minutesAfterStart,
        waktuHadir: record?.waktuKehadiran,
        distanceMeters: record?.locationSnapshot?.distanceMeters,
        verificationMethod: record?.verificationMethod,
        leaveStatus: leave?.status,
        aiCategory: leave?.aiClassification?.category,
      };
    });
    // Menyusun baris roster kehadiran untuk setiap mahasiswa di kelas

    attendanceMap.forEach((rec) => {
      const leave = leaveMap.get(rec.studentId);
      rows.unshift({
        id: rec.studentId,
        nama: rec.studentName,
        nim: rec.studentNim,
        kelas: rec.studentClass,
        attendanceStatus: rec.attendanceStatus ?? 'hadir',
        lateMinutes: rec.lateness?.minutesAfterStart,
        waktuHadir: rec.waktuKehadiran,
        distanceMeters: rec.locationSnapshot?.distanceMeters,
        verificationMethod: rec.verificationMethod,
        leaveStatus: leave?.status,
        aiCategory: leave?.aiClassification?.category,
      });
    });
    // Menambahkan presensi yang tidak terdaftar di roster kelas ke bagian atas daftar agar tetap terlihat

    return rows;
  }, [mahasiswaKelas, presensiSesi, sessionLeaves]);

  // Tingkat kehadiran = (hadir + terlambat) / praktikan aktif (izin tidak dihitung hadir)
  const totalPresent = rosterRows.filter(
    (r) => r.attendanceStatus === 'hadir' || r.attendanceStatus === 'terlambat'
  ).length;
  // Menghitung jumlah mahasiswa dengan status hadir atau terlambat
  const totalIzinMenunggu = sessionLeaves.filter((l) => l.status === 'menunggu').length;
  // Menghitung jumlah pengajuan izin yang masih menunggu persetujuan pada sesi ini
  const totalMahasiswa = rosterRows.length;
  // Menghitung total mahasiswa dalam roster sesi
  const persentaseHadir =
    totalMahasiswa > 0 ? Math.round((totalPresent / totalMahasiswa) * 100) : 0;
  // Menghitung persentase tingkat kehadiran mahasiswa pada sesi ini

  const linkedLab = useMemo(() => {
    if (!sesi) return null;
    if (sesi.labId) {
      const byId = labs.find((l) => l.id === sesi.labId);
      if (byId) return byId;
    }
    const roomLower = (sesi.ruang ?? '').trim().toLowerCase();
    return (
      labs.find(
        (l) =>
          l.nama.trim().toLowerCase() === roomLower ||
          l.kode.trim().toLowerCase() === roomLower
      ) ?? null
    );
  }, [sesi, labs]);
  // Mencari dokumen laboratorium yang terhubung dengan sesi berdasarkan ID, nama, atau kode ruang

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/asisten/jadwal');
    }
    // Kembali ke halaman sebelumnya atau langsung ke daftar jadwal Asprak jika riwayat kosong
  };

  const handleManualAttend = async (row: AttendanceRosterRow, note: string) => {
    if (!sesi || !userDoc?.uid) return;
    await recordManualAttendance({
      session: sesi,
      studentId: row.id,
      studentName: row.nama,
      studentNim: row.nim,
      studentClass: row.kelas === 'B' ? 'B' : 'A',
      asprakUid: userDoc.uid,
      note,
    });
    // Mencatat presensi manual mahasiswa ke Firestore oleh Asprak beserta catatannya
    setFeedbackMessage(`Presensi manual untuk ${row.nama} berhasil dicatat sebagai Hadir.`);
    // Menampilkan notifikasi keberhasilan pencatatan presensi manual
  };

  const handleEksekusiAksi = async () => {
    if (!modalAction || !sesi) return;

    setActionLoading(true);
    // Mengaktifkan status loading selama permintaan perubahan status sesi diproses
    try {
      if (modalAction === 'buka') {
        await updateSessionStatus(sesi.id, 'dibuka');
        // Memperbarui status sesi menjadi dibuka di Firestore
        setModalAction(null);
        setFeedbackMessage(
          'Sesi berhasil dibuka. Praktikan kini dapat melakukan presensi kehadiran.'
        );
      } else if (modalAction === 'tutup') {
        await updateSessionStatus(sesi.id, 'ditutup');
        // Memperbarui status sesi menjadi ditutup di Firestore
        setModalAction(null);
        setFeedbackMessage(
          'Sesi berhasil ditutup. Pencatatan presensi praktikan resmi diakhiri.'
        );
      } else if (modalAction === 'buka-kembali') {
        await updateSessionStatus(sesi.id, 'dibuka');
        // Membuka kembali sesi yang sebelumnya ditutup untuk presensi susulan
        setModalAction(null);
        setFeedbackMessage(
          'Sesi berhasil dibuka kembali. Waktu mulai pertama sesi tetap dipertahankan.'
        );
      }
    } catch (err) {
      setModalAction(null);
      setFeedbackMessage(
        err instanceof Error ? err.message : 'Gagal memproses aksi sesi di Firestore.'
      );
      // Menangkap kesalahan pembaruan Firestore dan menampilkannya pada modal umpan balik
    } finally {
      setActionLoading(false);
      // Mematikan status loading setelah proses aksi selesai
    }
  };

  if (loadingSession) {
    // Menampilkan layar loading saat detail sesi dan roster masih dimuat
    return (
      <View style={styles.loadingScreen}>
        {/* Wadah utama layar loading detail sesi */}
        <ActivityIndicator size="large" color="#0D9488" />
        <Text style={styles.loadingText}>Memuat detail sesi & roster real-time...</Text>
      </View>
    );
  }

  if (!sesi) {
    // Menampilkan tampilan kosong apabila dokumen sesi tidak ditemukan di Firestore
    return (
      <View style={styles.container}>
        {/* Wadah layar ketika sesi tidak ditemukan */}
        <View style={[styles.topBar, { paddingTop: Math.max(insets.top, 12) }]}>
          {/* Bar atas berisi tombol kembali ke jadwal */}
          <Pressable
            style={styles.backButton}
            onPress={handleBack}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Kembali ke Jadwal">
            <Text style={styles.backButtonText}>← Kembali ke Jadwal</Text>
          </Pressable>
        </View>
        <EmptyState
          title="Sesi Tidak Ditemukan"
          message="Sesi praktikum yang Anda cari tidak terdaftar dalam jadwal Firestore."
          actionText="Kembali ke Jadwal"
          onAction={handleBack}
          accentColor="#0D9488"
        />
        {/* Komponen status kosong dengan tombol kembali ke halaman jadwal */}
      </View>
    );
  }

  if (isOutOfScope) {
    // Menampilkan pembatasan akses jika sesi bukan milik laboratorium yang diampu Asprak
    return (
      <View style={styles.container}>
        {/* Wadah layar pembatasan akses laboratorium */}
        <View style={[styles.topBar, { paddingTop: Math.max(insets.top, 12) }]}>
          {/* Bar atas berisi tombol kembali ke jadwal */}
          <Pressable
            style={styles.backButton}
            onPress={handleBack}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Kembali ke Jadwal">
            <Text style={styles.backButtonText}>← Kembali ke Jadwal</Text>
          </Pressable>
        </View>
        <EmptyState
          title="Akses Lab Dibatasi"
          message="Anda tidak mengampu laboratorium ini. Asprak hanya dapat mengelola sesi pada laboratorium yang ditugaskan."
          actionText="Kembali ke Jadwal Saya"
          onAction={() => router.replace('/asisten/jadwal')}
          accentColor="#0D9488"
        />
        {/* Komponen informasi pembatasan akses lab dengan tombol kembali */}
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {/* Wadah utama halaman detail sesi praktikum Asprak */}
      <ScrollView contentContainerStyle={styles.scrollContent}>
        {/* Kontainer gulir utama untuk seluruh informasi sesi, kontrol, dan roster */}
        <View style={styles.contentWrap}>
          {/* Pembungkus konten dengan lebar maksimal agar rapi di layar besar */}
          <Pressable
            style={styles.backButton}
            onPress={handleBack}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Kembali ke Jadwal Praktikum">
            {/* Tombol navigasi kembali ke daftar jadwal praktikum */}
            <Text style={styles.backButtonText}>← Kembali ke Jadwal Praktikum</Text>
          </Pressable>

          <View style={styles.pageHeader}>
            {/* Header judul dan deskripsi singkat halaman pelaksanaan sesi */}
            <Text style={styles.pageTitle}>Pelaksanaan Sesi Praktikum</Text>
            <Text style={styles.pageSubtitle}>
              Buka sesi saat praktikum dimulai, pantau presensi mahasiswa real-time, dan tutup sesi setelah selesai.
            </Text>
          </View>

          <View style={styles.card}>
            {/* Kartu informasi utama sesi praktikum, jadwal, ruang, dan progres kehadiran */}
            <View style={styles.cardHeader}>
              {/* Bagian atas kartu berisi nama praktikum di kiri, chip kelas dan lencana status di kanan */}
              <Text style={styles.praktikumTitle}>{sesi.praktikum}</Text>
              <View style={styles.headerBadges}>
                <View>
                  <StatusBadge status={sesi.status} size="small" />
                </View>
                <View style={styles.kelasChip}>
                  <Text style={styles.kelasChipText}>{sesi.kelas}</Text>
                </View>
              </View>
            </View>

            {sesi.materi ? (
              <View style={styles.materiBox}>
                {/* Kotak tampilan materi praktikum bila tersedia */}
                <Text style={styles.materiLabel}>Materi Praktikum:</Text>
                <Text style={styles.materiContent}>{sesi.materi}</Text>
              </View>
            ) : null}

            <View style={styles.divider} />

            <View style={styles.grid}>
              {/* Grid rincian tanggal, waktu, ruang geofencing, kehadiran, dan waktu dibuka */}
              <View style={styles.gridItem}>
                <Text style={styles.gridLabel}>Tanggal</Text>
                <Text style={styles.gridValue}>{sesi.tanggal}</Text>
              </View>

              <View style={styles.gridItem}>
                <Text style={styles.gridLabel}>Waktu Pelaksanaan</Text>
                <Text style={styles.gridValue}>
                  {sesi.waktuMulai} - {sesi.waktuSelesai} WIB
                </Text>
              </View>

              {sesi.ruang ? (
                <View style={styles.gridItem}>
                  <Text style={styles.gridLabel}>Ruang & Radius Geofencing</Text>
                  <Text style={styles.gridValue}>
                    {sesi.ruang}
                    {sesi.radiusOverride ?? linkedLab?.radiusMeter
                      ? ` • ${sesi.radiusOverride ?? linkedLab?.radiusMeter}m`
                      : ''}
                  </Text>
                </View>
              ) : null}

              <View style={styles.gridItem}>
                <Text style={styles.gridLabel}>Tingkat Kehadiran</Text>
                <Text style={[styles.gridValue, { color: '#15803D' }]}>
                  {totalPresent}/{totalMahasiswa} Mahasiswa ({persentaseHadir}%)
                </Text>
              </View>

              {sesi.startedAt ? (
                <View style={styles.gridItem}>
                  <Text style={styles.gridLabel}>Pertama Kali Dibuka</Text>
                  <Text style={styles.gridValue}>{formatWib(sesi.startedAt)}</Text>
                </View>
              ) : null}
            </View>

            <View style={styles.progressContainer}>
              {/* Bilah progres visual persentase kehadiran mahasiswa */}
              <View style={styles.progressBarBackground}>
                <View
                  style={[
                    styles.progressBarFill,
                    { width: `${Math.min(persentaseHadir, 100)}%` },
                  ]}
                />
              </View>
            </View>
          </View>

          {sesi.kodeSesi && sesi.status === 'dibuka' ? (
            <View style={styles.codeCard}>
              {/* Kartu 4 digit kode presensi dan QR Code yang tampil saat sesi dibuka */}
              <View style={styles.codeHeaderRow}>
                <View style={styles.codeBadge}>
                  <Text style={styles.codeBadgeText}>KODE & QR PRESENSI SESI</Text>
                </View>
                <Text style={styles.codeSubtitle}>
                  Bagikan 4 digit kode atau tampilkan QR Code kepada mahasiswa di dalam radius laboratorium
                </Text>
              </View>
              <View style={styles.codeBoxRow}>
                {/* Baris kotak digit kode presensi sesi */}
                {sesi.kodeSesi.split('').map((char, index) => (
                  <View key={index} style={styles.codeCell}>
                    <Text style={styles.codeDigit}>{char}</Text>
                  </View>
                ))}
              </View>

              <Pressable
                accessibilityRole="button"
                onPress={() => setShowQrCode((prev) => !prev)}
                style={({ pressed }) => [
                  styles.qrToggleBtn,
                  pressed && styles.buttonPressed,
                ]}>
                {/* Tombol untuk menampilkan atau menyembunyikan QR Code presensi */}
                <Text style={styles.qrToggleBtnText}>
                  {showQrCode ? 'Sembunyikan QR Code Sesi' : 'Tampilkan QR Code Presensi'}
                </Text>
              </Pressable>

              {showQrCode ? (
                <View style={styles.qrDisplayWrap}>
                  {/* Wadah tampilan QR Code sesi yang dapat dipindai praktikan */}
                  <SessionQRCode
                    value={sesi.qrPayload || buildSessionQrPayload(sesi.id, sesi.kodeSesi)}
                    size={184}
                  />
                  <Text style={styles.qrDisplayCaption}>
                    Pindai dari Halaman Presensi Praktikan (tetap memerlukan validasi radius GPS)
                  </Text>
                </View>
              ) : null}
            </View>
          ) : null}

          {/* Kontrol Buka / Tutup Sesi Asprak */}
          <View style={styles.card}>
            {/* Kartu panel kontrol untuk membuka, menutup, atau membuka kembali sesi */}
            <Text style={styles.sectionHeader}>Kontrol Sesi Praktikum</Text>

            {sesi.status === 'belum-dibuka' ? (
              <View style={styles.actionNoticeBox}>
                {/* Tampilan aksi saat sesi belum dibuka */}
                <View style={styles.actionNoticeInfo}>
                  <Text style={styles.actionNoticeTitle}>Sesi Belum Dimulai</Text>
                  <Text style={styles.actionNoticeSubtitle}>
                    Buka sesi agar praktikan dapat melakukan presensi secara real-time.
                  </Text>
                </View>
                <Pressable
                  style={({ pressed }) => [
                    styles.primaryBtn,
                    styles.openBtn,
                    pressed && styles.buttonPressed,
                  ]}
                  onPress={() => setModalAction('buka')}>
                  <Text style={styles.btnTextWhite}>Buka Sesi Praktikum</Text>
                </Pressable>
              </View>
            ) : sesi.status === 'dibuka' ? (
              <View style={styles.actionNoticeBox}>
                {/* Tampilan aksi saat sesi sedang berlangsung */}
                <View style={styles.actionNoticeInfo}>
                  <Text style={[styles.actionNoticeTitle, { color: '#15803D' }]}>
                    Sesi Sedang Berlangsung
                  </Text>
                  <Text style={styles.actionNoticeSubtitle}>
                    Praktikan dapat melakukan presensi saat ini. Tutup sesi jika kegiatan praktikum telah selesai.
                  </Text>
                </View>
                <Pressable
                  style={({ pressed }) => [
                    styles.primaryBtn,
                    styles.closeBtn,
                    pressed && styles.buttonPressed,
                  ]}
                  onPress={() => setModalAction('tutup')}>
                  <Text style={styles.btnTextWhite}>Tutup Sesi Praktikum</Text>
                </Pressable>
              </View>
            ) : (
              <View style={styles.actionNoticeBox}>
                {/* Tampilan aksi saat sesi sudah ditutup dengan opsi buka kembali */}
                <View style={styles.closedNoticeBox}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.closedNoticeTitle}>Sesi Praktikum Telah Ditutup</Text>
                    <Text style={styles.closedNoticeSubtitle}>
                      Pencatatan presensi telah berakhir. Anda dapat membuka kembali sesi jika diperlukan presensi susulan.
                    </Text>
                  </View>
                </View>
                <Pressable
                  style={({ pressed }) => [
                    styles.primaryBtn,
                    styles.reopenBtn,
                    pressed && styles.buttonPressed,
                  ]}
                  onPress={() => setModalAction('buka-kembali')}>
                  <Text style={styles.btnTextWhite}>Buka Kembali Sesi Praktikum</Text>
                </Pressable>
              </View>
            )}
          </View>

          <AttendanceRoster
            kelasLabel={sesi.kelas}
            rows={rosterRows}
            totalIzinMenunggu={totalIzinMenunggu}
            onManualAttend={handleManualAttend}
          />
          {/* Komponen daftar kehadiran praktikan lengkap dengan fitur presensi manual */}
        </View>
      </ScrollView>

      <ConfirmationModal
        visible={modalAction !== null}
        title={
          modalAction === 'buka'
            ? 'Buka Sesi Praktikum?'
            : modalAction === 'tutup'
            ? 'Tutup Sesi Praktikum?'
            : 'Buka Kembali Sesi Praktikum?'
        }
        description={
          modalAction === 'buka'
            ? `Buka sesi "${sesi.praktikum} (${sesi.kelas})"? Praktikan akan dapat langsung melakukan presensi.`
            : modalAction === 'tutup'
            ? `Apakah Anda yakin ingin menutup sesi "${sesi.praktikum} (${sesi.kelas})"? Setelah ditutup, praktikan tidak dapat melakukan presensi lagi.`
            : `Buka kembali sesi "${sesi.praktikum} (${sesi.kelas})"? Mahasiswa yang belum presensi akan dapat mengisi kehadiran susulan.`
        }
        confirmText={
          modalAction === 'buka'
            ? 'Ya, Buka Sesi'
            : modalAction === 'tutup'
            ? 'Ya, Tutup Sesi'
            : 'Ya, Buka Kembali'
        }
        cancelText="Batal"
        confirmVariant={modalAction === 'tutup' ? 'danger' : 'primary'}
        isLoading={actionLoading}
        onConfirm={handleEksekusiAksi}
        onCancel={() => !actionLoading && setModalAction(null)}
      />
      {/* Modal konfirmasi sebelum membuka, menutup, atau membuka kembali sesi */}

      <ConfirmationModal
        visible={feedbackMessage !== null}
        title="Informasi Sesi"
        description={feedbackMessage ?? ''}
        confirmText="Mengerti"
        cancelText="Tutup"
        confirmVariant="primary"
        onConfirm={() => setFeedbackMessage(null)}
        onCancel={() => setFeedbackMessage(null)}
      />
      {/* Modal informasi umpan balik hasil eksekusi aksi sesi atau presensi manual */}
    </View>
  );
}

const styles = StyleSheet.create({
  // Definisi gaya tampilan untuk detail sesi, kartu info, progres kehadiran, kode/QR, dan tombol kontrol
  loadingScreen: {
    flex: 1,
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  loadingText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#64748B',
  },
  container: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  topBar: {
    paddingHorizontal: 16,
    paddingBottom: 10,
  },
  scrollContent: {
    paddingHorizontal: Platform.OS === 'web' ? 20 : 14,
    paddingTop: 14,
    paddingBottom: Platform.OS === 'web' ? 100 : 32,
  },
  contentWrap: {
    maxWidth: 960,
    width: '100%',
    alignSelf: 'center',
    gap: 14,
  },
  backButton: {
    alignSelf: 'flex-start',
    backgroundColor: '#F0FDFA',
    borderWidth: 1,
    borderColor: '#99F6E4',
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  backButtonText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#0D9488',
  },
  pageHeader: {
    gap: 4,
  },
  pageTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: '#0F172A',
  },
  pageSubtitle: {
    fontSize: 13,
    color: '#475569',
    lineHeight: 19,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 16,
    gap: 12,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 10,
  },
  headerBadges: {
    flexDirection: 'column',
    alignItems: 'flex-end',
    gap: 5,
    flexShrink: 0,
  },
  praktikumTitle: {
    flex: 1,
    flexShrink: 1,
    fontSize: 16.5,
    fontWeight: '800',
    color: '#0F172A',
    lineHeight: 22,
  },
  kelasChip: {
    backgroundColor: '#F0FDFA',
    borderColor: '#99F6E4',
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 20,
  },
  kelasChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#0D9488',
  },
  materiBox: {
    backgroundColor: '#F8FAFC',
    borderLeftWidth: 3,
    borderLeftColor: '#0D9488',
    padding: 10,
    borderRadius: 8,
    gap: 2,
  },
  materiLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#64748B',
  },
  materiContent: {
    fontSize: 13,
    fontWeight: '600',
    color: '#0F172A',
  },
  divider: {
    height: 1,
    backgroundColor: '#E2E8F0',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  gridItem: {
    minWidth: 140,
    flexBasis: '45%',
    flexGrow: 1,
    flexShrink: 0,
    gap: 2,
  },
  gridLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748B',
  },
  gridValue: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#0F172A',
  },
  progressContainer: {
    marginTop: 2,
  },
  progressBarBackground: {
    height: 8,
    backgroundColor: '#E2E8F0',
    borderRadius: 4,
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    backgroundColor: '#16A34A',
    borderRadius: 4,
  },
  codeCard: {
    backgroundColor: '#FFF7ED',
    borderColor: '#FED7AA',
    borderWidth: 1,
    borderRadius: 14,
    padding: 16,
    gap: 12,
  },
  codeHeaderRow: {
    gap: 4,
  },
  codeBadge: {
    alignSelf: 'flex-start',
    backgroundColor: '#FFEDD5',
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 20,
  },
  codeBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#EA580C',
  },
  codeSubtitle: {
    fontSize: 12,
    color: '#9A3412',
  },
  codeBoxRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 10,
  },
  codeCell: {
    width: 52,
    height: 58,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: '#FDBA74',
    alignItems: 'center',
    justifyContent: 'center',
  },
  codeDigit: {
    fontSize: 28,
    fontWeight: '900',
    color: '#EA580C',
  },
  qrToggleBtn: {
    minHeight: 44,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#FDBA74',
    alignItems: 'center',
    justifyContent: 'center',
  },
  qrToggleBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#EA580C',
  },
  qrDisplayWrap: {
    alignItems: 'center',
    gap: 8,
    paddingTop: 6,
  },
  qrDisplayCaption: {
    fontSize: 11.5,
    color: '#9A3412',
    textAlign: 'center',
  },
  sectionHeader: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0F172A',
  },
  actionNoticeBox: {
    gap: 12,
  },
  actionNoticeInfo: {
    gap: 4,
  },
  actionNoticeTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#0F172A',
  },
  actionNoticeSubtitle: {
    fontSize: 12.5,
    color: '#475569',
    lineHeight: 18,
  },
  closedNoticeBox: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 10,
    padding: 12,
  },
  closedNoticeTitle: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#991B1B',
  },
  closedNoticeSubtitle: {
    fontSize: 12,
    color: '#B91C1C',
    marginTop: 2,
  },
  primaryBtn: {
    minHeight: 46,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  openBtn: {
    backgroundColor: '#16A34A',
  },
  closeBtn: {
    backgroundColor: '#DC2626',
  },
  reopenBtn: {
    backgroundColor: '#0D9488',
  },
  btnTextWhite: {
    fontSize: 14,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  buttonPressed: {
    opacity: 0.82,
    transform: [{ scale: 0.98 }],
  },
});
