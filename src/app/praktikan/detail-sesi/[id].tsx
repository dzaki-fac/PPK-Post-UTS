import { router, useLocalSearchParams, type Href } from 'expo-router';
import React, { useEffect, useState } from 'react';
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
// Mengimpor router, hook React, komponen UI React Native, dan safe area insets

import { EmptyState } from '@/components/empty-state';
import { StatusBadge } from '@/components/status-badge';
import { useAuth } from '@/context/auth-context';
import {
  normalizeClassCode,
  subscribeStudentSessionAttendance,
} from '@/services/attendance-service';
import {
  LeaveRequestDocument,
  subscribeStudentLeaveRequests,
} from '@/services/leave-service';
import { formatDistanceMeters } from '@/services/location-service';
import { subscribeSessionById } from '@/services/session-service';
import { AttendanceDocument, SessionDocument } from '@/types/praktikum';
// Mengimpor komponen status/kosong, konteks autentikasi, layanan Firestore/lokasi, dan tipe data praktikum

export default function PraktikanDetailSesiScreen() {
  // Komponen layar detail sesi praktikum beserta status presensi dan izin praktikan
  const insets = useSafeAreaInsets();
  // Mendapatkan ukuran area aman layar perangkat untuk penyesuaian padding atas
  const { id } = useLocalSearchParams<{ id: string }>();
  // Mengambil parameter dinamis ID sesi dari URL rute
  const sessionId = Array.isArray(id) ? id[0] : id;
  // Memastikan nilai sessionId bertipe string tunggal
  const { user, userDoc } = useAuth();
  // Mengambil data akun autentikasi dan dokumen profil praktikan

  const studentUid = userDoc?.uid || user?.uid;
  // Menentukan UID praktikan dari profil Firestore atau akun Firebase Auth

  const [sesi, setSesi] = useState<SessionDocument | null>(null);
  // State data detail sesi praktikum yang sedang dilihat
  const [loadingSession, setLoadingSession] = useState(Boolean(sessionId));
  // State indikator pemuatan detail sesi dari Firestore
  const [attendanceRecord, setAttendanceRecord] = useState<AttendanceDocument | null>(null);
  // State catatan presensi praktikan pada sesi ini jika sudah hadir
  const [studentLeaves, setStudentLeaves] = useState<LeaveRequestDocument[]>([]);
  // State daftar pengajuan izin milik praktikan untuk mengecek izin pada sesi ini

  useEffect(() => {
    // Mendaftarkan listener real-time untuk detail sesi, presensi sesi, dan daftar izin praktikan
    if (!sessionId) {
      return;
    }

    const unsubSession = subscribeSessionById(
      sessionId,
      (item) => {
        setSesi(item);
        // Memperbarui data detail sesi praktikum secara real-time
        setLoadingSession(false);
        // Menghentikan indikator loading setelah data sesi diterima
      },
      () => {
        setLoadingSession(false);
        // Menghentikan indikator loading jika listener mengalami kesalahan
      }
    );

    let unsubAttendance: (() => void) | null = null;
    // Menyimpan fungsi berhenti berlangganan listener presensi sesi ini
    let unsubLeaves: (() => void) | null = null;
    // Menyimpan fungsi berhenti berlangganan listener pengajuan izin praktikan

    if (studentUid) {
      // Berlangganan data kehadiran dan izin hanya ketika UID praktikan tersedia
      unsubAttendance = subscribeStudentSessionAttendance(
        sessionId,
        studentUid,
        (record) => {
          setAttendanceRecord(record);
          // Memperbarui catatan presensi praktikan pada sesi terkait
        }
      );

      unsubLeaves = subscribeStudentLeaveRequests(
        studentUid,
        (leaves) => {
          setStudentLeaves(leaves);
          // Memperbarui daftar pengajuan izin milik praktikan
        },
        userDoc?.nim
      );
    }

    return () => {
      // Membersihkan semua subscription Firestore saat layar ditutup
      unsubSession();
      if (unsubAttendance) {
        unsubAttendance();
      }
      if (unsubLeaves) {
        unsubLeaves();
      }
    };
  }, [sessionId, studentUid, userDoc?.nim]);

  const handleBack = () => {
    // Kembali ke layar sebelumnya atau mengganti rute ke halaman jadwal jika tidak ada riwayat navigasi
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/praktikan/jadwal');
    }
  };

  if (loadingSession) {
    // Menampilkan indikator pemuatan selama data sesi belum selesai dimuat
    return (
      <View style={styles.loadingScreen}>
        {/* Wadah tampilan loading detail sesi */}
        <ActivityIndicator size="large" color="#EA580C" />
        <Text style={styles.loadingText}>Memuat detail sesi praktikum...</Text>
      </View>
    );
  }

  if (!sesi) {
    // Menampilkan status kosong apabila sesi tidak ditemukan di Firestore
    return (
      <View style={styles.container}>
        {/* Wadah tampilan ketika sesi tidak ditemukan */}
        <View style={[styles.topBar, { paddingTop: Math.max(insets.top, 12) }]}>
          <Pressable
            style={styles.backButton}
            onPress={handleBack}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Kembali">
            <Text style={styles.backButtonText}>← Kembali</Text>
          </Pressable>
        </View>
        <EmptyState
          title="Sesi Tidak Ditemukan"
          message="Sesi praktikum yang Anda cari tidak terdaftar atau telah dihapus."
          actionText="Kembali ke Jadwal"
          onAction={handleBack}
        />
      </View>
    );
  }

  const leaveRecord = studentLeaves.find((l) => l.sessionId === sessionId);
  // Mencari data permohonan izin praktikan yang terkait dengan sesi ini
  const isExcusedAbsence = Boolean(
    attendanceRecord?.attendanceStatus === 'izin' || leaveRecord?.status === 'disetujui'
  );
  // Menandakan praktikan dicatat tidak hadir dengan izin yang disetujui (excused absence, bukan hadir)
  const alreadyPresensi = Boolean(
    attendanceRecord && attendanceRecord.attendanceStatus !== 'izin'
  );
  // Menandakan apakah praktikan sudah tercatat hadir/terlambat melalui presensi pada sesi ini
  const hasActiveLeave = Boolean(
    leaveRecord && (leaveRecord.status === 'disetujui' || leaveRecord.status === 'menunggu')
  );
  // Menandakan apakah terdapat izin aktif (disetujui atau menunggu) yang memblokir presensi
  const studentClass = normalizeClassCode(userDoc?.kelas);
  // Menormalisasi kode kelas praktikan untuk validasi kesesuaian kelas
  const sessionClass = normalizeClassCode(sesi.kelas);
  // Menormalisasi kode kelas milik sesi praktikum

  const isClassMismatch = Boolean(
    studentClass && sessionClass && studentClass !== sessionClass
  );
  // Mengecek apakah kelas praktikan berbeda dengan kelas sesi
  const studentLabId = userDoc?.labId?.trim();
  // Mengambil ID laboratorium terdaftar milik praktikan
  const sessionLabId = sesi.labId?.trim();
  // Mengambil ID laboratorium tempat sesi berlangsung
  const isLabMismatch = Boolean(
    studentLabId && sessionLabId && studentLabId !== sessionLabId
  );
  // Mengecek apakah laboratorium praktikan berbeda dengan laboratorium sesi
  const isPresensiBlocked = isClassMismatch || isLabMismatch;
  // Memblokir tombol presensi jika kelas atau laboratorium tidak sesuai

  const handleOpenPresensiPage = () => {
    // Membuka halaman presensi berbasis geofencing dengan parameter ID sesi dan timestamp
    router.push({
      pathname: '/praktikan/presensi',
      params: { sessionId: sesi.id, ts: String(Date.now()) },
    } as unknown as Href);
  };

  return (
    <View style={styles.container}>
      {/* Wadah utama halaman detail sesi praktikum */}
      <ScrollView contentContainerStyle={styles.scrollContent}>
        {/* Area gulir konten detail sesi */}
        <View style={styles.contentWrap}>
          {/* Breadcrumb Back Button */}
          <Pressable
            style={({ pressed }) => [styles.backBreadcrumb, pressed && styles.btnPressed]}
            onPress={handleBack}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Kembali ke Jadwal Praktikum">
            {/* Tombol navigasi kembali ke halaman jadwal praktikum */}
            <Text style={styles.backBreadcrumbText}>← Kembali ke Jadwal Praktikum</Text>
          </Pressable>

          {/* Page Heading */}
          <View style={styles.pageHeader}>
            {/* Judul dan subjudul halaman detail sesi */}
            <Text style={styles.pageTitle}>Detail Sesi Praktikum</Text>
            <Text style={styles.pageSubtitle}>
              Informasi modul, jadwal laboratorium, dan status kehadiran praktikan
            </Text>
          </View>

          {/* Main Session Card */}
          <View style={styles.card}>
            {/* Kartu informasi utama sesi: nama praktikum, kelas, status, materi, dan jadwal */}
          <View style={styles.cardHeader}>
            <View style={styles.cardTitleWrap}>
              <Text style={styles.praktikumTitle}>{sesi.praktikum}</Text>
              <View style={styles.kelasChip}>
                <Text style={styles.kelasChipText}>{sesi.kelas}</Text>
              </View>
            </View>
            <StatusBadge status={sesi.status} />
          </View>

          {sesi.materi ? (
            <View style={styles.materiBox}>
              <Text style={styles.materiLabel}>Materi Praktikum:</Text>
              <Text style={styles.materiContent}>{sesi.materi}</Text>
            </View>
          ) : null}

          <View style={styles.divider} />

          {/* Schedule Info Grid */}
          <View style={styles.grid}>
            {/* Grid informasi tanggal, waktu pelaksanaan, ruang lab, dan status sesi */}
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
                <Text style={styles.gridLabel}>Ruang Laboratorium</Text>
                <Text style={styles.gridValue}>{sesi.ruang}</Text>
              </View>
            ) : null}

            <View style={styles.gridItem}>
              <Text style={styles.gridLabel}>Status Saat Ini</Text>
              <Text style={styles.gridValue}>
                {sesi.status === 'dibuka'
                  ? 'Sesi Sedang Dibuka'
                  : sesi.status === 'ditutup'
                  ? 'Sesi Telah Ditutup'
                  : 'Belum Dibuka Asprak'}
              </Text>
            </View>
          </View>
        </View>

        {/* Current Student Profile Card */}
        <View style={styles.card}>
          {/* Kartu identitas praktikan yang sedang masuk */}
          <Text style={styles.sectionHeader}>Identitas Praktikan</Text>
          <View style={styles.profileRow}>
            <View style={styles.avatarCircle}>
              <Text style={styles.avatarText}>
                {userDoc?.nama?.charAt(0) ?? 'P'}
              </Text>
            </View>
            <View style={styles.profileInfo}>
              <Text style={styles.profileName}>
                {userDoc?.nama ?? 'Praktikan'}
              </Text>
              <Text style={styles.profileNim}>
                NIM: {userDoc?.nim ?? '-'}
              </Text>
              <Text style={styles.profileClass}>
                Kelas: {userDoc?.kelas ?? '-'}
              </Text>
            </View>
          </View>
        </View>

        {/* Attendance Action & Status Section */}
        <View style={styles.card}>
          {/* Kartu status kehadiran, informasi izin, serta tombol aksi presensi/pengajuan izin */}
          <Text style={styles.sectionHeader}>Status & Formulir Presensi</Text>

          {/* Banner Permohonan Izin jika ada */}
          {leaveRecord ? (
            <View
              style={[
                styles.leaveStatusBox,
                leaveRecord.status === 'disetujui' && styles.leaveStatusBoxApproved,
                leaveRecord.status === 'menunggu' && styles.leaveStatusBoxPending,
                leaveRecord.status === 'ditolak' && styles.leaveStatusBoxRejected,
              ]}>
              {/* Kotak status permohonan izin beserta klasifikasi AI dan catatan evaluasi Asprak */}
              <View style={styles.leaveStatusHeader}>
                <Text
                  style={[
                    styles.leaveStatusBadgeText,
                    leaveRecord.status === 'disetujui' && { color: '#1D4ED8' },
                    leaveRecord.status === 'menunggu' && { color: '#D97706' },
                    leaveRecord.status === 'ditolak' && { color: '#DC2626' },
                  ]}>
                  {leaveRecord.status === 'disetujui'
                    ? 'IZIN DISETUJUI ASPRAK'
                    : leaveRecord.status === 'menunggu'
                    ? 'MENUNGGU VERIFIKASI ASPRAK'
                    : 'PERMOHONAN IZIN DITOLAK'}
                </Text>
                {leaveRecord.aiClassification?.category ? (
                  <View style={styles.leaveAiBadge}>
                    <Text style={styles.leaveAiBadgeText}>
                      AI: {leaveRecord.aiClassification.category}
                    </Text>
                  </View>
                ) : null}
              </View>

              <Text style={styles.leaveStatusTitle}>
                {leaveRecord.status === 'disetujui'
                  ? 'Tidak Hadir dengan Izin (Disetujui)'
                  : leaveRecord.status === 'menunggu'
                  ? 'Pengajuan Izin Sedang Diperiksa'
                  : 'Pengajuan Izin Tidak Disetujui'}
              </Text>
              <Text style={styles.leaveStatusAlasan}>
                {`Alasan: "${leaveRecord.alasan}"`}
              </Text>

              {leaveRecord.reviewNotes ? (
                <View style={styles.reviewNotesBox}>
                  <Text style={styles.reviewNotesLabel}>Catatan Evaluasi Asprak:</Text>
                  <Text style={styles.reviewNotesText}>{leaveRecord.reviewNotes}</Text>
                </View>
              ) : null}

              <Pressable
                onPress={() => router.push('/praktikan/riwayat')}
                style={styles.viewHistoryBtn}>
                <Text style={styles.viewHistoryBtnText}>Lihat Riwayat Lengkap</Text>
              </Pressable>
            </View>
          ) : null}

          {/* Case 1: Sudah Presensi (FR-4.4) */}
          {alreadyPresensi ? (
            <View style={styles.alreadyBox}>
              {/* Tampilan konfirmasi ketika praktikan sudah tercatat hadir pada sesi ini */}
              <View style={styles.successIconCircle}>
                <Text style={styles.successIconText}>✓</Text>
              </View>
              <Text style={styles.alreadyTitle}>Anda Sudah Presensi</Text>
              <Text style={styles.alreadySubtitle}>
                Kehadiran Anda telah dicatat pada:
              </Text>
              <View style={styles.timestampBadge}>
                <Text style={styles.timestampText}>
                  {attendanceRecord?.waktuKehadiran ?? 'Tercatat'}
                </Text>
              </View>
              {attendanceRecord?.locationSnapshot ? (
                <Text style={styles.alreadySubtitle}>
                  Terverifikasi GPS: {formatDistanceMeters(attendanceRecord.locationSnapshot.distanceMeters)} dari{' '}
                  {attendanceRecord.locationSnapshot.labName}
                </Text>
              ) : null}
              <Text style={styles.alreadyNotice}>
                Praktikan hanya dapat melakukan presensi satu kali per sesi
                praktikum.
              </Text>

              {/* Disabled button to show anti-duplicate rule */}
              <Pressable
                style={[styles.actionBtn, styles.actionBtnDisabled]}
                disabled>
                <Text style={styles.actionBtnTextDisabled}>
                  Presensi Telah Lengkap
                </Text>
              </Pressable>
            </View>
          ) : isExcusedAbsence ? (
            /* Case 1B: Tidak Hadir dengan Izin (Disetujui) — Excused Absence */
            <View style={styles.alreadyBox}>
              {/* Tampilan status tidak hadir dengan izin disetujui berwarna biru */}
              <View style={styles.excusedIconCircle}>
                <Text style={styles.excusedIconText}>i</Text>
              </View>
              <Text style={styles.excusedTitle}>Tidak Hadir dengan Izin</Text>
              <Text style={styles.alreadySubtitle}>
                Persetujuan izin dari Asprak mencatat Anda sebagai tidak hadir dengan izin (excused absence) dan membebaskan dari denda keterlambatan.
              </Text>
              <View style={styles.excusedStatusBox}>
                <Text style={styles.excusedStatusLabel}>Status Kehadiran:</Text>
                <Text style={styles.excusedStatusValue}>
                  Tidak Hadir dengan Izin (Disetujui)
                </Text>
              </View>
              <Text style={styles.alreadyNotice}>
                Keputusan izin tidak mengubah catatan kehadiran menjadi hadir. Praktikan tidak dapat melakukan presensi pada sesi ini.
              </Text>

              <Pressable
                style={[styles.actionBtn, styles.actionBtnExcusedDisabled]}
                disabled>
                <Text style={styles.actionBtnTextExcused}>
                  Tidak Hadir dengan Izin (Disetujui)
                </Text>
              </Pressable>
            </View>
          ) : hasActiveLeave ? (
            /* Case 1C: Pengajuan Izin Menunggu Verifikasi - Tidak Dapat Melakukan Presensi */
            <View style={styles.alreadyBox}>
              {/* Tampilan status izin menunggu verifikasi yang menonaktifkan aksi presensi */}
              <View
                style={[
                  styles.successIconCircle,
                  { backgroundColor: '#FEF3C7', borderColor: '#FCD34D' },
                ]}>
                <Text style={[styles.successIconText, { color: '#D97706' }]}>!</Text>
              </View>
              <Text style={styles.alreadyTitle}>Pengajuan Izin Aktif</Text>
              <Text style={styles.alreadySubtitle}>
                Permohonan izin Anda telah terkirim dan sedang menunggu verifikasi asisten.
              </Text>
              <View
                style={[
                  styles.timestampBadge,
                  { backgroundColor: '#FFFBEB', borderColor: '#FDE68A' },
                ]}>
                <Text style={[styles.timestampText, { color: '#92400E' }]}>
                  Status: Menunggu Verifikasi
                </Text>
              </View>
              <Text style={styles.alreadyNotice}>
                Praktikan yang telah mengajukan izin ketidakhadiran tidak dapat mengisi kode dan melakukan presensi kehadiran pada sesi praktikum ini.
              </Text>

              <Pressable
                style={[styles.actionBtn, styles.actionBtnDisabled]}
                disabled>
                <Text style={styles.actionBtnTextDisabled}>
                  Menunggu Keputusan Asprak
                </Text>
              </Pressable>
            </View>
          ) : sesi.status === 'belum-dibuka' ? (
            /* Case 2: Sesi Belum Dibuka (FR-4.1) */
            <View style={styles.warningBox}>
              {/* Tampilan informasi bahwa sesi belum dibuka beserta tautan pengajuan izin */}
              <Text style={styles.warningTitle}>Sesi Belum Dibuka</Text>
              <Text style={styles.warningMessage}>
                Asprak belum membuka sesi ini. Tombol presensi akan
                aktif secara otomatis setelah sesi dibuka oleh Asprak.
              </Text>
              <Pressable
                style={[styles.actionBtn, styles.actionBtnDisabled]}
                disabled>
                <Text style={styles.actionBtnTextDisabled}>
                  Menunggu Sesi Dibuka
                </Text>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Ajukan Izin Berhalangan Hadir"
                onPress={() =>
                  router.push({
                    pathname: '/praktikan/pengajuan-izin',
                    params: { sessionId: sesi.id },
                  })
                }
                style={styles.leaveOptionButton}>
                <Text style={styles.leaveOptionButtonText}>
                  Berhalangan Hadir? Ajukan Izin di Sini
                </Text>
              </Pressable>
            </View>
          ) : sesi.status === 'ditutup' ? (
            /* Case 3: Sesi Ditutup (FR-4.1, FR-3.4) */
            <View style={styles.dangerBox}>
              {/* Tampilan peringatan bahwa sesi praktikum sudah ditutup */}
              <Text style={styles.dangerTitle}>Sesi Telah Ditutup</Text>
              <Text style={styles.dangerMessage}>
                Waktu sesi praktikum ini telah berakhir dan ditutup oleh
                Asprak. Anda tidak dapat melakukan presensi pada sesi yang
                sudah ditutup.
              </Text>
              <Pressable
                style={[styles.actionBtn, styles.actionBtnDisabled]}
                disabled>
                <Text style={styles.actionBtnTextDisabled}>
                  Presensi Ditutup
                </Text>
              </Pressable>
            </View>
          ) : (
            /* Case 4: Sesi Dibuka & Belum Presensi — Arahkan ke Halaman Presensi Khusus (FR-P1-03) */
            <View style={styles.formContainer}>
              {/* Tampilan aksi ketika sesi dibuka: info geofencing, validasi kelas/lab, dan tombol presensi */}
              <View style={styles.openNoticeBox}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.openNoticeTitle}>Sesi Sedang Berlangsung</Text>
                  <Text style={styles.openNoticeDesc}>
                    Presensi dilakukan melalui halaman khusus dengan validasi lokasi GPS (geofencing) di dalam radius laboratorium serta kode sesi 4 digit atau QR Code.
                  </Text>
                </View>
              </View>

              {/* Class & Lab Mismatch Notices */}
              {isClassMismatch ? (
                <View style={styles.classMismatchNotice}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.classMismatchTitle}>Perhatian: Kelas Tidak Sesuai</Text>
                    <Text style={styles.classMismatchDesc}>
                      Anda terdaftar di Kelas {studentClass}, sedangkan sesi praktikum ini khusus untuk Kelas {sessionClass}. Sistem membatasi presensi hanya untuk praktikan di kelas terkait.
                    </Text>
                  </View>
                </View>
              ) : null}

              {isLabMismatch ? (
                <View style={styles.classMismatchNotice}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.classMismatchTitle}>Perhatian: Laboratorium Tidak Sesuai</Text>
                    <Text style={styles.classMismatchDesc}>
                      Sesi ini berlangsung di {sesi.ruang || sessionLabId}, sedangkan akun Anda terdaftar di laboratorium lain. Presensi hanya diizinkan pada lab yang sesuai penempatan Anda.
                    </Text>
                  </View>
                </View>
              ) : null}

              {/* Tombol Menuju Halaman Presensi Khusus */}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Buka Halaman Presensi Berbasis Lokasi"
                style={({ pressed }) => [
                  styles.actionBtn,
                  styles.actionBtnActive,
                  isPresensiBlocked && styles.actionBtnDisabled,
                  pressed && !isPresensiBlocked && styles.buttonPressed,
                ]}
                onPress={handleOpenPresensiPage}
                disabled={isPresensiBlocked}>
                <Text
                  style={
                    isPresensiBlocked
                      ? styles.actionBtnTextDisabled
                      : styles.actionBtnTextActive
                  }>
                  {isClassMismatch
                    ? 'Beda Kelas - Tidak Dapat Presensi'
                    : isLabMismatch
                    ? 'Beda Lab - Tidak Dapat Presensi'
                    : 'Buka Halaman Presensi (Geofencing)'}
                </Text>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Ajukan Izin Praktikum"
                onPress={() =>
                  router.push({
                    pathname: '/praktikan/pengajuan-izin',
                    params: { sessionId: sesi.id },
                  })
                }
                style={styles.leaveOptionButtonSecondary}>
                <Text style={styles.leaveOptionButtonSecondaryText}>
                  Berhalangan Hadir? Ajukan Izin Praktikum
                </Text>
              </Pressable>
            </View>
          )}
        </View>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  // Kumpulan gaya tata letak untuk layar detail sesi, kartu profil, status izin, dan tombol aksi presensi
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
  contentWrap: {
    width: '100%',
    maxWidth: 960,
    alignSelf: 'center',
    paddingHorizontal: Platform.OS === 'web' ? 20 : 14,
    gap: 16,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  backButton: {
    paddingVertical: 5,
    paddingHorizontal: 12,
    borderRadius: 20,
    backgroundColor: '#FFF7ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
  },
  buttonPressed: {
    opacity: 0.8,
  },
  backButtonText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#EA580C',
  },
  topBarTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0F172A',
    flex: 1,
    textAlign: 'center',
  },
  scrollContent: {
    paddingVertical: 20,
    paddingBottom: 48,
  },
  btnPressed: {
    opacity: 0.82,
    transform: [{ scale: 0.98 }],
  },
  pageHeader: {
    gap: 4,
    marginBottom: 4,
  },
  backBreadcrumb: {
    alignSelf: 'flex-start',
    backgroundColor: '#FFF7ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 20,
  },
  backBreadcrumbText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#EA580C',
  },
  pageTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: '#0F172A',
    letterSpacing: -0.4,
  },
  pageSubtitle: {
    fontSize: 13,
    color: '#64748B',
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 18,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 5,
    elevation: 2,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 12,
  },
  cardTitleWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  praktikumTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#0F172A',
  },
  kelasChip: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  kelasChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#475569',
  },
  materiBox: {
    marginTop: 12,
    padding: 12,
    backgroundColor: '#F8FAFC',
    borderRadius: 8,
    borderLeftWidth: 3,
    borderLeftColor: '#EA580C',
  },
  materiLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#EA580C',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  materiContent: {
    fontSize: 13,
    color: '#334155',
    marginTop: 2,
    lineHeight: 18,
  },
  divider: {
    height: 1,
    backgroundColor: '#F1F5F9',
    marginVertical: 14,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    rowGap: 12,
  },
  gridItem: {
    width: '50%',
    paddingRight: 8,
  },
  gridLabel: {
    fontSize: 11,
    color: '#64748B',
    fontWeight: '600',
  },
  gridValue: {
    fontSize: 13,
    color: '#0F172A',
    fontWeight: '600',
    marginTop: 2,
  },
  sectionHeader: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0F172A',
    marginBottom: 12,
  },
  profileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  avatarCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#EA580C',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    color: '#FFFFFF',
    fontWeight: '800',
    fontSize: 18,
  },
  profileInfo: {
    flex: 1,
  },
  profileName: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0F172A',
  },
  profileNim: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 1,
  },
  profileClass: {
    fontSize: 12,
    color: '#64748B',
  },
  alreadyBox: {
    alignItems: 'center',
    paddingVertical: 12,
  },
  successIconCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: '#DCFCE7',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
    borderWidth: 2,
    borderColor: '#86EFAC',
  },
  successIconText: {
    fontSize: 16,
    fontWeight: '900',
    color: '#15803D',
  },
  alreadyTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#15803D',
  },
  alreadySubtitle: {
    fontSize: 13,
    color: '#4B5563',
    marginTop: 4,
  },
  timestampBadge: {
    backgroundColor: '#F0FDF4',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#BBF7D0',
    marginTop: 8,
  },
  timestampText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#166534',
  },
  alreadyNotice: {
    fontSize: 12,
    color: '#6B7280',
    textAlign: 'center',
    marginTop: 12,
    marginBottom: 16,
    lineHeight: 18,
  },
  warningBox: {
    alignItems: 'center',
    padding: 16,
    backgroundColor: '#FFFBEB',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  warningTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#B45309',
  },
  warningMessage: {
    fontSize: 13,
    color: '#78350F',
    textAlign: 'center',
    marginTop: 4,
    lineHeight: 18,
    marginBottom: 14,
  },
  dangerBox: {
    alignItems: 'center',
    padding: 16,
    backgroundColor: '#FEF2F2',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  dangerTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#B91C1C',
  },
  dangerMessage: {
    fontSize: 13,
    color: '#991B1B',
    textAlign: 'center',
    marginTop: 4,
    lineHeight: 18,
    marginBottom: 14,
  },
  formContainer: {
    gap: 14,
  },
  openNoticeBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    backgroundColor: '#F0FDFA',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#CCFBF1',
  },
  openNoticeTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0F766E',
  },
  openNoticeDesc: {
    fontSize: 12,
    color: '#115E59',
    marginTop: 1,
  },
  inputGroup: {
    gap: 6,
  },
  inputLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: '#334155',
  },
  textInput: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    color: '#0F172A',
  },
  checkboxRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 4,
  },
  checkboxBox: {
    width: 20,
    height: 20,
    borderRadius: 4,
    borderWidth: 1.5,
    borderColor: '#94A3B8',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
  },
  checkboxBoxChecked: {
    backgroundColor: '#EA580C',
    borderColor: '#EA580C',
  },
  checkboxInner: {
    width: 10,
    height: 10,
    borderRadius: 2,
    backgroundColor: '#FFFFFF',
  },
  checkboxLabel: {
    flex: 1,
    fontSize: 12,
    color: '#475569',
    lineHeight: 16,
  },
  actionBtn: {
    paddingVertical: 14,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  actionBtnActive: {
    backgroundColor: '#EA580C', // LocalGuide Red-Orange
    shadowColor: '#EA580C',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.3,
    shadowRadius: 6,
    elevation: 3,
  },
  actionBtnDisabled: {
    backgroundColor: '#E2E8F0',
    alignSelf: 'stretch',
  },
  actionBtnTextActive: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },
  actionBtnTextDisabled: {
    color: '#94A3B8',
    fontSize: 14,
    fontWeight: '600',
  },
  modalSummaryBox: {
    backgroundColor: '#F8FAFC',
    borderRadius: 8,
    padding: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 8,
  },
  summaryItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  summaryLabel: {
    fontSize: 12,
    color: '#64748B',
    fontWeight: '600',
  },
  summaryValue: {
    fontSize: 12,
    color: '#0F172A',
    fontWeight: '700',
    textAlign: 'right',
    flexShrink: 1,
  },
  classMismatchNotice: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 8,
    padding: 12,
    flexDirection: 'row',
    gap: 10,
    alignItems: 'flex-start',
  },
  classMismatchTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#991B1B',
    marginBottom: 2,
  },
  classMismatchDesc: {
    fontSize: 12,
    color: '#B91C1C',
    lineHeight: 17,
  },
  codeLabelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  requiredBadge: {
    backgroundColor: '#FFEDD5',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  requiredBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#C2410C',
  },
  codeInput: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1.5,
    borderColor: '#EA580C',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: 2,
    color: '#0F172A',
  },
  codeHintText: {
    fontSize: 11,
    color: '#64748B',
    lineHeight: 15,
  },
  checkboxBoxDisabled: {
    backgroundColor: '#F1F5F9',
    borderColor: '#CBD5E1',
  },
  checkboxLabelDisabled: {
    color: '#94A3B8',
  },
  summaryValueCode: {
    fontSize: 13,
    color: '#EA580C',
    fontWeight: '800',
    letterSpacing: 1.5,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  errorFeedbackContent: {
    paddingVertical: 6,
  },
  errorFeedbackText: {
    fontSize: 13,
    color: '#475569',
    lineHeight: 19,
    textAlign: 'center',
  },
  successFeedbackContent: {
    paddingVertical: 6,
  },
  feedbackSub: {
    fontSize: 13,
    color: '#334155',
    lineHeight: 19,
    textAlign: 'center',
  },
  leaveOptionButton: {
    backgroundColor: '#FFF7ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    borderRadius: 10,
    paddingVertical: 12,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 10,
  },
  leaveOptionButtonText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#EA580C',
  },
  leaveOptionButtonSecondary: {
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
  },
  leaveOptionButtonSecondaryText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#EA580C',
  },
  leaveStatusBox: {
    padding: 14,
    borderRadius: 10,
    borderWidth: 1,
    gap: 8,
    marginBottom: 14,
  },
  leaveStatusBoxApproved: {
    backgroundColor: '#EFF6FF',
    borderColor: '#BFDBFE',
  },
  excusedIconCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: '#DBEAFE',
    borderWidth: 2,
    borderColor: '#93C5FD',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  excusedIconText: {
    fontSize: 24,
    fontWeight: '800',
    color: '#1D4ED8',
  },
  excusedTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#1E3A8A',
    textAlign: 'center',
  },
  excusedStatusBox: {
    width: '100%',
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 2,
    marginVertical: 4,
  },
  excusedStatusLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#1D4ED8',
  },
  excusedStatusValue: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#1E3A8A',
  },
  actionBtnExcusedDisabled: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  actionBtnTextExcused: {
    fontSize: 14,
    fontWeight: '700',
    color: '#1D4ED8',
  },
  leaveStatusBoxPending: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
  },
  leaveStatusBoxRejected: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
  },
  leaveStatusHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  leaveStatusBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  leaveAiBadge: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 12,
  },
  leaveAiBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
  },
  leaveStatusTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#0F172A',
  },
  leaveStatusAlasan: {
    fontSize: 12,
    color: '#475569',
    lineHeight: 18,
    fontStyle: 'italic',
  },
  reviewNotesBox: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 8,
    padding: 10,
    gap: 2,
  },
  reviewNotesLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#64748B',
  },
  reviewNotesText: {
    fontSize: 12,
    color: '#334155',
    lineHeight: 17,
  },
  viewHistoryBtn: {
    alignSelf: 'flex-start',
    paddingVertical: 6,
    paddingHorizontal: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 6,
    marginTop: 2,
  },
  viewHistoryBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
  },
});
