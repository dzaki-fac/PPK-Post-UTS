import { router } from 'expo-router';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { notifyHeaderScroll } from '@/utils/header-scroll';
import {
  Animated,
  FlatList,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
// Mengimpor router Expo, hook React, utilitas scroll header, serta komponen daftar, modal, dan tautan React Native.

import { AICategoryBadge } from '@/components/ai-category-badge';
import { EmptyState } from '@/components/empty-state';
import { LeaveAttachmentViewer } from '@/components/leave-attachment-viewer';
import { PaginationControls } from '@/components/pagination-controls';
import { StatusBadge } from '@/components/status-badge';
import { useAuth } from '@/context/auth-context';
import { usePraktikum } from '@/context/praktikum-context';
import { DEFAULT_PAGE_SIZE, usePagination } from '@/hooks/use-pagination';
import { subscribeStudentAttendances } from '@/services/attendance-service';
import {
  LeaveRequestDocument,
  subscribeStudentLeaveRequests,
} from '@/services/leave-service';
import { subscribeSessions } from '@/services/session-service';
import { AttendanceDocument, RiwayatItem, SessionDocument } from '@/types/praktikum';
// Mengimpor komponen badge/empty state, context auth & praktikum, listener Firestore presensi/izin/sesi, dan tipe data.

type ActiveTab = 'presensi' | 'izin';
// Tipe tab aktif antara riwayat presensi dan daftar permohonan izin.

export default function PraktikanRiwayatScreen() {
  // Komponen layar riwayat kehadiran presensi dan status permohonan izin milik praktikan.
  const { user, userDoc } = useAuth();
  // Mengambil data akun autentikasi dan dokumen profil praktikan aktif.
  const { currentPraktikan, getRiwayatPraktikan, sesiList: dummySesi } = usePraktikum();
  // Mengambil data praktikan lokal, helper riwayat fallback, dan daftar sesi dummy.

  const studentId = userDoc?.uid || user?.uid || currentPraktikan?.id;
  // Menentukan ID praktikan aktif dari Firestore, Firebase Auth, atau fallback lokal.

  const [activeTab, setActiveTab] = useState<ActiveTab>('presensi');
  // State untuk menyimpan tab aktif yang sedang ditampilkan ('presensi' atau 'izin').
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequestDocument[]>([]);
  // State daftar permohonan izin milik praktikan secara real-time.
  const [firestoreAttendances, setFirestoreAttendances] = useState<AttendanceDocument[]>([]);
  // State daftar catatan presensi milik praktikan dari Firestore.
  const [firestoreSessions, setFirestoreSessions] = useState<SessionDocument[]>([]);
  // State daftar seluruh sesi praktikum dari Firestore untuk pencocokan jadwal.
  const [sessionsLoaded, setSessionsLoaded] = useState(false);
  // State penanda apakah listener sesi Firestore sudah selesai memuat data awal.

  // State Modal Detail Pop-up
  const [selectedLeaveModal, setSelectedLeaveModal] = useState<LeaveRequestDocument | null>(null);
  // State untuk menyimpan item permohonan izin yang sedang dibuka pada modal detail.
  const [selectedPresensiModal, setSelectedPresensiModal] = useState<RiwayatItem | null>(null);
  // State untuk menyimpan item riwayat presensi yang sedang dibuka pada modal detail.

  const selectedPresensiLeave = useMemo(() => {
    if (!selectedPresensiModal || selectedPresensiModal.attendanceStatus !== 'izin') {
      return undefined;
    }
    return (
      leaveRequests.find(
        (l) => l.sessionId === selectedPresensiModal.sesiId && l.status === 'disetujui'
      ) ?? leaveRequests.find((l) => l.sessionId === selectedPresensiModal.sesiId)
    );
  }, [selectedPresensiModal, leaveRequests]);

  const selectedPresensiAttendanceTimestamp = useMemo(() => {
    if (!selectedPresensiModal) return undefined;
    return firestoreAttendances.find((a) => a.id === selectedPresensiModal.id)?.timestamp;
  }, [selectedPresensiModal, firestoreAttendances]);

  // Subscribe ke pengajuan izin praktikan, riwayat presensi, dan data sesi secara real-time
  useEffect(() => {
    // Efek untuk berlangganan koleksi sesi, permohonan izin, dan presensi praktikan di Firestore.
    const unsubSessions = subscribeSessions(
      (items) => {
        setFirestoreSessions(items);
        // Menyimpan daftar sesi praktikum terbaru.
        setSessionsLoaded(true);
        // Menandai pemuatan data sesi selesai.
      },
      () => {
        setSessionsLoaded(true);
        // Tetap menandai selesai muat jika listener sesi mengalami galat.
      }
    );

    if (!studentId) {
      return () => {
        unsubSessions();
        // Menghentikan listener sesi jika studentId belum tersedia.
      };
    }

    const unsubLeaves = subscribeStudentLeaveRequests(
      studentId,
      (data) => {
        setLeaveRequests(data);
        // Memperbarui daftar permohonan izin praktikan secara real-time.
      },
      userDoc?.nim
    );

    const unsubAttendances = subscribeStudentAttendances(
      studentId,
      (items) => {
        setFirestoreAttendances(items);
        // Memperbarui daftar kehadiran presensi praktikan secara real-time.
      }
    );

    return () => {
      unsubSessions();
      unsubLeaves();
      unsubAttendances();
      // Membersihkan seluruh listener Firestore saat komponen unmount atau dependensi berubah.
    };
  }, [studentId, userDoc?.nim]);

  const allSessions = useMemo(
    () => (user || sessionsLoaded ? firestoreSessions : dummySesi),
    [firestoreSessions, dummySesi, user, sessionsLoaded]
  );
  // Menentukan daftar sesi utama dari Firestore atau fallback ke data dummy.

  const studentLabId = userDoc?.labId?.trim() || '';
  // Mengambil ID laboratorium milik praktikan.
  const studentClassUpper = (userDoc?.kelas ?? '')
    .replace(/[^A-Za-z]/g, '')
    .slice(-1)
    .toUpperCase();
  // Mengekstrak huruf kode kelas praktikan dalam huruf kapital untuk penyaringan sesi.

  const effectiveSessions = useMemo(() => {
    // Menyaring sesi praktikum agar sesuai dengan lab dan kelas praktikan.
    if (userDoc && !studentLabId) return [];
    // Mengembalikan kosong jika pengguna terdaftar belum memiliki labId.
    return allSessions.filter((s) => {
      const sLabId = 'labId' in s && s.labId ? String(s.labId).trim() : '';
      // Mengambil ID lab milik sesi saat ini.
      if (studentLabId && sLabId !== studentLabId) return false;
      // Menyaring keluar sesi dari lab yang berbeda.
      const sClass = s.kelas.replace(/[^A-Za-z]/g, '').slice(-1).toUpperCase();
      // Mengekstrak kode kelas sesi.
      if (studentClassUpper && sClass && sClass !== studentClassUpper) return false;
      // Menyaring keluar sesi dari kelas yang berbeda.
      return true;
      // Menyertakan sesi yang sesuai cakupan praktikan.
    });
  }, [allSessions, studentLabId, studentClassUpper, userDoc]);

  const riwayatList: RiwayatItem[] = useMemo(() => {
    // Menggabungkan data presensi Firestore dengan metadata sesi menjadi daftar RiwayatItem.
    if (user || firestoreAttendances.length > 0) {
      return firestoreAttendances.map((att) => {
        const sesi = allSessions.find((s) => s.id === att.sessionId);
        // Mencari detail sesi praktikum yang berpasangan dengan catatan presensi.
        return {
          id: att.id,
          sesiId: att.sessionId,
          praktikanId: att.studentId,
          waktuKehadiran: att.waktuKehadiran,
          attendanceStatus: att.attendanceStatus ?? 'hadir',
          lateMinutes: att.lateness?.minutesAfterStart,
          fineId: att.fineId,
          sesi: sesi,
        } as RiwayatItem;
        // Membentuk objek riwayat presensi terstruktur untuk dirender di daftar.
      });
    }
    if (currentPraktikan) {
      return getRiwayatPraktikan(currentPraktikan.id);
      // Menggunakan data riwayat lokal jika pengguna tidak login dengan Firebase.
    }
    return [];
    // Mengembalikan daftar kosong jika tidak ada sumber data presensi.
  }, [user, firestoreAttendances, allSessions, currentPraktikan, getRiwayatPraktikan]);

  const scopedSessions = effectiveSessions;
  // Alias daftar sesi yang sudah tersaring untuk perhitungan statistik kehadiran.

  const totalHadir = riwayatList.filter((r) => r.attendanceStatus !== 'izin').length;
  // Menghitung jumlah sesi yang benar-benar dihadiri (tidak termasuk status izin).
  const totalSesiTersedia = Math.max(scopedSessions.length, totalHadir);
  // Menentukan pembagi total sesi agar tidak lebih kecil dari jumlah hadir.
  const persentase =
    totalSesiTersedia > 0
      ? Math.min(100, Math.round((totalHadir / totalSesiTersedia) * 100))
      : 0;
  // Menghitung persentase keaktifan kehadiran praktikan dibatasi maksimal 100%.

  const presensiListRef = useRef<FlatList<RiwayatItem>>(null);
  const leaveListRef = useRef<FlatList<LeaveRequestDocument>>(null);
  const riwayatPagination = usePagination(riwayatList, DEFAULT_PAGE_SIZE, activeTab);
  const leavePagination = usePagination(leaveRequests, DEFAULT_PAGE_SIZE, activeTab);

  // Statistik Izin
  const leaveStats = useMemo(() => {
    // Menghitung ringkasan jumlah permohonan izin berdasarkan status verifikasi.
    const total = leaveRequests.length;
    const menunggu = leaveRequests.filter((r) => r.status === 'menunggu').length;
    const disetujui = leaveRequests.filter((r) => r.status === 'disetujui').length;
    const ditolak = leaveRequests.filter((r) => r.status === 'ditolak').length;
    return { total, menunggu, disetujui, ditolak };
    // Mengembalikan objek metrik total, menunggu, disetujui, dan ditolak.
  }, [leaveRequests]);

  const formatDate = (isoString?: string) => {
    // Helper untuk memformat timestamp ISO menjadi format tanggal dan waktu lokal Indonesia.
    if (!isoString) return '-';
    // Mengembalikan tanda strip jika string tanggal kosong.
    try {
      const d = new Date(isoString);
      return d.toLocaleDateString('id-ID', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
      // Memformat objek Date ke format ringkas berbahasa Indonesia.
    } catch {
      return isoString;
      // Mengembalikan string asli jika proses parsing tanggal gagal.
    }
  };

  // Render Kartu Presensi
  const renderPresensiItem = ({ item }: { item: RiwayatItem }) => {
    // Fungsi render kartu untuk setiap item riwayat kehadiran presensi pada FlatList.
    return (
      <Pressable
        style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
        onPress={() => setSelectedPresensiModal(item)}
        accessibilityRole="button"
        accessibilityLabel={`Riwayat presensi ${item.sesi?.praktikum ?? 'Praktikum'}`}>
        {/* Kartu interaktif yang membuka modal bukti kehadiran presensi saat ditekan. */}
        <View style={styles.cardHeader}>
          <Text style={styles.praktikumTitle}>
            {item.sesi?.praktikum ?? 'Praktikum'}
          </Text>
          <View style={styles.headerBadges}>
            <View>
              <StatusBadge status={item.attendanceStatus ?? 'hadir'} size="small" />
            </View>
            {item.sesi?.kelas ? (
              <View style={styles.kelasChip}>
                <Text style={styles.kelasText}>{item.sesi.kelas}</Text>
              </View>
            ) : null}
          </View>
        </View>

        {item.sesi?.materi ? (
          <Text style={styles.materiText} numberOfLines={2}>
            {item.sesi.materi}
          </Text>
        ) : null}

        <View style={styles.divider} />

        <View style={styles.detailsRow}>
          {/* Baris informasi jadwal sesi praktikum. */}
          <View style={styles.detailItem}>
            <Text style={styles.detailLabel}>Jadwal Sesi:</Text>
            <Text style={styles.detailValue}>
              {item.sesi?.tanggal && item.sesi?.waktuMulai && item.sesi?.waktuSelesai
                ? `${item.sesi.tanggal} • ${item.sesi.waktuMulai} - ${item.sesi.waktuSelesai} WIB`
                : `Sesi ${item.sesiId}`}
            </Text>
          </View>
        </View>

        <View
          style={[
            styles.timestampContainer,
            item.attendanceStatus === 'izin' && styles.timestampContainerIzin,
            item.attendanceStatus === 'terlambat' && styles.timestampContainerLate,
          ]}>
          {/* Kotak sorotan waktu presensi tercatat atau keterangan izin disetujui. */}
          <View style={{ flex: 1 }}>
            <Text
              style={[
                styles.timestampLabel,
                item.attendanceStatus === 'izin' && { color: '#1D4ED8' },
                item.attendanceStatus === 'terlambat' && { color: '#B45309' },
              ]}>
              {item.attendanceStatus === 'izin'
                ? 'Status Kehadiran:'
                : 'Waktu Presensi Tercatat:'}
            </Text>
            <Text
              style={[
                styles.timestampValue,
                item.attendanceStatus === 'izin' && { color: '#1E40AF' },
                item.attendanceStatus === 'terlambat' && { color: '#92400E' },
              ]}>
              {item.attendanceStatus === 'izin'
                ? 'Tidak Hadir dengan Izin (Disetujui)'
                : item.waktuKehadiran}
            </Text>
          </View>
        </View>
      </Pressable>
    );
  };

  // Render Kartu Permohonan Izin
  const renderLeaveItem = ({ item }: { item: LeaveRequestDocument }) => {
    // Fungsi render kartu untuk setiap item permohonan izin pada FlatList.
    const isPending = item.status === 'menunggu';
    // Penanda status permohonan izin masih menunggu verifikasi.
    const isApproved = item.status === 'disetujui';
    // Penanda status permohonan izin telah disetujui.
    const isRejected = item.status === 'ditolak';
    // Penanda status permohonan izin ditolak.

    return (
      <View style={styles.card}>
        {/* Kartu permohonan izin dengan pratinjau lampiran dan tombol lihat detail tanpa nested button. */}
        <Pressable
          style={({ pressed }) => [styles.cardHeader, pressed && styles.cardPressed]}
          onPress={() => setSelectedLeaveModal(item)}
          accessibilityRole="button"
          accessibilityLabel={`Buka detail pengajuan izin ${item.sessionName}`}>
          <Text style={styles.praktikumTitle}>{item.sessionName}</Text>

          {/* Badge Kelas & Status di Kanan */}
          <View style={styles.headerBadges}>
            <View
              style={[
                styles.leaveStatusPill,
                { alignSelf: 'flex-end' },
                isPending && styles.leaveStatusPending,
                isApproved && styles.leaveStatusApproved,
                isRejected && styles.leaveStatusRejected,
              ]}>
              <Text
                style={[
                  styles.leaveStatusText,
                  isPending && { color: '#B45309' },
                  isApproved && { color: '#1E40AF' },
                  isRejected && { color: '#B91C1C' },
                ]}>
                {isPending && 'Menunggu Verifikasi'}
                {isApproved && 'Izin Disetujui'}
                {isRejected && 'Izin Ditolak'}
              </Text>
            </View>
            {item.studentClass ? (
              <View style={styles.kelasChip}>
                <Text style={styles.kelasText}>
                  {item.studentClass.toLowerCase().startsWith('kelas')
                    ? item.studentClass
                    : `Kelas ${item.studentClass}`}
                </Text>
              </View>
            ) : null}
          </View>
        </Pressable>

        {/* Alasan Tertulis */}
        <View style={styles.leaveReasonBox}>
          {/* Kotak teks alasan pengajuan beserta tautan berkas pendukung jika tersedia. */}
          <Text style={styles.leaveReasonLabel}>Alasan Pengajuan:</Text>
          <Text style={styles.leaveReasonText}>{item.alasan}</Text>

          {item.lampiranUrl ? (
            <LeaveAttachmentViewer
              url={item.lampiranUrl}
              fileName={item.lampiranName}
              mimeType={item.lampiranMimeType}
              sizeBytes={item.lampiranSizeBytes}
              accentColor="#EA580C"
            />
          ) : null}
        </View>

        {/* Badge Rekomendasi AI */}
        <View style={styles.aiBadgeRow}>
          {/* Baris tampilan hasil kategori dan tingkat keyakinan klasifikasi AI. */}
          <Text style={styles.aiBadgeTitle}>Kategori Izin:</Text>
          <AICategoryBadge
            category={item.aiClassification.category}
            confidence={item.aiClassification.confidence}
            size="small"
          />
        </View>

        {item.aiClassification.rawSummary ? (
          <Text style={styles.aiSummaryHint}>{item.aiClassification.rawSummary}</Text>
        ) : null}

        {/* Catatan Asisten jika Ditolak atau Disetujui */}
        {!isPending && (
          <View
            style={[
              styles.decisionBox,
              isApproved ? styles.decisionBoxApproved : styles.decisionBoxRejected,
            ]}>
            {/* Kotak hasil keputusan dan catatan peninjauan dari asisten praktikum. */}
            <Text
              style={[
                styles.decisionTitle,
                isApproved ? { color: '#15803D' } : { color: '#B91C1C' },
              ]}>
              Keputusan Asprak: {isApproved ? 'DISETUJUI' : 'DITOLAK'}
            </Text>
            {item.reviewerName ? (
              <Text style={styles.decisionMeta}>
                Ditinjau oleh: {item.reviewerName} • {formatDate(item.reviewedAt)} WIB
              </Text>
            ) : null}
            {item.reviewNotes ? (
              <Text style={styles.decisionNotes}>
                Catatan Asprak: {`"${item.reviewNotes}"`}
              </Text>
            ) : null}
          </View>
        )}

        <View style={styles.divider} />

        <View style={styles.leaveMetaRow}>
          <Text style={styles.leaveMetaText}>
            Diajukan: {formatDate(item.createdAt)} WIB
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Lihat detail izin ${item.sessionName}`}
            onPress={() => setSelectedLeaveModal(item)}
            style={({ pressed }) => [styles.leaveDetailBtn, pressed && styles.cardPressed]}>
            <Text style={styles.leaveDetailBtnText}>Lihat Detail</Text>
          </Pressable>
        </View>
      </View>
    );
  };

  const renderHeader = () => (
    // Fungsi render header FlatList berisi judul, tab switcher, dan kartu metrik ringkasan.
    <View style={styles.header}>
      {/* Bagian header layar riwayat & izin praktikum. */}
      <Text style={styles.headerTitle}>Riwayat & Izin Praktikum</Text>

      {/* Segmented Switcher Navigasi: Presensi vs Permohonan Izin */}
      <View style={styles.segmentedContainer}>
        {/* Tombol tab tersegmentasi untuk berpindah antara daftar presensi dan permohonan izin. */}
        <Pressable
          accessibilityRole="tab"
          onPress={() => setActiveTab('presensi')}
          style={[
            styles.segmentButton,
            activeTab === 'presensi' && styles.segmentButtonActive,
          ]}>
          <Text
            style={[
              styles.segmentText,
              activeTab === 'presensi' && styles.segmentTextActive,
            ]}>
            Kehadiran Presensi ({totalHadir})
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="tab"
          onPress={() => setActiveTab('izin')}
          style={[
            styles.segmentButton,
            activeTab === 'izin' && styles.segmentButtonActive,
          ]}>
          <Text
            style={[
              styles.segmentText,
              activeTab === 'izin' && styles.segmentTextActive,
            ]}>
            Permohonan Izin ({leaveStats.total})
          </Text>
        </Pressable>
      </View>

      {/* Overview Cards sesuai Tab */}
      {activeTab === 'presensi' ? (
        <View style={styles.metricsGrid}>
          {/* Grid metrik ringkasan kehadiran: sesi dihadiri, total sesi, dan persentase keaktifan. */}
          <View style={styles.metricCard}>
            <Text style={[styles.metricVal, { color: '#EA580C' }]}>{totalHadir}</Text>
            <Text style={styles.metricLbl}>Sesi Dihadiri</Text>
            <Text style={styles.metricDesc}>Tercatat Hadir</Text>
          </View>

          <View style={styles.metricCard}>
            <Text style={styles.metricVal}>{totalSesiTersedia}</Text>
            <Text style={styles.metricLbl}>Total Sesi</Text>
            <Text style={styles.metricDesc}>Jadwal Praktikum</Text>
          </View>

          <View style={[styles.metricCard, styles.metricCardActive]}>
            <Text style={[styles.metricVal, { color: '#16A34A' }]}>{persentase}%</Text>
            <Text style={styles.metricLbl}>Keaktifan</Text>
            <Text style={styles.metricDesc}>Persentase Hadir</Text>
          </View>
        </View>
      ) : (
        <View style={styles.leaveSectionWrap}>
          {/* Bagian ringkasan statistik permohonan izin dan tombol pintasan ajukan izin baru. */}
          <View style={styles.metricsGrid}>
            <View style={styles.metricCard}>
              <Text style={styles.metricVal}>{leaveStats.total}</Text>
              <Text style={styles.metricLbl}>Total Permohonan</Text>
              <Text style={styles.metricDesc}>Diajukan</Text>
            </View>

            <View
              style={[
                styles.metricCard,
                leaveStats.menunggu > 0 && styles.metricCardPending,
              ]}>
              <Text
                style={[
                  styles.metricVal,
                  { color: leaveStats.menunggu > 0 ? '#D97706' : '#0F172A' },
                ]}>
                {leaveStats.menunggu}
              </Text>
              <Text style={styles.metricLbl}>Menunggu</Text>
              <Text style={styles.metricDesc}>Sedang Diverifikasi</Text>
            </View>

            <View style={styles.metricCard}>
              <Text style={[styles.metricVal, { color: '#2563EB' }]}>
                {leaveStats.disetujui}
              </Text>
              <Text style={styles.metricLbl}>Disetujui</Text>
              <Text style={styles.metricDesc}>Status Izin Sah</Text>
            </View>

            <View style={styles.metricCard}>
              <Text style={[styles.metricVal, { color: '#DC2626' }]}>
                {leaveStats.ditolak}
              </Text>
              <Text style={styles.metricLbl}>Ditolak</Text>
              <Text style={styles.metricDesc}>Perlu Evaluasi</Text>
            </View>
          </View>

          {/* Tombol Ajukan Izin Baru */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Ajukan Izin Praktikum Baru"
            onPress={() => router.push('/praktikan/pengajuan-izin')}
            style={({ pressed }) => [styles.newLeaveButton, pressed && styles.cardPressed]}>
            <Text style={styles.newLeaveButtonText}>+ Ajukan Izin Praktikum Baru</Text>
          </Pressable>
        </View>
      )}
    </View>
  );

  return (
    <View style={styles.container}>
      {/* Kontainer utama layar riwayat praktikan. */}
      {activeTab === 'presensi' ? (
        <Animated.View style={[{ flex: 1 }, riwayatPagination.transitionStyle]}>
          <FlatList
            ref={presensiListRef}
            data={riwayatPagination.paginatedItems}
            extraData={riwayatPagination.page}
            initialNumToRender={DEFAULT_PAGE_SIZE}
            maxToRenderPerBatch={DEFAULT_PAGE_SIZE}
            windowSize={5}
            keyExtractor={(item) => item.id}
            renderItem={renderPresensiItem}
            ListHeaderComponent={renderHeader}
            ListFooterComponent={
              <PaginationControls
                page={riwayatPagination.page}
                totalPages={riwayatPagination.totalPages}
                totalItems={riwayatPagination.totalItems}
                startIndex={riwayatPagination.startIndex}
                endIndex={riwayatPagination.endIndex}
                accentColor="#EA580C"
                itemLabel="riwayat"
                onPageChange={(next) => riwayatPagination.setPageAndScrollTop(next, presensiListRef)}
              />
            }
            contentContainerStyle={styles.listContainer}
            onScroll={(e) => notifyHeaderScroll(e.nativeEvent.contentOffset.y)}
            scrollEventThrottle={16}
            showsVerticalScrollIndicator={false}
            ListEmptyComponent={
              <EmptyState
                title="Belum Ada Riwayat Presensi"
                message={`Praktikan ${currentPraktikan?.nama ?? ''} belum memiliki catatan presensi. Buka tab Jadwal untuk melakukan presensi pada sesi yang sedang dibuka.`}
                actionText="Lihat Jadwal Praktikum"
                onAction={() => router.push('/praktikan/jadwal')}
              />
            }
          />
        </Animated.View>
      ) : (
        <Animated.View style={[{ flex: 1 }, leavePagination.transitionStyle]}>
          <FlatList
            ref={leaveListRef}
            data={leavePagination.paginatedItems}
            extraData={leavePagination.page}
            initialNumToRender={DEFAULT_PAGE_SIZE}
            maxToRenderPerBatch={DEFAULT_PAGE_SIZE}
            windowSize={5}
            keyExtractor={(item) => item.id}
            renderItem={renderLeaveItem}
            ListHeaderComponent={renderHeader}
            ListFooterComponent={
              <PaginationControls
                page={leavePagination.page}
                totalPages={leavePagination.totalPages}
                totalItems={leavePagination.totalItems}
                startIndex={leavePagination.startIndex}
                endIndex={leavePagination.endIndex}
                accentColor="#EA580C"
                itemLabel="izin"
                onPageChange={(next) => leavePagination.setPageAndScrollTop(next, leaveListRef)}
              />
            }
            contentContainerStyle={styles.listContainer}
            onScroll={(e) => notifyHeaderScroll(e.nativeEvent.contentOffset.y)}
            scrollEventThrottle={16}
            showsVerticalScrollIndicator={false}
            ListEmptyComponent={
              <EmptyState
                title="Belum Ada Permohonan Izin"
                message="Anda belum pernah mengajukan izin ketidakhadiran praktikum. Jika berhalangan hadir pada sesi mendatang, ajukan izin melalui formulir resmi."
                actionText="+ Ajukan Izin Sekarang"
                onAction={() => router.push('/praktikan/pengajuan-izin')}
              />
            }
          />
        </Animated.View>
      )}

      {/* Modal Popup Detail Permohonan Izin (Issue 7) */}
      <Modal
        visible={Boolean(selectedLeaveModal)}
        transparent
        animationType="fade"
        onRequestClose={() => setSelectedLeaveModal(null)}>
        {/* Modal detail lengkap permohonan izin mencakup status, alasan, analisis AI, keputusan asprak, dan lampiran. */}
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeaderRow}>
              <View style={styles.modalHeaderLeft}>
                <View style={styles.modalBadge}>
                  <Text style={styles.modalBadgeText}>DETAIL PERMOHONAN IZIN</Text>
                </View>
                <Text style={styles.modalTitle} numberOfLines={2}>
                  {selectedLeaveModal?.sessionName}
                </Text>
                <Text style={styles.modalSub}>
                  Kelas {selectedLeaveModal?.studentClass} • Diajukan {formatDate(selectedLeaveModal?.createdAt)} WIB
                </Text>
              </View>
              <Pressable
                style={styles.modalCloseBtn}
                onPress={() => setSelectedLeaveModal(null)}
                hitSlop={8}>
                <Text style={styles.modalCloseText}>✕</Text>
              </Pressable>
            </View>

            <ScrollView style={styles.modalBody} showsVerticalScrollIndicator={false}>
              {/* Konten detail permohonan izin yang dapat digulir di dalam modal. */}
              {/* Status Badge Box */}
              <View style={styles.modalStatusBox}>
                <Text style={styles.modalSectionLabel}>Status Pengajuan:</Text>
                <View
                  style={[
                    styles.leaveStatusPill,
                    selectedLeaveModal?.status === 'menunggu' && styles.leaveStatusPending,
                    selectedLeaveModal?.status === 'disetujui' && styles.leaveStatusApproved,
                    selectedLeaveModal?.status === 'ditolak' && styles.leaveStatusRejected,
                  ]}>
                  <Text
                    style={[
                      styles.leaveStatusText,
                      selectedLeaveModal?.status === 'menunggu' && { color: '#B45309' },
                      selectedLeaveModal?.status === 'disetujui' && { color: '#1E40AF' },
                      selectedLeaveModal?.status === 'ditolak' && { color: '#B91C1C' },
                    ]}>
                    {selectedLeaveModal?.status === 'menunggu' && 'Menunggu Verifikasi Asprak'}
                    {selectedLeaveModal?.status === 'disetujui' && 'Izin Telah Disetujui'}
                    {selectedLeaveModal?.status === 'ditolak' && 'Izin Tidak Disetujui'}
                  </Text>
                </View>
              </View>

              {/* Alasan */}
              <View style={styles.modalInfoBox}>
                <Text style={styles.modalSectionLabel}>Alasan Ketidakhadiran:</Text>
                <Text style={styles.modalReasonText}>
                  {`"${selectedLeaveModal?.alasan}"`}
                </Text>
              </View>

              {/* Rekomendasi AI */}
              {selectedLeaveModal?.aiClassification ? (
                <View style={styles.modalAiBox}>
                  <Text style={styles.modalSectionLabel}>Ringkasan Klasifikasi Izin:</Text>
                  <View style={styles.modalAiRow}>
                    <AICategoryBadge
                      category={selectedLeaveModal.aiClassification.category}
                      confidence={selectedLeaveModal.aiClassification.confidence}
                      size="small"
                    />
                    <Text style={styles.modalAiConfidence}>
                      Keyakinan: {Math.round((selectedLeaveModal.aiClassification.confidence ?? 0) * 100)}%
                    </Text>
                  </View>
                  {selectedLeaveModal.aiClassification.rawSummary ? (
                    <Text style={styles.modalAiSummary}>
                      {selectedLeaveModal.aiClassification.rawSummary}
                    </Text>
                  ) : null}
                </View>
              ) : null}

              {/* Evaluasi Asisten jika bukan menunggu */}
              {selectedLeaveModal && selectedLeaveModal.status !== 'menunggu' ? (
                <View
                  style={[
                    styles.decisionBox,
                    selectedLeaveModal.status === 'disetujui'
                      ? styles.decisionBoxApproved
                      : styles.decisionBoxRejected,
                  ]}>
                  <Text
                    style={[
                      styles.decisionTitle,
                      selectedLeaveModal.status === 'disetujui'
                        ? { color: '#15803D' }
                        : { color: '#B91C1C' },
                    ]}>
                    Keputusan Asprak: {selectedLeaveModal.status === 'disetujui' ? 'DISETUJUI' : 'DITOLAK'}
                  </Text>
                  {selectedLeaveModal.reviewerName ? (
                    <Text style={styles.decisionMeta}>
                      Diverifikasi oleh: {selectedLeaveModal.reviewerName} • {formatDate(selectedLeaveModal.reviewedAt)} WIB
                    </Text>
                  ) : null}
                  {selectedLeaveModal.reviewNotes ? (
                    <Text style={styles.decisionNotes}>
                      Catatan: {`"${selectedLeaveModal.reviewNotes}"`}
                    </Text>
                  ) : null}
                </View>
              ) : null}

              {/* Lampiran */}
              {selectedLeaveModal?.lampiranUrl ? (
                <View style={styles.modalAttachmentWrap}>
                  <LeaveAttachmentViewer
                    url={selectedLeaveModal.lampiranUrl}
                    fileName={selectedLeaveModal.lampiranName}
                    mimeType={selectedLeaveModal.lampiranMimeType}
                    sizeBytes={selectedLeaveModal.lampiranSizeBytes}
                    accentColor="#EA580C"
                  />
                </View>
              ) : null}
            </ScrollView>

            <View style={styles.modalFooter}>
              <Pressable
                style={styles.modalPrimaryBtn}
                onPress={() => setSelectedLeaveModal(null)}>
                <Text style={styles.modalPrimaryBtnText}>Tutup</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal Popup Detail Presensi Kehadiran */}
      <Modal
        visible={Boolean(selectedPresensiModal)}
        transparent
        animationType="fade"
        onRequestClose={() => setSelectedPresensiModal(null)}>
        {/* Modal bukti kehadiran presensi yang menampilkan status, waktu tercatat, materi, jadwal, dan tombol ke detail sesi. */}
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeaderRow}>
              <View style={styles.modalHeaderLeft}>
                <View
                  style={[
                    styles.modalBadge,
                    selectedPresensiModal?.attendanceStatus === 'izin'
                      ? { backgroundColor: '#EFF6FF', borderColor: '#BFDBFE' }
                      : { backgroundColor: '#F0FDF4', borderColor: '#BBF7D0' },
                  ]}>
                  <Text
                    style={[
                      styles.modalBadgeText,
                      selectedPresensiModal?.attendanceStatus === 'izin'
                        ? { color: '#1D4ED8' }
                        : { color: '#16A34A' },
                    ]}>
                    {selectedPresensiModal?.attendanceStatus === 'izin'
                      ? 'BUKTI IZIN DISETUJUI'
                      : 'BUKTI KEHADIRAN PRESENSI'}
                  </Text>
                </View>
                <Text style={styles.modalTitle} numberOfLines={2}>
                  {selectedPresensiModal?.sesi?.praktikum ?? 'Praktikum PPK'}
                </Text>
                <Text style={styles.modalSub}>
                  {selectedPresensiModal?.sesi?.kelas
                    ? selectedPresensiModal.sesi.kelas.toLowerCase().startsWith('kelas')
                      ? selectedPresensiModal.sesi.kelas
                      : `Kelas ${selectedPresensiModal.sesi.kelas}`
                    : '-'}
                </Text>
              </View>
              <Pressable
                style={styles.modalCloseBtn}
                onPress={() => setSelectedPresensiModal(null)}
                hitSlop={8}>
                <Text style={styles.modalCloseText}>✕</Text>
              </Pressable>
            </View>

            <ScrollView style={styles.modalBody} showsVerticalScrollIndicator={false}>
              {/* Konten informasi bukti kehadiran presensi di dalam modal. */}
              <View style={styles.modalStatusBox}>
                <Text style={styles.modalSectionLabel}>Status Presensi:</Text>
                <StatusBadge
                  status={selectedPresensiModal?.attendanceStatus ?? 'hadir'}
                  size="small"
                />
              </View>

              <View style={styles.modalInfoBox}>
                <Text style={styles.modalSectionLabel}>
                  {selectedPresensiModal?.attendanceStatus === 'izin'
                    ? 'Waktu Izin Disetujui:'
                    : 'Waktu Kehadiran Tercatat:'}
                </Text>
                <Text style={styles.modalReasonText}>
                  {selectedPresensiModal?.attendanceStatus === 'izin'
                    ? selectedPresensiLeave?.reviewedAt
                      ? `${formatDate(selectedPresensiLeave.reviewedAt)} WIB`
                      : selectedPresensiModal?.waktuKehadiran &&
                        selectedPresensiModal.waktuKehadiran !== '-'
                      ? selectedPresensiModal.waktuKehadiran
                      : selectedPresensiAttendanceTimestamp
                      ? `${formatDate(new Date(selectedPresensiAttendanceTimestamp).toISOString())} WIB`
                      : '-'
                    : selectedPresensiModal?.waktuKehadiran}
                </Text>
              </View>

              {selectedPresensiModal?.sesi?.materi ? (
                <View style={styles.modalInfoBox}>
                  <Text style={styles.modalSectionLabel}>Materi Praktikum:</Text>
                  <Text style={styles.modalReasonText}>
                    {selectedPresensiModal.sesi.materi}
                  </Text>
                </View>
              ) : null}

              <View style={styles.modalInfoBox}>
                <Text style={styles.modalSectionLabel}>Jadwal & Ruangan:</Text>
                <Text style={styles.modalSubText}>
                  Tanggal: {selectedPresensiModal?.sesi?.tanggal}
                </Text>
                <Text style={styles.modalSubText}>
                  Waktu: {selectedPresensiModal?.sesi?.waktuMulai} - {selectedPresensiModal?.sesi?.waktuSelesai} WIB
                </Text>
                <Text style={styles.modalSubText}>
                  Ruangan: {selectedPresensiModal?.sesi?.ruang || 'Lab Komputasi'}
                </Text>
              </View>

              {selectedPresensiLeave?.alasan ? (
                <View style={styles.modalInfoBox}>
                  <Text style={styles.modalSectionLabel}>Alasan Izin:</Text>
                  <Text style={styles.modalReasonText}>
                    {`"${selectedPresensiLeave.alasan}"`}
                  </Text>
                </View>
              ) : null}

              {selectedPresensiLeave?.lampiranUrl ? (
                <View style={styles.modalAttachmentWrap}>
                  <LeaveAttachmentViewer
                    url={selectedPresensiLeave.lampiranUrl}
                    fileName={selectedPresensiLeave.lampiranName}
                    mimeType={selectedPresensiLeave.lampiranMimeType}
                    sizeBytes={selectedPresensiLeave.lampiranSizeBytes}
                    accentColor="#EA580C"
                  />
                </View>
              ) : null}
            </ScrollView>

            <View style={styles.modalFooter}>
              <Pressable
                style={styles.modalSecondaryBtn}
                onPress={() => {
                  const sId = selectedPresensiModal?.sesiId;
                  setSelectedPresensiModal(null);
                  if (sId) {
                    router.push({
                      pathname: '/praktikan/detail-sesi/[id]',
                      params: { id: sId },
                    });
                  }
                }}>
                <Text style={styles.modalSecondaryBtnText}>Lihat Detail Sesi</Text>
              </Pressable>
              <Pressable
                style={styles.modalPrimaryBtn}
                onPress={() => setSelectedPresensiModal(null)}>
                <Text style={styles.modalPrimaryBtnText}>Tutup</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  // Kumpulan gaya tata letak daftar riwayat presensi, tab switcher, kartu metrik, kartu izin, dan modal detail.
  container: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  listContainer: {
    width: '100%',
    maxWidth: 960,
    alignSelf: 'center',
    paddingHorizontal: Platform.OS === 'web' ? 20 : 14,
    paddingTop: 16,
    paddingBottom: 90,
    gap: 14,
  },
  header: {
    marginBottom: 8,
    gap: 14,
  },
  eyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  eyebrowBadge: {
    backgroundColor: '#FFF7ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 16,
  },
  eyebrowText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#EA580C',
    letterSpacing: 0.5,
  },
  liveTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 16,
  },
  liveTagText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#065F46',
  },
  headerTitle: {
    fontSize: 22,
    fontWeight: '700',
    color: '#0F172A',
    letterSpacing: -0.3,
  },
  headerSubtitle: {
    fontSize: 14,
    lineHeight: 22,
    color: '#64748B',
  },
  segmentedContainer: {
    flexDirection: 'row',
    backgroundColor: '#F1F5F9',
    borderRadius: 12,
    padding: 4,
    gap: 4,
  },
  segmentButton: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentButtonActive: {
    backgroundColor: '#FFFFFF',
    shadowColor: '#0F172A',
    shadowOpacity: 0.06,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 4,
    elevation: 2,
  },
  segmentText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#64748B',
  },
  segmentTextActive: {
    color: '#EA580C',
    fontWeight: '700',
  },
  leaveSectionWrap: {
    gap: 12,
  },
  newLeaveButton: {
    backgroundColor: '#EA580C',
    borderRadius: 10,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  newLeaveButtonText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  metricsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginTop: 4,
  },
  metricCard: {
    flexBasis: '47%',
    flexGrow: 1,
    flexShrink: 0,
    minWidth: 140,
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 3,
    shadowColor: '#000000',
    shadowOpacity: 0.03,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 6,
    elevation: 1,
  },
  metricCardActive: {
    borderColor: '#BBF7D0',
    backgroundColor: '#F0FDF4',
  },
  metricCardPending: {
    borderColor: '#FDE68A',
    backgroundColor: '#FFFBEB',
  },
  metricVal: {
    fontSize: 24,
    fontWeight: '700',
    color: '#0F172A',
    letterSpacing: -0.5,
  },
  metricLbl: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
  },
  metricDesc: {
    fontSize: 11,
    color: '#64748B',
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 6,
    elevation: 1,
    gap: 12,
  },
  cardPressed: {
    opacity: 0.9,
    transform: [{ scale: 0.995 }],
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
    gap: 4,
    flexShrink: 0,
  },
  praktikumTitle: {
    flex: 1,
    flexShrink: 1,
    fontSize: 15,
    fontWeight: '700',
    color: '#0F172A',
    lineHeight: 21,
  },
  kelasChip: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  kelasText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#475569',
  },
  materiText: {
    fontSize: 13,
    color: '#475569',
    lineHeight: 18,
  },
  divider: {
    height: 1,
    backgroundColor: '#F1F5F9',
    marginVertical: 4,
  },
  detailsRow: {
    marginBottom: 4,
  },
  detailItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  detailLabel: {
    fontSize: 12,
    color: '#64748B',
    fontWeight: '500',
  },
  detailValue: {
    fontSize: 12,
    color: '#0F172A',
    fontWeight: '600',
  },
  timestampContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F0FDF4',
    padding: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#DCFCE7',
  },
  timestampContainerIzin: {
    backgroundColor: '#EFF6FF',
    borderColor: '#BFDBFE',
  },
  timestampContainerLate: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
  },
  timestampLabel: {
    fontSize: 11,
    color: '#15803D',
    fontWeight: '600',
  },
  timestampValue: {
    fontSize: 12,
    color: '#15803D',
    fontWeight: '700',
    marginTop: 1,
  },
  leaveStatusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 16,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  leaveStatusPending: {
    backgroundColor: '#FEF3C7',
    borderColor: '#FCD34D',
  },
  leaveStatusApproved: {
    backgroundColor: '#DBEAFE',
    borderColor: '#93C5FD',
  },
  leaveStatusRejected: {
    backgroundColor: '#FEE2E2',
    borderColor: '#FCA5A5',
  },
  leaveStatusText: {
    fontSize: 11,
    fontWeight: '700',
  },
  leaveReasonBox: {
    borderLeftWidth: 3,
    borderLeftColor: '#EA580C',
    paddingLeft: 12,
    gap: 4,
  },
  leaveReasonLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#64748B',
  },
  leaveReasonText: {
    fontSize: 13,
    lineHeight: 20,
    color: '#0F172A',
  },
  aiBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  aiBadgeTitle: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
  },
  aiSummaryHint: {
    fontSize: 12,
    color: '#0F766E',
    lineHeight: 18,
    backgroundColor: '#F0FDFA',
    padding: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#CCFBF1',
  },
  decisionBox: {
    borderRadius: 10,
    borderWidth: 1,
    padding: 12,
    gap: 4,
  },
  decisionBoxApproved: {
    backgroundColor: '#F0FDF4',
    borderColor: '#BBF7D0',
  },
  decisionBoxRejected: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
  },
  decisionTitle: {
    fontSize: 12,
    fontWeight: '700',
  },
  decisionMeta: {
    fontSize: 11,
    color: '#64748B',
  },
  decisionNotes: {
    fontSize: 12,
    color: '#334155',
    fontStyle: 'italic',
    marginTop: 2,
  },
  leaveMetaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  leaveMetaText: {
    fontSize: 11,
    color: '#94A3B8',
  },
  leaveDetailBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#FFF7ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
  },
  leaveDetailBtnText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#EA580C',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 480,
    maxHeight: '85%',
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 20,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 16,
    elevation: 8,
  },
  modalHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 14,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  modalHeaderLeft: {
    flex: 1,
    paddingRight: 12,
  },
  modalBadge: {
    alignSelf: 'flex-start',
    backgroundColor: '#FFF7ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    borderRadius: 20,
    paddingHorizontal: 9,
    paddingVertical: 3,
    marginBottom: 6,
  },
  modalBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#EA580C',
    letterSpacing: 0.5,
  },
  modalTitle: {
    fontSize: 16.5,
    fontWeight: '700',
    color: '#0F172A',
    letterSpacing: -0.2,
  },
  modalSub: {
    fontSize: 11.5,
    color: '#64748B',
    marginTop: 3,
  },
  modalCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalCloseText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#64748B',
  },
  modalBody: {
    marginBottom: 14,
  },
  modalStatusBox: {
    marginBottom: 12,
    gap: 6,
  },
  modalSectionLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
  },
  modalInfoBox: {
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 12,
    marginBottom: 10,
    gap: 4,
  },
  modalReasonText: {
    fontSize: 13,
    color: '#1E293B',
    lineHeight: 19,
    fontStyle: 'italic',
  },
  modalSubText: {
    fontSize: 12,
    color: '#475569',
    lineHeight: 18,
  },
  modalAiBox: {
    backgroundColor: '#F0FDF4',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#BBF7D0',
    padding: 12,
    marginBottom: 10,
    gap: 6,
  },
  modalAiRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  modalAiConfidence: {
    fontSize: 11,
    fontWeight: '700',
    color: '#16A34A',
  },
  modalAiSummary: {
    fontSize: 11.5,
    color: '#15803D',
    lineHeight: 16,
  },
  modalAttachmentWrap: {
    marginBottom: 10,
  },
  modalFooter: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  modalPrimaryBtn: {
    backgroundColor: '#0F172A',
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 18,
    alignItems: 'center',
  },
  modalPrimaryBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  modalSecondaryBtn: {
    backgroundColor: '#FFF7ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 14,
    alignItems: 'center',
  },
  modalSecondaryBtnText: {
    color: '#EA580C',
    fontSize: 13,
    fontWeight: '700',
  },
});
