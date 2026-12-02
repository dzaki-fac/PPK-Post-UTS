import React, { useEffect, useMemo, useState } from 'react';
import { notifyHeaderScroll } from '@/utils/header-scroll';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
// Mengimpor hooks React, helper notifikasi scroll header, dan komponen UI inti React Native.

import { ConfirmationModal } from '@/components/confirmation-modal';
import { EmptyState } from '@/components/empty-state';
import { SesiCard } from '@/components/sesi-card';
import {
  MAX_GRACE_MINUTES,
  MAX_RADIUS_METER,
  MIN_GRACE_MINUTES,
  MIN_RADIUS_METER,
} from '@/constants/praktikum-config';
import { Colors } from '@/constants/theme';
import { useAuth } from '@/context/auth-context';
import { normalizeClassCode } from '@/services/attendance-service';
import { buildFallbackDefaultLabs, subscribeLabs } from '@/services/lab-service';
import {
  createSession,
  deleteSession,
  subscribeSessions,
  updateSession,
} from '@/services/session-service';
import { LabLocationDocument, SessionDocument, SessionStatus } from '@/types/praktikum';
import { toWibDateString } from '@/utils/wib';
// Mengimpor komponen kartu/modal sesi, konstanta batas konfigurasi, tema, konteks auth, layanan Firestore lab/sesi, tipe data, dan utilitas tanggal WIB.

type FilterType = 'semua' | SessionStatus;
// Tipe filter untuk menyaring daftar sesi berdasarkan status presensi atau semua status.
type ClassFilterType = 'semua' | 'A' | 'B';
// Tipe filter untuk menyaring daftar sesi berdasarkan kode kelas praktikum.

export default function AslabJadwalScreen() {
  // Komponen halaman manajemen jadwal sesi praktikum (lihat, filter, tambah, ubah, dan hapus sesi) untuk Aslab.
  const { userDoc } = useAuth();
  // Mengambil data profil Aslab yang sedang login untuk cakupan mata kuliah dan identitas pembuat sesi.
  const [sessions, setSessions] = useState<SessionDocument[]>([]);
  // Menyimpan seluruh daftar dokumen sesi praktikum yang disinkronkan secara realtime.
  const [labs, setLabs] = useState<LabLocationDocument[]>([]);
  // Menyimpan daftar lokasi laboratorium yang tersedia untuk filter dan pemilihan ruang sesi.
  const [loading, setLoading] = useState(true);
  // Menandai status pemuatan awal daftar sesi dari Firestore.
  const [filterStatus, setFilterStatus] = useState<FilterType>('semua');
  // Menyimpan nilai filter status sesi aktif ('semua', 'dibuka', 'belum-dibuka', atau 'ditutup').
  const [filterClass, setFilterClass] = useState<ClassFilterType>('semua');
  // Menyimpan nilai filter kelas praktikum yang dipilih.
  const [filterLabId, setFilterLabId] = useState<string>('semua');
  // Menyimpan ID laboratorium yang digunakan untuk memfilter daftar sesi.

  // Form Modal State (Tambah / Edit)
  const [modalVisible, setModalVisible] = useState(false);
  // Mengatur visibilitas modal formulir tambah atau edit jadwal sesi.
  const [editingSession, setEditingSession] = useState<SessionDocument | null>(null);
  // Menyimpan objek sesi yang sedang diedit, atau null apabila modal berada dalam mode tambah baru.
  const [praktikum, setPraktikum] = useState('Praktikum PPK');
  // Menyimpan input nama praktikum pada formulir sesi.
  const [materi, setMateri] = useState('');
  // Menyimpan input judul materi/modul praktikum pada formulir sesi.
  const [kelas, setKelas] = useState<'Kelas A' | 'Kelas B'>('Kelas A');
  // Menyimpan pilihan kelas tujuan sesi praktikum pada formulir.
  const [labId, setLabId] = useState('');
  // Menyimpan ID laboratorium tujuan yang dipilih pada formulir sesi.
  const [tanggal, setTanggal] = useState(() => toWibDateString(new Date()));
  // Menyimpan input tanggal pelaksanaan sesi dengan nilai awal tanggal hari ini (WIB).
  const [waktuMulai, setWaktuMulai] = useState('07:30');
  // Menyimpan input jam mulai sesi dalam format WIB.
  const [waktuSelesai, setWaktuSelesai] = useState('09:30');
  // Menyimpan input jam selesai sesi dalam format WIB.
  const [radiusOverride, setRadiusOverride] = useState('');
  // Menyimpan input opsional batas radius geofencing khusus untuk sesi ini.
  const [graceOverride, setGraceOverride] = useState('');
  // Menyimpan input opsional toleransi keterlambatan (menit) khusus untuk sesi ini.
  const [formError, setFormError] = useState<string | null>(null);
  // Menyimpan pesan kesalahan validasi atau kegagalan simpan pada modal formulir.
  const [saving, setSaving] = useState(false);
  // Menandai proses penyimpanan data sesi ke Firestore sedang berlangsung.

  // Delete Modal State
  const [sessionToDelete, setSessionToDelete] = useState<SessionDocument | null>(null);
  // Menyimpan data sesi yang akan dihapus untuk ditampilkan pada modal konfirmasi.
  const [deleting, setDeleting] = useState(false);
  // Menandai proses penghapusan sesi sedang berjalan.

  useEffect(() => {
    const unsubSessions = subscribeSessions(
      (items) => {
        setSessions(items);
        // Memperbarui state daftar sesi setiap kali ada perubahan data di Firestore.
        setLoading(false);
        // Menghentikan indikator pemuatan setelah data sesi berhasil diterima.
      },
      () => setLoading(false),
      { autoCloseExpired: false }
    );
    // Mendaftarkan listener realtime daftar sesi tanpa menutup otomatis sesi kedaluwarsa dari sisi klien.

    const unsubLabs = subscribeLabs(
      (items) => {
        setLabs(items.length > 0 ? items : buildFallbackDefaultLabs());
        // Mengisi daftar lab dari Firestore atau memakai data fallback bawaan jika masih kosong.
      },
      () => {
        setLabs(buildFallbackDefaultLabs());
        // Menggunakan daftar lab default sebagai cadangan ketika listener lab gagal.
      }
    );
    // Mendaftarkan listener realtime daftar laboratorium dari Firestore.

    return () => {
      unsubSessions();
      unsubLabs();
    };
    // Membersihkan kedua listener Firestore saat halaman jadwal ditutup.
  }, []);

  const managedCourseIds = useMemo(
    () => userDoc?.managedCourseIds ?? [],
    [userDoc?.managedCourseIds]
  );
  // Menurunkan daftar ID mata kuliah yang dikelola oleh Aslab saat ini.

  const scopedLabs = useMemo(() => {
    const active = labs.filter((l) => l.isActive);
    // Menyaring hanya laboratorium yang berstatus aktif.
    if (managedCourseIds.length === 0) return active;
    // Mengembalikan semua lab aktif jika Aslab tidak dibatasi mata kuliah tertentu.
    const set = new Set(managedCourseIds);
    return active.filter((l) => !l.courseId || set.has(l.courseId));
    // Memfilter lab aktif sesuai cakupan mata kuliah yang dikelola Aslab.
  }, [labs, managedCourseIds]);

  const scopedSessions = useMemo(() => {
    if (managedCourseIds.length === 0) return sessions;
    // Mengembalikan seluruh sesi apabila tidak ada pembatasan mata kuliah kelolaan.
    const set = new Set(managedCourseIds);
    return sessions.filter((s) => !s.courseId || set.has(s.courseId));
    // Memfilter daftar sesi agar hanya menampilkan sesi dalam cakupan mata kuliah Aslab.
  }, [sessions, managedCourseIds]);

  const forStatusCounts = useMemo(
    () =>
      scopedSessions.filter((s) => {
        const matchClass = filterClass === 'semua' || normalizeClassCode(s.kelas) === filterClass;
        const matchLab = filterLabId === 'semua' || s.labId === filterLabId;
        return matchClass && matchLab;
      }),
    [scopedSessions, filterClass, filterLabId]
  );
  // Menghitung himpunan sesi terfilter oleh kelas dan lab sebagai dasar angka badge chip filter status.

  const forClassCounts = useMemo(
    () =>
      scopedSessions.filter((s) => {
        const matchStatus = filterStatus === 'semua' || s.status === filterStatus;
        const matchLab = filterLabId === 'semua' || s.labId === filterLabId;
        return matchStatus && matchLab;
      }),
    [scopedSessions, filterStatus, filterLabId]
  );
  // Menghitung himpunan sesi terfilter oleh status dan lab sebagai dasar angka badge chip filter kelas.

  const forLabCounts = useMemo(
    () =>
      scopedSessions.filter((s) => {
        const matchStatus = filterStatus === 'semua' || s.status === filterStatus;
        const matchClass = filterClass === 'semua' || normalizeClassCode(s.kelas) === filterClass;
        return matchStatus && matchClass;
      }),
    [scopedSessions, filterStatus, filterClass]
  );
  // Menghitung himpunan sesi terfilter oleh status dan kelas sebagai dasar angka badge chip filter lab.

  const filteredSessions = useMemo(() => {
    const matched = scopedSessions.filter((s) => {
      const matchStatus = filterStatus === 'semua' || s.status === filterStatus;
      const matchClass = filterClass === 'semua' || normalizeClassCode(s.kelas) === filterClass;
      const matchLab = filterLabId === 'semua' || s.labId === filterLabId;
      return matchStatus && matchClass && matchLab;
    });
    // Menyaring sesi berdasarkan kombinasi aktif dari filter status, kelas, dan laboratorium.
    const statusRank = (status: SessionStatus) =>
      status === 'dibuka' ? 0 : status === 'belum-dibuka' ? 1 : 2;
    // Memberi prioritas urutan tampilan: sesi dibuka terlebih dahulu, lalu belum-dibuka, terakhir ditutup.
    return [...matched].sort((a, b) => {
      const rankDiff = statusRank(a.status) - statusRank(b.status);
      if (rankDiff !== 0) return rankDiff;
      // Mengurutkan berdasarkan prioritas status apabila status kedua sesi berbeda.
      const aTime = a.openedAt || a.updatedAt || a.createdAt;
      const bTime = b.openedAt || b.updatedAt || b.createdAt;
      return bTime.localeCompare(aTime);
      // Pada status yang sama, mengurutkan dari waktu aktivitas terbaru ke terlama.
    });
  }, [scopedSessions, filterStatus, filterClass, filterLabId]);

  const totalSesi = scopedSessions.length;
  // Total keseluruhan sesi dalam cakupan mata kuliah Aslab.
  const totalDibuka = scopedSessions.filter((s) => s.status === 'dibuka').length;
  // Jumlah sesi yang sedang berstatus dibuka.
  const totalBelum = scopedSessions.filter((s) => s.status === 'belum-dibuka').length;
  // Jumlah sesi terjadwal yang belum dibuka.
  const totalDitutup = scopedSessions.filter((s) => s.status === 'ditutup').length;
  // Jumlah sesi yang sudah selesai atau ditutup.

  const openAddModal = () => {
    // Membuka modal formulir dalam mode tambah sesi baru dengan mereset seluruh field ke nilai bawaan.
    setEditingSession(null);
    setPraktikum('Praktikum PPK');
    setMateri('');
    setKelas('Kelas A');
    setLabId(scopedLabs[0]?.id ?? '');
    setTanggal(toWibDateString(new Date()));
    setWaktuMulai('07:30');
    setWaktuSelesai('09:30');
    setRadiusOverride('');
    setGraceOverride('');
    setFormError(null);
    setModalVisible(true);
  };

  const openEditModal = (sesi: SessionDocument) => {
    // Membuka modal formulir dalam mode edit dan mengisi seluruh input dari data sesi terpilih.
    setEditingSession(sesi);
    setPraktikum(sesi.praktikum);
    setMateri(sesi.materi);
    setKelas(sesi.kelas);
    setLabId(sesi.labId || scopedLabs[0]?.id || '');
    setTanggal(sesi.tanggal);
    setWaktuMulai(sesi.waktuMulai);
    setWaktuSelesai(sesi.waktuSelesai);
    setRadiusOverride(
      sesi.radiusOverride !== undefined ? String(sesi.radiusOverride) : ''
    );
    setGraceOverride(
      sesi.graceMinutesOverride !== undefined ? String(sesi.graceMinutesOverride) : ''
    );
    setFormError(null);
    setModalVisible(true);
  };

  const handleSave = async () => {
    // Memvalidasi input formulir lalu menyimpan jadwal sesi baru atau memperbarui sesi yang ada di Firestore.
    setFormError(null);
    if (!materi.trim()) {
      setFormError('Materi praktikum wajib diisi.');
      return;
    }
    // Memastikan kolom materi praktikum tidak kosong sebelum melanjutkan.
    const selectedLab = scopedLabs.find((l) => l.id === labId);
    if (!selectedLab) {
      setFormError('Laboratorium tujuan (labId) wajib dipilih.');
      return;
    }
    // Memastikan laboratorium tujuan yang dipilih valid dan aktif.
    if (!tanggal.trim() || !waktuMulai.trim() || !waktuSelesai.trim()) {
      setFormError('Tanggal, jam mulai, dan jam selesai wajib diisi.');
      return;
    }
    // Memastikan tanggal serta rentang waktu pelaksanaan sesi terisi lengkap.

    let parsedRadius: number | undefined;
    if (radiusOverride.trim()) {
      const n = Number(radiusOverride.trim());
      if (!Number.isFinite(n) || n < MIN_RADIUS_METER || n > MAX_RADIUS_METER) {
        setFormError(
          `Radius khusus sesi harus antara ${MIN_RADIUS_METER} sampai ${MAX_RADIUS_METER} meter.`
        );
        return;
      }
      parsedRadius = Math.round(n);
    }
    // Memvalidasi dan membulatkan nilai radius geofencing khusus jika diisi oleh Aslab.

    let parsedGrace: number | undefined;
    if (graceOverride.trim()) {
      const g = Number(graceOverride.trim());
      if (!Number.isFinite(g) || g < MIN_GRACE_MINUTES || g > MAX_GRACE_MINUTES) {
        setFormError(
          `Toleransi keterlambatan harus antara ${MIN_GRACE_MINUTES} sampai ${MAX_GRACE_MINUTES} menit.`
        );
        return;
      }
      parsedGrace = Math.round(g);
    }
    // Memvalidasi dan membulatkan nilai toleransi keterlambatan khusus jika diisi oleh Aslab.

    setSaving(true);
    // Mengaktifkan status penyimpanan agar tombol submit nonaktif sementara.
    try {
      if (editingSession) {
        await updateSession(editingSession.id, {
          praktikum: praktikum.trim() || 'Praktikum PPK',
          materi: materi.trim(),
          kelas,
          labId: selectedLab.id,
          ruang: selectedLab.nama,
          ...(selectedLab.courseId ? { courseId: selectedLab.courseId } : {}),
          tanggal: tanggal.trim(),
          waktuMulai: waktuMulai.trim(),
          waktuSelesai: waktuSelesai.trim(),
          radiusOverride: parsedRadius ?? null,
          graceMinutesOverride: parsedGrace ?? null,
        });
        // Memperbarui dokumen sesi yang sedang diedit di Firestore beserta field override-nya.
      } else {
        await createSession({
          praktikum: praktikum.trim() || 'Praktikum PPK',
          materi: materi.trim(),
          kelas,
          labId: selectedLab.id,
          ruang: selectedLab.nama,
          ...(selectedLab.courseId ? { courseId: selectedLab.courseId } : {}),
          tanggal: tanggal.trim(),
          waktuMulai: waktuMulai.trim(),
          waktuSelesai: waktuSelesai.trim(),
          createdBy: userDoc?.uid || 'aslab',
          status: 'belum-dibuka',
          ...(parsedRadius !== undefined ? { radiusOverride: parsedRadius } : {}),
          ...(parsedGrace !== undefined ? { graceMinutesOverride: parsedGrace } : {}),
        });
        // Membuat dokumen sesi baru dengan status awal 'belum-dibuka' di Firestore.
      }
      setModalVisible(false);
      // Menutup modal formulir setelah penyimpanan berhasil.
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal menyimpan jadwal sesi.');
      // Menampilkan pesan error pada modal apabila proses simpan ke Firestore gagal.
    } finally {
      setSaving(false);
      // Mematikan indikator penyimpanan setelah transaksi selesai atau gagal.
    }
  };

  const handleConfirmDelete = async () => {
    // Menjalankan penghapusan permanen sesi terpilih setelah dikonfirmasi pengguna.
    if (!sessionToDelete) return;
    setDeleting(true);
    try {
      await deleteSession(sessionToDelete.id);
      // Menghapus dokumen sesi dari Firestore melalui layanan session-service.
      setSessionToDelete(null);
      // Menutup modal konfirmasi hapus setelah penghapusan berhasil.
    } finally {
      setDeleting(false);
      // Mengembalikan status tombol konfirmasi hapus setelah proses selesai.
    }
  };

  const renderHeader = () => (
    <View style={styles.header}>
      {/* Bagian header daftar jadwal berisi judul, tombol tambah sesi, kartu metrik, dan filter. */}
      <View style={styles.titleRow}>
        {/* Baris judul halaman bersama tombol aksi untuk membuka modal tambah sesi. */}
        <View style={styles.titleWrap}>
          <Text style={styles.screenTitle}>Jadwal Sesi Laboratorium</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Tambah Sesi Baru"
          onPress={openAddModal}
          style={({ pressed }) => [styles.addBtn, pressed && styles.pressed]}>
          <Text style={styles.addBtnText}>+ Tambah Sesi</Text>
        </Pressable>
      </View>

      {/* MetricsGrid */}
      <View style={styles.metricsGrid}>
        {/* Grid ringkasan jumlah total sesi, sesi dibuka, belum dibuka, dan ditutup. */}
        <View style={styles.metricCard}>
          <Text style={[styles.metricVal, { color: Colors.aslabPrimary }]}>{totalSesi}</Text>
          <Text style={styles.metricLbl}>Total Sesi</Text>
          <Text style={styles.metricDesc}>Terdaftar</Text>
        </View>
        <View style={[styles.metricCard, { backgroundColor: '#F0FDF4', borderColor: '#BBF7D0' }]}>
          <Text style={[styles.metricVal, { color: '#16A34A' }]}>{totalDibuka}</Text>
          <Text style={styles.metricLbl}>Dibuka</Text>
          <Text style={styles.metricDesc}>Sedang berjalan</Text>
        </View>
        <View style={[styles.metricCard, { backgroundColor: '#FFFBEB', borderColor: '#FDE68A' }]}>
          <Text style={[styles.metricVal, { color: '#D97706' }]}>{totalBelum}</Text>
          <Text style={styles.metricLbl}>Belum Dibuka</Text>
          <Text style={styles.metricDesc}>Terjadwal</Text>
        </View>
        <View style={styles.metricCard}>
          <Text style={[styles.metricVal, { color: '#64748B' }]}>{totalDitutup}</Text>
          <Text style={styles.metricLbl}>Ditutup</Text>
          <Text style={styles.metricDesc}>Selesai</Text>
        </View>
      </View>

      {/* Filter Status */}
      <Text style={styles.filterTitle}>Filter Status Sesi:</Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.filterRow}>
        {/* Deretan chip horizontal untuk menyaring sesi berdasarkan status presensi. */}
        {(
          [
            { key: 'semua', label: `Semua Status (${forStatusCounts.length})` },
            {
              key: 'dibuka',
              label: `Dibuka (${forStatusCounts.filter((s) => s.status === 'dibuka').length})`,
            },
            {
              key: 'belum-dibuka',
              label: `Belum Dibuka (${forStatusCounts.filter((s) => s.status === 'belum-dibuka').length})`,
            },
            {
              key: 'ditutup',
              label: `Ditutup (${forStatusCounts.filter((s) => s.status === 'ditutup').length})`,
            },
          ] as const
        ).map((item) => {
          const active = filterStatus === item.key;
          return (
            <Pressable
              key={item.key}
              onPress={() => setFilterStatus(item.key)}
              style={({ pressed }) => [
                styles.chip,
                active && styles.chipActive,
                pressed && styles.pressed,
              ]}>
              <Text style={[styles.chipText, active && styles.chipTextActive]}>
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {/* Filter Kelas */}
      <Text style={styles.filterTitle}>Filter Kelas:</Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.filterRow}>
        {/* Deretan chip horizontal untuk menyaring sesi berdasarkan kelas A atau B. */}
        {(
          [
            { key: 'semua', label: `Semua Kelas (${forClassCounts.length})` },
            {
              key: 'A',
              label: `Kelas A (${forClassCounts.filter((s) => normalizeClassCode(s.kelas) === 'A').length})`,
            },
            {
              key: 'B',
              label: `Kelas B (${forClassCounts.filter((s) => normalizeClassCode(s.kelas) === 'B').length})`,
            },
          ] as const
        ).map((item) => {
          const active = filterClass === item.key;
          return (
            <Pressable
              key={item.key}
              onPress={() => setFilterClass(item.key)}
              style={({ pressed }) => [
                styles.chip,
                active && styles.chipActive,
                pressed && styles.pressed,
              ]}>
              <Text style={[styles.chipText, active && styles.chipTextActive]}>
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {/* Filter Lab */}
      {scopedLabs.length > 0 ? (
        <>
          {/* Filter laboratorium hanya ditampilkan jika terdapat lab aktif dalam cakupan Aslab. */}
          <Text style={styles.filterTitle}>Filter Laboratorium:</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filterRow}>
            {/* Deretan chip pilihan laboratorium beserta jumlah sesi pada masing-masing lab. */}
            <Pressable
              onPress={() => setFilterLabId('semua')}
              style={({ pressed }) => [
                styles.chip,
                filterLabId === 'semua' && styles.chipActive,
                pressed && styles.pressed,
              ]}>
              <Text
                style={[
                  styles.chipText,
                  filterLabId === 'semua' && styles.chipTextActive,
                ]}>
                Semua Lab ({forLabCounts.length})
              </Text>
            </Pressable>
            {scopedLabs.map((l) => {
              const active = filterLabId === l.id;
              const labCount = forLabCounts.filter((s) => s.labId === l.id).length;
              return (
                <Pressable
                  key={l.id}
                  onPress={() => setFilterLabId(l.id)}
                  style={({ pressed }) => [
                    styles.chip,
                    active && styles.chipActive,
                    pressed && styles.pressed,
                  ]}>
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>
                    {l.kode} • {l.nama} ({labCount})
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </>
      ) : null}
    </View>
  );

  return (
    <View style={styles.root}>
      {/* Wadah utama halaman jadwal sesi Aslab berisi FlatList, modal formulir, dan modal konfirmasi hapus. */}
      <FlatList
        data={filteredSessions}
        extraData={`${filterStatus}:${filterClass}:${filterLabId}`}
        keyExtractor={(item) => item.id}
        ListHeaderComponent={renderHeader()}
        contentContainerStyle={styles.listContent}
        onScroll={(e) => notifyHeaderScroll(e.nativeEvent.contentOffset.y)}
        scrollEventThrottle={16}
        ItemSeparatorComponent={() => <View style={{ height: 12 }} />}
        renderItem={({ item }) => (
          <View style={styles.sessionWrapper}>
            {/* Pembungkus kartu sesi lengkap dengan bilah tombol edit dan hapus di bawahnya. */}
            <SesiCard
              sesi={item}
              role="aslab"
              onPress={() => openEditModal(item)}
            />
            <View style={styles.cardActionsBar}>
              {/* Bilah aksi cepat untuk mengedit atau menghapus jadwal sesi terkait. */}
              <Pressable
                accessibilityRole="button"
                onPress={() => openEditModal(item)}
                style={({ pressed }) => [styles.editBtn, pressed && styles.pressed]}>
                <Text style={styles.editBtnText}>Edit Sesi</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => setSessionToDelete(item)}
                style={({ pressed }) => [styles.deleteBtn, pressed && styles.pressed]}>
                <Text style={styles.deleteBtnText}>Hapus Sesi</Text>
              </Pressable>
            </View>
          </View>
        )}
        ListEmptyComponent={
          loading ? (
            <View style={styles.loadingWrap}>
              {/* Indikator pemuatan saat daftar sesi sedang diambil dari Firestore. */}
              <ActivityIndicator size="large" color={Colors.aslabPrimary} />
              <Text style={styles.loadingText}>Memuat daftar sesi laboratorium...</Text>
            </View>
          ) : (
            <EmptyState
              title={
                filterStatus !== 'semua' || filterClass !== 'semua' || filterLabId !== 'semua'
                  ? 'Tidak Ada Sesi Sesuai Filter'
                  : 'Belum Ada Jadwal Sesi'
              }
              message={
                filterStatus !== 'semua' || filterClass !== 'semua' || filterLabId !== 'semua'
                  ? 'Tidak ditemukan sesi praktikum untuk kombinasi filter status, kelas, dan lab ini.'
                  : 'Tekan tombol + Tambah Sesi untuk menjadwalkan modul praktikum baru pada laboratorium.'
              }
              actionText={
                filterStatus !== 'semua' || filterClass !== 'semua' || filterLabId !== 'semua'
                  ? 'Reset Filter'
                  : undefined
              }
              onAction={
                filterStatus !== 'semua' || filterClass !== 'semua' || filterLabId !== 'semua'
                  ? () => {
                      setFilterStatus('semua');
                      setFilterClass('semua');
                      setFilterLabId('semua');
                    }
                  : undefined
              }
            />
          )
        }
      />
      {/* Daftar gulir sesi praktikum terfilter yang juga meneruskan offset gulir ke header aplikasi. */}

      {/* Modal Tambah / Edit Sesi */}
      <Modal
        visible={modalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setModalVisible(false)}>
        {/* Modal overlay untuk menambah jadwal sesi baru atau memperbarui sesi yang sudah ada. */}
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              {/* Header modal menampilkan judul sesuai mode tambah/edit dan tombol tutup. */}
              <View style={styles.modalHeaderText}>
                <Text style={styles.modalTitle}>
                  {editingSession ? 'Edit Informasi Sesi' : 'Tambah Jadwal Sesi Baru'}
                </Text>
                <Text style={styles.modalSub}>
                  Pilih laboratorium tujuan agar koordinat geofencing dan batas keterlambatan aktif.
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Tutup modal"
                onPress={() => setModalVisible(false)}
                hitSlop={8}
                style={({ pressed }) => [styles.closeXBtn, pressed && styles.pressed]}>
                <Text style={styles.closeX}>✕</Text>
              </Pressable>
            </View>

            <ScrollView style={styles.modalBody} showsVerticalScrollIndicator={false}>
              {/* Isi formulir sesi meliputi lab tujuan, praktikum, materi, kelas, waktu, dan override geofence/grace. */}
              {formError ? (
                <View style={styles.errorBox}>
                  {/* Kotak pesan kesalahan validasi atau gagal simpan pada formulir sesi. */}
                  <Text style={styles.errorText}>{formError}</Text>
                </View>
              ) : null}

              <Text style={styles.inputLabel}>Laboratorium Tujuan (Wajib)</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.labSelectorRow}>
                {/* Pemilih chip laboratorium aktif untuk menentukan ruang dan konfigurasi bawaan sesi. */}
                {scopedLabs.map((l) => {
                  const selected = l.id === labId;
                  return (
                    <Pressable
                      key={l.id}
                      onPress={() => setLabId(l.id)}
                      style={[
                        styles.labOptionChip,
                        selected && styles.labOptionChipActive,
                      ]}>
                      <Text
                        style={[
                          styles.labOptionText,
                          selected && styles.labOptionTextActive,
                        ]}>
                        {l.kode} — {l.nama}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>

              <Text style={styles.inputLabel}>Nama Praktikum</Text>
              <TextInput
                style={styles.input}
                value={praktikum}
                onChangeText={setPraktikum}
                placeholder="Praktikum PPK"
                placeholderTextColor="#94A3B8"
              />

              <Text style={styles.inputLabel}>Materi Modul</Text>
              <TextInput
                style={styles.input}
                value={materi}
                onChangeText={setMateri}
                placeholder="Modul 4: Payment Gateway & Denda"
                placeholderTextColor="#94A3B8"
              />

              <Text style={styles.inputLabel}>Kelas</Text>
              <View style={styles.kelasRow}>
                {/* Tombol pilihan kelas praktikum (Kelas A atau Kelas B). */}
                {(['Kelas A', 'Kelas B'] as const).map((k) => {
                  const active = kelas === k;
                  return (
                    <Pressable
                      key={k}
                      onPress={() => setKelas(k)}
                      style={[styles.kelasBtn, active && styles.kelasBtnActive]}>
                      <Text style={[styles.kelasBtnText, active && styles.kelasBtnTextActive]}>
                        {k}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <Text style={styles.inputLabel}>Tanggal (YYYY-MM-DD)</Text>
              <TextInput
                style={styles.input}
                value={tanggal}
                onChangeText={setTanggal}
                placeholder="2026-11-26"
                placeholderTextColor="#94A3B8"
              />

              <View style={styles.timeRow}>
                {/* Baris input jam mulai dan jam selesai sesi dalam zona waktu WIB. */}
                <View style={{ flex: 1 }}>
                  <Text style={styles.inputLabel}>Jam Mulai (WIB)</Text>
                  <TextInput
                    style={styles.input}
                    value={waktuMulai}
                    onChangeText={setWaktuMulai}
                    placeholder="07:30"
                    placeholderTextColor="#94A3B8"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.inputLabel}>Jam Selesai (WIB)</Text>
                  <TextInput
                    style={styles.input}
                    value={waktuSelesai}
                    onChangeText={setWaktuSelesai}
                    placeholder="09:30"
                    placeholderTextColor="#94A3B8"
                  />
                </View>
              </View>

              <View style={styles.timeRow}>
                {/* Baris input opsional untuk menimpa radius geofencing dan toleransi keterlambatan bawaan lab. */}
                <View style={{ flex: 1 }}>
                  <Text style={styles.inputLabel}>Radius Khusus (m, Opsional)</Text>
                  <TextInput
                    style={styles.input}
                    value={radiusOverride}
                    onChangeText={setRadiusOverride}
                    placeholder="Default lab"
                    placeholderTextColor="#94A3B8"
                    keyboardType="numeric"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.inputLabel}>Grace Khusus (mnt, Opsional)</Text>
                  <TextInput
                    style={styles.input}
                    value={graceOverride}
                    onChangeText={setGraceOverride}
                    placeholder="Default lab"
                    placeholderTextColor="#94A3B8"
                    keyboardType="numeric"
                  />
                </View>
              </View>
            </ScrollView>

            <View style={styles.modalFooter}>
              {/* Bagian footer modal berisi tombol batal dan tombol simpan perubahan/jadwal. */}
              <Pressable
                onPress={() => setModalVisible(false)}
                style={styles.cancelModalBtn}
                disabled={saving}>
                <Text style={styles.cancelModalText}>Batal</Text>
              </Pressable>
              <Pressable
                onPress={handleSave}
                style={styles.saveModalBtn}
                disabled={saving}>
                {saving ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.saveModalText}>
                    {editingSession ? 'Simpan Perubahan' : 'Simpan Jadwal'}
                  </Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      <ConfirmationModal
        visible={Boolean(sessionToDelete)}
        title="Hapus Jadwal Sesi?"
        description={`Sesi "${sessionToDelete?.materi || sessionToDelete?.praktikum || ''}" beserta seluruh catatan presensinya akan dihapus permanen.`}
        confirmText="Ya, Hapus Sesi"
        cancelText="Batal"
        confirmVariant="danger"
        isLoading={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setSessionToDelete(null)}
      />
      {/* Modal konfirmasi sebelum menghapus jadwal sesi beserta seluruh data presensinya secara permanen. */}
    </View>
  );
}

const styles = StyleSheet.create({
  // Definisi gaya tampilan untuk header, metrik, chip filter, daftar sesi, tombol aksi, dan modal formulir jadwal.
  root: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  listContent: {
    maxWidth: 960,
    width: '100%',
    alignSelf: 'center',
    paddingHorizontal: Platform.OS === 'web' ? 20 : 14,
    paddingTop: 18,
    paddingBottom: Platform.OS === 'web' ? 100 : 32,
  },
  header: {
    gap: 12,
    marginBottom: 14,
  },
  eyebrowBadge: {
    alignSelf: 'flex-start',
    backgroundColor: Colors.aslabTint,
    borderColor: Colors.aslabBorder,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 20,
  },
  eyebrowText: {
    fontSize: 10,
    fontWeight: '800',
    color: Colors.aslabPrimary,
    letterSpacing: 0.6,
  },
  titleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 12,
    flexWrap: 'wrap',
  },
  titleWrap: {
    flex: 1,
    minWidth: 230,
    gap: 4,
  },
  screenTitle: {
    fontSize: 22,
    fontWeight: '700',
    color: '#0F172A',
    letterSpacing: -0.3,
  },
  screenSubtitle: {
    fontSize: 13,
    color: '#475569',
    lineHeight: 19,
  },
  addBtn: {
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: 10,
    backgroundColor: Colors.aslabPrimary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  metricsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  metricCard: {
    flex: 1,
    minWidth: 135,
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
    gap: 2,
  },
  metricVal: {
    fontSize: 24,
    fontWeight: '900',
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
  filterTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#475569',
    marginTop: 2,
  },
  filterRow: {
    gap: 8,
    paddingVertical: 2,
  },
  chip: {
    minHeight: 34,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipActive: {
    backgroundColor: Colors.aslabPrimary,
    borderColor: Colors.aslabPrimary,
  },
  chipText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
  },
  chipTextActive: {
    color: '#FFFFFF',
  },
  sessionWrapper: {
    gap: 6,
  },
  cardActionsBar: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
  },
  editBtn: {
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: Colors.aslabTint,
    borderWidth: 1,
    borderColor: Colors.aslabBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  editBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.aslabPrimary,
  },
  deleteBtn: {
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: '#FEE2E2',
    borderWidth: 1,
    borderColor: '#FECACA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#DC2626',
  },
  loadingWrap: {
    paddingVertical: 40,
    alignItems: 'center',
    gap: 10,
  },
  loadingText: {
    fontSize: 13,
    color: '#64748B',
    fontWeight: '600',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  modalCard: {
    width: '100%',
    maxWidth: 480,
    maxHeight: '90%',
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 20,
    gap: 12,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 12,
  },
  modalHeaderText: {
    flex: 1,
    minWidth: 0,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#0F172A',
  },
  modalSub: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 2,
    lineHeight: 17,
  },
  closeXBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  closeX: {
    fontSize: 16,
    fontWeight: '700',
    color: '#475569',
    lineHeight: 18,
  },
  modalBody: {
    maxHeight: 420,
  },
  errorBox: {
    backgroundColor: '#FEE2E2',
    borderColor: '#FECACA',
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    marginBottom: 10,
  },
  errorText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#B91C1C',
  },
  inputLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
    marginBottom: 6,
    marginTop: 10,
  },
  input: {
    minHeight: 44,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 12,
    fontSize: 13.5,
    color: '#0F172A',
    backgroundColor: '#FFFFFF',
  },
  labSelectorRow: {
    gap: 8,
    paddingVertical: 2,
  },
  labOptionChip: {
    minHeight: 40,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#F8FAFC',
    justifyContent: 'center',
  },
  labOptionChipActive: {
    backgroundColor: Colors.aslabTint,
    borderColor: Colors.aslabPrimary,
  },
  labOptionText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#475569',
  },
  labOptionTextActive: {
    color: Colors.aslabPrimary,
  },
  kelasRow: {
    flexDirection: 'row',
    gap: 8,
  },
  kelasBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  kelasBtnActive: {
    backgroundColor: Colors.aslabTint,
    borderColor: Colors.aslabPrimary,
  },
  kelasBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#475569',
  },
  kelasBtnTextActive: {
    color: Colors.aslabPrimary,
  },
  timeRow: {
    flexDirection: 'row',
    gap: 10,
  },
  modalFooter: {
    flexDirection: 'row',
    gap: 10,
    paddingTop: 6,
  },
  cancelModalBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelModalText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#475569',
  },
  saveModalBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 10,
    backgroundColor: Colors.aslabPrimary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveModalText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  pressed: {
    opacity: 0.82,
    transform: [{ scale: 0.98 }],
  },
});
