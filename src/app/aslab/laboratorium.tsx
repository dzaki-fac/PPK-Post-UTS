import { router, type Href } from 'expo-router';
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
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
// Mengimpor router Expo, hooks React, helper scroll header, dan komponen UI dasar React Native.

import { ConfirmationModal } from '@/components/confirmation-modal';
import { EmptyState } from '@/components/empty-state';
import { MetricsGrid, type MetricGridItem } from '@/components/metrics-grid';
import {
  DEFAULT_FINE_AMOUNT,
  DEFAULT_GRACE_MINUTES,
  DEFAULT_RADIUS_METER,
} from '@/constants/praktikum-config';
import { Colors } from '@/constants/theme';
import { useAuth } from '@/context/auth-context';
import { ensureDefaultCourse, subscribeManagedCourses } from '@/services/course-service';
import { subscribeAllActiveMembers } from '@/services/lab-member-service';
import { createLab, deleteLab, subscribeLabs, updateLab } from '@/services/lab-service';
import {
  getCurrentDeviceLocation,
  openDeviceLocationSettings,
} from '@/services/location-service';
import type { CourseDocument, LabLocationDocument, LabMemberDocument } from '@/types/praktikum';
import { formatRupiah } from '@/utils/format';
// Mengimpor komponen metrik/modal, konstanta default praktikum, tema, konteks auth, layanan mata kuliah/lab/anggota/GPS, tipe data, dan formatter Rupiah.

export default function AslabLaboratoriumScreen() {
  // Komponen halaman manajemen daftar dan konfigurasi laboratorium (geofence, toleransi, denda) untuk Aslab.
  const { userDoc } = useAuth();
  // Mengambil data profil Aslab aktif termasuk UID dan daftar mata kuliah yang dikelola.
  const [courses, setCourses] = useState<CourseDocument[]>([]);
  // Menyimpan daftar mata kuliah kelolaan untuk filter dan pemilihan mata kuliah pada formulir lab.
  const [selectedCourseId, setSelectedCourseId] = useState<string>('ALL');
  // Menyimpan ID mata kuliah terpilih pada filter daftar lab ('ALL' untuk semua mata kuliah).
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  // Menyimpan filter status keaktifan lab (semua, aktif, atau nonaktif).
  const [labs, setLabs] = useState<LabLocationDocument[]>([]);
  // Menyimpan daftar seluruh dokumen laboratorium yang disinkronkan secara realtime.
  const [members, setMembers] = useState<LabMemberDocument[]>([]);
  // Menyimpan daftar seluruh anggota lab aktif untuk perhitungan metrik praktikan dan asprak.
  const [loading, setLoading] = useState(true);
  // Menandai apakah data laboratorium masih dalam proses pemuatan awal.
  const [searchQuery, setSearchQuery] = useState('');
  // Menyimpan kata kunci pencarian berdasarkan nama, kode, gedung, atau mata kuliah lab.
  const [bannerMsg, setBannerMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );
  // Menyimpan pesan notifikasi sementara (sukses/gagal) yang tampil di bagian atas daftar lab.

  // Modal Tambah/Edit
  const [formVisible, setFormVisible] = useState(false);
  // Mengatur visibilitas modal formulir tambah atau edit konfigurasi laboratorium.
  const [editingLab, setEditingLab] = useState<LabLocationDocument | null>(null);
  // Menyimpan objek lab yang sedang diedit, atau null untuk mode pembuatan lab baru.
  const [courseIdInput, setCourseIdInput] = useState('');
  // Menyimpan ID mata kuliah yang dipilih pada formulir konfigurasi lab.
  const [nama, setNama] = useState('');
  // Menyimpan input nama laboratorium.
  const [kode, setKode] = useState('');
  // Menyimpan input kode unik laboratorium.
  const [gedung, setGedung] = useState('');
  // Menyimpan input nama gedung atau lokasi fisik laboratorium.
  const [kapasitasText, setKapasitasText] = useState('');
  // Menyimpan input teks kapasitas maksimum mahasiswa di laboratorium.
  const [kelasText, setKelasText] = useState('');
  // Menyimpan input opsional nama/label kelas yang menempati laboratorium.
  const [latText, setLatText] = useState('-7.048036');
  // Menyimpan input teks koordinat lintang (latitude) lokasi laboratorium.
  const [lngText, setLngText] = useState('110.440912');
  // Menyimpan input teks koordinat bujur (longitude) lokasi laboratorium.
  const [radiusText, setRadiusText] = useState(String(DEFAULT_RADIUS_METER));
  // Menyimpan input teks radius presensi geofencing (meter) dengan nilai bawaan konfigurasi.
  const [graceText, setGraceText] = useState(String(DEFAULT_GRACE_MINUTES));
  // Menyimpan input teks toleransi keterlambatan presensi dalam menit.
  const [fineText, setFineText] = useState(String(DEFAULT_FINE_AMOUNT));
  // Menyimpan input teks nominal denda keterlambatan tetap dalam Rupiah.
  const [deskripsi, setDeskripsi] = useState('');
  // Menyimpan input catatan atau deskripsi fasilitas laboratorium.
  const [isActive, setIsActive] = useState(true);
  // Menyimpan status aktif/nonaktif laboratorium pada sakelar formulir.
  const [saving, setSaving] = useState(false);
  // Menandai proses penyimpanan data laboratorium ke Firestore sedang berlangsung.
  const [formError, setFormError] = useState<string | null>(null);
  // Menyimpan pesan kesalahan validasi atau error penyimpanan pada modal formulir.

  // GPS
  const [capturingGps, setCapturingGps] = useState(false);
  // Menandai proses pengambilan titik koordinat GPS perangkat sedang berlangsung.
  const [gpsNotice, setGpsNotice] = useState<string | null>(null);
  // Menyimpan pesan status hasil pengambilan koordinat GPS (akurasi atau alasan gagal).
  const [gpsNeedsSettings, setGpsNeedsSettings] = useState(false);
  // Menandai apakah pengguna perlu diarahkan ke pengaturan lokasi perangkat (izin ditolak/GPS mati).

  // Delete / Nonaktifkan modal
  const [deleteTarget, setDeleteTarget] = useState<LabLocationDocument | null>(null);
  // Menyimpan objek laboratorium yang akan dihapus atau dinonaktifkan.
  const [deleting, setDeleting] = useState(false);
  // Menandai proses penghapusan atau penonaktifan lab sedang berjalan.
  const [deactivateOffer, setDeactivateOffer] = useState<string | null>(null);
  // Menyimpan pesan tawaran menonaktifkan lab jika penghapusan permanen ditolak karena masih punya relasi data.

  useEffect(() => {
    if (!userDoc?.uid) return;
    // Menunda inisialisasi listener sampai UID pengguna Aslab tersedia.
    void ensureDefaultCourse(userDoc.uid).catch(() => {});
    // Memastikan dokumen mata kuliah default tersedia di Firestore bagi Aslab ini.

    const unsubCourses = subscribeManagedCourses(
      userDoc.uid,
      userDoc.managedCourseIds,
      (list) => setCourses(list)
    );
    // Berlangganan realtime daftar mata kuliah yang dikelola oleh Aslab.
    const unsubLabs = subscribeLabs(
      (list) => {
        setLabs(list);
        // Memperbarui state daftar laboratorium dari snapshot Firestore.
        setLoading(false);
        // Menghentikan indikator loading setelah data lab diterima.
      },
      () => setLoading(false)
    );
    // Berlangganan realtime seluruh dokumen laboratorium di Firestore.
    const unsubMembers = subscribeAllActiveMembers((list) => setMembers(list));
    // Berlangganan realtime anggota aktif seluruh lab untuk kebutuhan statistik ringkasan.

    return () => {
      unsubCourses();
      unsubLabs();
      unsubMembers();
    };
    // Melepas seluruh listener Firestore saat komponen tidak lagi dipasang atau akun berubah.
  }, [userDoc?.uid, userDoc?.managedCourseIds]);

  const managedCourseIds = useMemo(
    () => userDoc?.managedCourseIds ?? [],
    [userDoc?.managedCourseIds]
  );
  // Menurunkan array ID mata kuliah kelolaan Aslab secara stabil.

  const filteredLabs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    // Menormalkan kata kunci pencarian menjadi huruf kecil tanpa spasi tepi.
    const managedSet = new Set(managedCourseIds);
    // Membuat himpunan ID mata kuliah kelolaan untuk validasi cakupan secara cepat.
    return labs.filter((lab) => {
      if (selectedCourseId === 'ALL') {
        if (managedSet.size > 0 && lab.courseId && !managedSet.has(lab.courseId)) {
          return false;
        }
        // Saat memilih 'Semua', tetap batasi lab agar sesuai dengan mata kuliah yang dikelola Aslab.
      } else if (lab.courseId !== selectedCourseId) {
        return false;
        // Menyaring lab agar hanya cocok dengan satu mata kuliah spesifik yang dipilih.
      }
      if (statusFilter === 'active' && !lab.isActive) return false;
      if (statusFilter === 'inactive' && lab.isActive) return false;
      // Menyaring lab berdasarkan status aktif atau nonaktif.
      if (!q) return true;
      return (
        lab.nama.toLowerCase().includes(q) ||
        lab.kode.toLowerCase().includes(q) ||
        lab.gedung.toLowerCase().includes(q) ||
        (lab.courseNama ?? '').toLowerCase().includes(q)
      );
      // Mencocokkan kata kunci pencarian pada nama lab, kode, gedung, atau nama mata kuliah.
    });
  }, [labs, selectedCourseId, statusFilter, searchQuery, managedCourseIds]);

  const metrics: MetricGridItem[] = useMemo(() => {
    const labIdSet = new Set(filteredLabs.map((l) => l.id));
    // Mengumpulkan ID laboratorium yang lolos filter saat ini.
    const scopedMembers = members.filter((m) => labIdSet.has(m.labId));
    // Menyaring anggota aktif yang terdaftar pada laboratorium hasil filter.
    const totalPraktikan = scopedMembers.filter((m) => m.role === 'praktikan').length;
    const totalAsprak = scopedMembers.filter((m) => m.role === 'asprak').length;
    const activeLabs = filteredLabs.filter((l) => l.isActive).length;
    // Menghitung jumlah praktikan, asprak, dan laboratorium aktif dalam cakupan filter.

    return [
      { key: 'total', label: 'Total Lab', value: filteredLabs.length, tone: 'primary' },
      { key: 'praktikan', label: 'Total Praktikan', value: totalPraktikan, tone: 'warning' },
      { key: 'asprak', label: 'Total Asprak', value: totalAsprak, tone: 'info' },
      { key: 'active', label: 'Lab Aktif', value: activeLabs, tone: 'success' },
    ];
    // Menyusun array item metrik yang akan dirender oleh komponen MetricsGrid.
  }, [filteredLabs, members]);

  const openCreateModal = () => {
    // Membuka modal formulir dalam mode tambah lab baru dengan nilai awal standar.
    const defaultCourse =
      (selectedCourseId !== 'ALL'
        ? courses.find((c) => c.id === selectedCourseId)
        : courses[0]) ?? null;
    // Menentukan mata kuliah bawaan mengikuti filter aktif atau mata kuliah pertama yang tersedia.
    setEditingLab(null);
    setCourseIdInput(defaultCourse?.id ?? '');
    setNama('');
    setKode('');
    setGedung('Gedung E FSM UNDIP');
    setKapasitasText('');
    setKelasText('');
    setLatText('-7.049120');
    setLngText('110.440820');
    setRadiusText(String(DEFAULT_RADIUS_METER));
    setGraceText(String(DEFAULT_GRACE_MINUTES));
    setFineText(String(DEFAULT_FINE_AMOUNT));
    setDeskripsi('');
    setIsActive(true);
    setFormError(null);
    setGpsNotice(null);
    setGpsNeedsSettings(false);
    setFormVisible(true);
  };

  const openEditModal = (lab: LabLocationDocument) => {
    // Membuka modal formulir dalam mode ubah dan mengisi setiap field dari dokumen lab terpilih.
    setEditingLab(lab);
    setCourseIdInput(lab.courseId ?? courses[0]?.id ?? '');
    setNama(lab.nama);
    setKode(lab.kode);
    setGedung(lab.gedung);
    setKapasitasText(lab.kapasitas ? String(lab.kapasitas) : '');
    setKelasText(lab.kelas ?? '');
    setLatText(String(lab.latitude));
    setLngText(String(lab.longitude));
    setRadiusText(String(lab.radiusMeter));
    setGraceText(String(lab.graceMinutes ?? DEFAULT_GRACE_MINUTES));
    setFineText(String(lab.fineAmount ?? DEFAULT_FINE_AMOUNT));
    setDeskripsi(lab.deskripsi ?? '');
    setIsActive(lab.isActive);
    setFormError(null);
    setGpsNotice(null);
    setGpsNeedsSettings(false);
    setFormVisible(true);
  };

  const handleCaptureLocation = async () => {
    // Mengambil koordinat GPS terkini perangkat untuk mengisi otomatis latitude dan longitude lab.
    setCapturingGps(true);
    setGpsNotice(null);
    setGpsNeedsSettings(false);
    setFormError(null);
    const loc = await getCurrentDeviceLocation({ requestPermission: true });
    // Meminta izin dan membaca lokasi perangkat melalui layanan location-service.
    setCapturingGps(false);

    if (loc.status === 'ready' && loc.latitude !== undefined && loc.longitude !== undefined) {
      setLatText(loc.latitude.toFixed(6));
      setLngText(loc.longitude.toFixed(6));
      setGpsNotice(
        `Koordinat GPS terambil${
          loc.accuracy !== undefined ? ` (akurasi +/- ${Math.round(loc.accuracy)} m)` : ''
        }.`
      );
      // Mengisi input koordinat hingga 6 angka desimal dan menampilkan informasi akurasi GPS.
    } else {
      setGpsNotice(loc.message);
      setGpsNeedsSettings(
        Platform.OS !== 'web' &&
          (loc.status === 'permission_denied' || loc.status === 'services_disabled')
      );
      // Menampilkan pesan kendala GPS serta tombol buka pengaturan lokasi pada perangkat mobile jika diperlukan.
    }
  };

  const handleSave = async () => {
    // Mengonversi input formulir lalu menyimpan laboratorium baru atau memperbarui konfigurasi lab di Firestore.
    if (!userDoc?.uid) return;
    setFormError(null);

    const lat = Number(latText.replace(',', '.').trim());
    const lng = Number(lngText.replace(',', '.').trim());
    const radiusMeter = Number(radiusText.trim());
    const graceMinutes = Number(graceText.trim());
    const fineAmount = Number(fineText.replace(/[.\s]/g, '').trim());
    const kapasitas = kapasitasText.trim() ? Number(kapasitasText.trim()) : undefined;
    const chosenCourse = courses.find((c) => c.id === courseIdInput);
    // Mengubah seluruh input teks numerik dan mencocokkan dokumen mata kuliah yang dipilih.

    setSaving(true);
    try {
      const payload = {
        courseId: chosenCourse?.id ?? (courseIdInput || undefined),
        courseNama: chosenCourse?.nama,
        nama,
        kode,
        gedung,
        latitude: lat,
        longitude: lng,
        radiusMeter,
        graceMinutes,
        fineAmount,
        kapasitas,
        kelas: kelasText.trim() || undefined,
        deskripsi,
        isActive,
      };
      // Menyusun payload data laboratorium yang akan dikirim ke layanan lab-service.

      if (editingLab) {
        await updateLab(editingLab.id, payload, userDoc.uid);
        // Memperbarui konfigurasi laboratorium yang sudah ada di Firestore.
        setBannerMsg({ type: 'success', text: `Laboratorium "${nama.trim()}" berhasil diperbarui.` });
      } else {
        await createLab(payload, userDoc.uid);
        // Menambahkan dokumen laboratorium baru ke Firestore.
        setBannerMsg({ type: 'success', text: `Laboratorium "${nama.trim()}" berhasil ditambahkan.` });
      }
      setFormVisible(false);
      // Menutup modal setelah operasi simpan berhasil.
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Gagal menyimpan data laboratorium.');
      // Menampilkan pesan galat di dalam modal jika validasi layanan atau penulisan Firestore gagal.
    } finally {
      setSaving(false);
      // Mengembalikan status tombol simpan setelah proses selesai.
    }
  };

  const handleConfirmDeleteOrDeactivate = async () => {
    // Menjalankan penghapusan permanen lab atau penonaktifan alternatif jika lab masih memiliki histori/relasi.
    if (!deleteTarget || !userDoc?.uid) return;
    setDeleting(true);
    try {
      if (deactivateOffer) {
        await updateLab(deleteTarget.id, { isActive: false }, userDoc.uid);
        // Menonaktifkan lab tanpa menghapus dokumen agar histori sesi dan anggota tetap terjaga.
        setBannerMsg({
          type: 'success',
          text: `Laboratorium "${deleteTarget.nama}" dinonaktifkan agar histori tetap aman.`,
        });
        setDeleteTarget(null);
        setDeactivateOffer(null);
      } else {
        await deleteLab(deleteTarget.id);
        // Mencoba menghapus dokumen laboratorium secara permanen dari Firestore.
        setBannerMsg({
          type: 'success',
          text: `Laboratorium "${deleteTarget.nama}" berhasil dihapus.`,
        });
        setDeleteTarget(null);
      }
    } catch (error) {
      setDeactivateOffer(error instanceof Error ? error.message : 'Gagal menghapus lab.');
      // Mengalihkan modal ke tawaran penonaktifan apabila penghapusan ditolak oleh aturan relasi data.
    } finally {
      setDeleting(false);
      // Menghentikan indikator proses pada modal konfirmasi.
    }
  };

  const renderLabCard = ({ item }: { item: LabLocationDocument }) => (
    <View style={styles.labCard}>
      {/* Kartu informasi satu laboratorium mencakup identitas, spesifikasi presensi, koordinat, dan tombol aksi. */}
      <View style={styles.labTitleWrap}>
        {/* Bagian atas kartu menampilkan kode lab, badge status aktif/nonaktif, mata kuliah, nama, dan gedung. */}
        <View style={styles.kodeRow}>
          <View style={styles.kodeChip}>
            <Text style={styles.kodeChipText}>{item.kode}</Text>
          </View>
          <View
            style={[
              styles.statusBadge,
              item.isActive ? styles.statusActive : styles.statusInactive,
            ]}>
            <Text
              style={[
                styles.statusText,
                item.isActive ? styles.statusActiveText : styles.statusInactiveText,
              ]}>
              {item.isActive ? 'Aktif' : 'Nonaktif'}
            </Text>
          </View>
          {item.courseNama ? (
            <Text style={styles.courseTag} numberOfLines={1}>
              {item.courseNama}
            </Text>
          ) : null}
        </View>
        <Text style={styles.labName}>{item.nama}</Text>
        <Text style={styles.labBuilding}>{item.gedung}</Text>
      </View>

      <View style={styles.specGrid}>
        {/* Grid parameter utama lab: radius presensi, toleransi terlambat, denda tetap, dan kapasitas/kelas. */}
        <View style={styles.specBox}>
          <Text style={styles.specLabel}>Radius Presensi</Text>
          <Text style={styles.specValue}>{item.radiusMeter} m</Text>
        </View>
        <View style={styles.specBox}>
          <Text style={styles.specLabel}>Toleransi Telat</Text>
          <Text style={styles.specValue}>{item.graceMinutes ?? DEFAULT_GRACE_MINUTES} mnt</Text>
        </View>
        <View style={styles.specBox}>
          <Text style={styles.specLabel}>Denda Tetap</Text>
          <Text style={[styles.specValue, { color: '#B45309' }]}>
            {formatRupiah(item.fineAmount ?? DEFAULT_FINE_AMOUNT)}
          </Text>
        </View>
        <View style={styles.specBox}>
          <Text style={styles.specLabel}>Kapasitas / Kelas</Text>
          <Text style={styles.specValue}>
            {item.kapasitas ? `${item.kapasitas} mhs` : '-'}
            {item.kelas ? ` (${item.kelas})` : ''}
          </Text>
        </View>
      </View>

      <Text style={styles.coordText}>
        Koordinat: {item.latitude.toFixed(6)}, {item.longitude.toFixed(6)}
      </Text>

      <View style={styles.actionRow}>
        {/* Baris tombol aksi kartu untuk mengedit konfigurasi lab atau menghapus/menonaktifkan lab. */}
        <Pressable
          style={({ pressed }) => [styles.btnSecondary, pressed && styles.pressed]}
          onPress={() => openEditModal(item)}>
          <Text style={styles.btnSecondaryText}>Edit Konfigurasi</Text>
        </Pressable>
        <Pressable
          style={({ pressed }) => [styles.btnDangerOutline, pressed && styles.pressed]}
          onPress={() => {
            setDeactivateOffer(null);
            setDeleteTarget(item);
          }}>
          <Text style={styles.btnDangerOutlineText}>Hapus / Nonaktifkan</Text>
        </Pressable>
      </View>
    </View>
  );

  return (
    <View style={styles.root}>
      {/* Wadah akar halaman manajemen laboratorium berisi bilah cari tetap, FlatList lab, dan modal. */}
      <View style={styles.stickySearchWrap}>
        {/* Kolom pencarian tetap di bagian atas layar untuk menyaring daftar lab secara langsung. */}
        <TextInput
          style={styles.searchInput}
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder="Cari nama lab, kode lab, atau gedung..."
          placeholderTextColor="#94A3B8"
        />
      </View>
      <FlatList
        data={filteredLabs}
        keyboardShouldPersistTaps="handled"
        removeClippedSubviews={false}
        keyExtractor={(item) => item.id}
        renderItem={renderLabCard}
        contentContainerStyle={styles.listContent}
        onScroll={(e) => notifyHeaderScroll(e.nativeEvent.contentOffset.y)}
        scrollEventThrottle={16}
        ListHeaderComponent={
          <View style={styles.headerBlock}>
            {/* Header daftar lab berisi judul, tombol tambah/impor, banner status, metrik, dan filter chip. */}
            <Text style={styles.screenTitle}>Manajemen Laboratorium</Text>

            <View style={styles.topButtonRow}>
              {/* Deretan tombol aksi utama untuk membuat lab manual atau membuka halaman impor lab massal. */}
              <Pressable
                style={({ pressed }) => [styles.btnPrimary, pressed && styles.pressed]}
                onPress={openCreateModal}>
                <Text style={styles.btnPrimaryText}>+ Tambah Lab</Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [styles.btnOutlineIndigo, pressed && styles.pressed]}
                onPress={() => router.push('/aslab/impor-lab' as Href)}>
                <Text style={styles.btnOutlineIndigoText}>Impor Lab</Text>
              </Pressable>
            </View>

            {bannerMsg ? (
              <View
                style={[
                  styles.bannerBox,
                  bannerMsg.type === 'success' ? styles.bannerSuccess : styles.bannerError,
                ]}>
                {/* Banner umpan balik sukses atau gagal setelah aksi simpan, hapus, atau nonaktifkan lab. */}
                <Text
                  style={[
                    styles.bannerText,
                    bannerMsg.type === 'success'
                      ? styles.bannerSuccessText
                      : styles.bannerErrorText,
                  ]}>
                  {bannerMsg.text}
                </Text>
              </View>
            ) : null}

            <MetricsGrid items={metrics} accentColor={Colors.aslabAccent} />
            {/* Ringkasan metrik jumlah lab, praktikan, asprak, dan lab aktif sesuai filter aktif. */}

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.filterChipRow}>
              {/* Deretan chip filter horizontal berdasarkan mata kuliah yang dikelola Aslab. */}
              <Pressable
                style={[styles.filterChip, selectedCourseId === 'ALL' && styles.filterChipActive]}
                onPress={() => setSelectedCourseId('ALL')}>
                <Text
                  style={[
                    styles.filterChipText,
                    selectedCourseId === 'ALL' && styles.filterChipTextActive,
                  ]}>
                  Semua Mata Kuliah
                </Text>
              </Pressable>
              {courses.map((c) => {
                const active = selectedCourseId === c.id;
                return (
                  <Pressable
                    key={c.id}
                    style={[styles.filterChip, active && styles.filterChipActive]}
                    onPress={() => setSelectedCourseId(c.id)}>
                    <Text
                      style={[
                        styles.filterChipText,
                        active && styles.filterChipTextActive,
                      ]}>
                      {c.kode} - {c.nama}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.filterChipRow}>
              {/* Deretan chip filter horizontal untuk memilih status Semua, Lab Aktif, atau Nonaktif. */}
              {(
                [
                  { key: 'all', label: 'Semua Status' },
                  { key: 'active', label: 'Lab Aktif' },
                  { key: 'inactive', label: 'Nonaktif' },
                ] as const
              ).map((st) => {
                const active = statusFilter === st.key;
                return (
                  <Pressable
                    key={st.key}
                    style={[styles.filterChip, active && styles.filterChipActive]}
                    onPress={() => setStatusFilter(st.key)}>
                    <Text
                      style={[
                        styles.filterChipText,
                        active && styles.filterChipTextActive,
                      ]}>
                      {st.label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        }
        ListEmptyComponent={
          loading ? (
            <View style={styles.loadingBox}>
              {/* Tampilan indikator pemuatan selama data laboratorium belum selesai diambil. */}
              <ActivityIndicator size="large" color={Colors.aslabAccent} />
              <Text style={styles.loadingLabel}>Memuat daftar laboratorium...</Text>
            </View>
          ) : (
            <EmptyState
              title="Belum Ada Laboratorium"
              message="Tambahkan laboratorium pertama atau gunakan Impor Lab untuk membuat beberapa lab sekaligus."
              actionText="Tambah Lab Sekarang"
              onAction={openCreateModal}
            />
          )
        }
      />
      {/* Daftar gulir laboratorium terfilter dengan dukungan scroll header dan state kosong/loading. */}

      <Modal
        visible={formVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setFormVisible(false)}>
        {/* Modal formulir untuk membuat laboratorium baru atau mengubah konfigurasi laboratorium yang ada. */}
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              {/* Header modal formulir berisi judul dinamis dan tombol tutup. */}
              <Text style={styles.modalTitle}>
                {editingLab ? 'Edit Konfigurasi Lab' : 'Tambah Laboratorium Baru'}
              </Text>
              <Pressable onPress={() => setFormVisible(false)} style={styles.closeBtn}>
                <Text style={styles.closeBtnText}>Tutup</Text>
              </Pressable>
            </View>

            <ScrollView style={styles.modalScroll} contentContainerStyle={styles.modalBody}>
              {/* Isi formulir konfigurasi lab yang dapat digulir mencakup identitas, GPS, aturan presensi, dan status aktif. */}
              {formError ? (
                <View style={[styles.bannerBox, styles.bannerError]}>
                  {/* Kotak pesan kesalahan ketika validasi atau penyimpanan konfigurasi lab gagal. */}
                  <Text style={[styles.bannerText, styles.bannerErrorText]}>{formError}</Text>
                </View>
              ) : null}

              {courses.length > 0 ? (
                <View style={styles.fieldGroup}>
                  {/* Pilihan mata kuliah terkait untuk mengelompokkan laboratorium. */}
                  <Text style={styles.label}>Mata Kuliah</Text>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.filterChipRow}>
                    {courses.map((c) => {
                      const active = courseIdInput === c.id;
                      return (
                        <Pressable
                          key={c.id}
                          style={[styles.filterChip, active && styles.filterChipActive]}
                          onPress={() => setCourseIdInput(c.id)}>
                          <Text
                            style={[
                              styles.filterChipText,
                              active && styles.filterChipTextActive,
                            ]}>
                            {c.kode} - {c.nama}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                </View>
              ) : null}

              <View style={styles.fieldGroup}>
                <Text style={styles.label}>Nama Laboratorium *</Text>
                <TextInput
                  style={styles.input}
                  value={nama}
                  onChangeText={setNama}
                  placeholder="Contoh: Lab Komputasi 1"
                  placeholderTextColor="#94A3B8"
                />
              </View>

              <View style={styles.rowTwo}>
                {/* Baris dua kolom untuk input kode lab dan label kelas opsional. */}
                <View style={[styles.fieldGroup, styles.flexOne]}>
                  <Text style={styles.label}>Kode Lab *</Text>
                  <TextInput
                    style={styles.input}
                    value={kode}
                    onChangeText={setKode}
                    autoCapitalize="characters"
                    placeholder="PPK-LAB-1"
                    placeholderTextColor="#94A3B8"
                  />
                </View>
                <View style={[styles.fieldGroup, styles.flexOne]}>
                  <Text style={styles.label}>Kelas (Opsional)</Text>
                  <TextInput
                    style={styles.input}
                    value={kelasText}
                    onChangeText={setKelasText}
                    placeholder="A"
                    placeholderTextColor="#94A3B8"
                  />
                </View>
              </View>

              <View style={styles.rowTwo}>
                {/* Baris dua kolom untuk input gedung/lokasi fisik dan kapasitas mahasiswa. */}
                <View style={[styles.fieldGroup, styles.flexOne]}>
                  <Text style={styles.label}>Gedung / Lokasi *</Text>
                  <TextInput
                    style={styles.input}
                    value={gedung}
                    onChangeText={setGedung}
                    placeholder="Gedung E Lt. 2 FSM UNDIP"
                    placeholderTextColor="#94A3B8"
                  />
                </View>
                <View style={[styles.fieldGroup, { width: 110 }]}>
                  <Text style={styles.label}>Kapasitas</Text>
                  <TextInput
                    style={styles.input}
                    value={kapasitasText}
                    onChangeText={setKapasitasText}
                    keyboardType="numeric"
                    placeholder="36"
                    placeholderTextColor="#94A3B8"
                  />
                </View>
              </View>

              <View style={styles.gpsPanel}>
                {/* Panel pengambilan koordinat GPS perangkat dan input manual latitude/longitude laboratorium. */}
                <View style={styles.gpsHeader}>
                  <Text style={styles.gpsTitle}>Koordinat GPS Laboratorium</Text>
                  <Pressable
                    style={({ pressed }) => [styles.btnGps, pressed && styles.pressed]}
                    onPress={handleCaptureLocation}
                    disabled={capturingGps}>
                    {capturingGps ? (
                      <ActivityIndicator size="small" color={Colors.aslabAccent} />
                    ) : (
                      <Text style={styles.btnGpsText}>Gunakan Lokasi Saya Saat Ini</Text>
                    )}
                  </Pressable>
                </View>
                {gpsNotice ? <Text style={styles.gpsNoticeText}>{gpsNotice}</Text> : null}
                {gpsNeedsSettings ? (
                  <Pressable onPress={() => void openDeviceLocationSettings()}>
                    <Text style={styles.gpsSettingsLink}>Buka Pengaturan Lokasi</Text>
                  </Pressable>
                ) : null}

                <View style={styles.rowTwo}>
                  <View style={[styles.fieldGroup, styles.flexOne]}>
                    <Text style={styles.label}>Latitude *</Text>
                    <TextInput
                      style={styles.input}
                      value={latText}
                      onChangeText={setLatText}
                      keyboardType="numbers-and-punctuation"
                    />
                  </View>
                  <View style={[styles.fieldGroup, styles.flexOne]}>
                    <Text style={styles.label}>Longitude *</Text>
                    <TextInput
                      style={styles.input}
                      value={lngText}
                      onChangeText={setLngText}
                      keyboardType="numbers-and-punctuation"
                    />
                  </View>
                </View>
              </View>

              <View style={styles.rowThree}>
                {/* Baris tiga kolom untuk mengatur radius geofence, toleransi keterlambatan, dan nominal denda. */}
                <View style={[styles.fieldGroup, styles.flexOne]}>
                  <Text style={styles.label}>Radius (15-500m) *</Text>
                  <TextInput
                    style={styles.input}
                    value={radiusText}
                    onChangeText={setRadiusText}
                    keyboardType="numeric"
                  />
                </View>
                <View style={[styles.fieldGroup, styles.flexOne]}>
                  <Text style={styles.label}>Toleransi (0-120m) *</Text>
                  <TextInput
                    style={styles.input}
                    value={graceText}
                    onChangeText={setGraceText}
                    keyboardType="numeric"
                  />
                </View>
                <View style={[styles.fieldGroup, styles.flexOne]}>
                  <Text style={styles.label}>Denda (Rp) *</Text>
                  <TextInput
                    style={styles.input}
                    value={fineText}
                    onChangeText={setFineText}
                    keyboardType="numeric"
                  />
                </View>
              </View>

              <View style={styles.fieldGroup}>
                <Text style={styles.label}>Catatan / Deskripsi</Text>
                <TextInput
                  style={[styles.input, { minHeight: 68, textAlignVertical: 'top' }]}
                  value={deskripsi}
                  onChangeText={setDeskripsi}
                  multiline
                  placeholder="Keterangan ruang, fasilitas, atau catatan khusus."
                  placeholderTextColor="#94A3B8"
                />
              </View>

              <View style={styles.switchRow}>
                {/* Sakelar pengatur status aktif/nonaktif laboratorium terhadap pembuatan sesi baru. */}
                <View style={styles.flexOne}>
                  <Text style={styles.label}>Status Laboratorium Aktif</Text>
                  <Text style={styles.switchHint}>
                    Lab nonaktif tidak ditampilkan pada pilihan pembuatan sesi baru.
                  </Text>
                </View>
                <Switch
                  value={isActive}
                  onValueChange={setIsActive}
                  trackColor={{ false: '#CBD5E1', true: Colors.aslabAccent }}
                />
              </View>
            </ScrollView>

            <View style={styles.modalFooter}>
              {/* Bagian footer modal berisi tombol batal dan tombol simpan data laboratorium. */}
              <Pressable
                style={({ pressed }) => [styles.btnSecondary, styles.flexOne, pressed && styles.pressed]}
                onPress={() => setFormVisible(false)}
                disabled={saving}>
                <Text style={styles.btnSecondaryText}>Batal</Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [styles.btnPrimary, styles.flexOne, pressed && styles.pressed]}
                onPress={handleSave}
                disabled={saving}>
                {saving ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.btnPrimaryText}>
                    {editingLab ? 'Simpan Perubahan' : 'Simpan Lab'}
                  </Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      <ConfirmationModal
        visible={Boolean(deleteTarget)}
        title={
          deactivateOffer
            ? `Nonaktifkan ${deleteTarget?.nama ?? 'Lab'}?`
            : `Hapus ${deleteTarget?.nama ?? 'Lab'}?`
        }
        description={
          deactivateOffer ??
          'Laboratorium ini akan dihapus permanen bila tidak memiliki anggota aktif maupun sesi terkait.'
        }
        confirmText={deactivateOffer ? 'Nonaktifkan Lab' : 'Ya, Hapus'}
        cancelText="Batal"
        confirmVariant="danger"
        isLoading={deleting}
        onConfirm={handleConfirmDeleteOrDeactivate}
        onCancel={() => {
          setDeleteTarget(null);
          setDeactivateOffer(null);
        }}
      />
      {/* Modal konfirmasi ganda yang mendukung penghapusan permanen atau penonaktifan lab demi menjaga histori. */}
    </View>
  );
}

const styles = StyleSheet.create({
  // Definisi gaya tampilan untuk kolom cari, daftar kartu lab, chip filter, panel GPS, dan modal konfigurasi lab.
  root: { flex: 1, backgroundColor: '#F8FAFC' },
  stickySearchWrap: {
    maxWidth: 960,
    width: '100%',
    alignSelf: 'center',
    paddingHorizontal: Platform.OS === 'web' ? 20 : 14,
    paddingTop: 12,
    paddingBottom: 4,
  },
  listContent: {
    maxWidth: 960,
    width: '100%',
    alignSelf: 'center',
    paddingHorizontal: Platform.OS === 'web' ? 20 : 14,
    paddingTop: 14,
    paddingBottom: Platform.OS === 'web' ? 96 : 32,
  },
  headerBlock: { gap: 10, marginBottom: 12 },
  screenTitle: { fontSize: 22, fontWeight: '700', color: '#0F172A', letterSpacing: -0.3 },
  screenSubtitle: { fontSize: 13.5, color: '#64748B', lineHeight: 20 },
  topButtonRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  btnPrimary: {
    backgroundColor: Colors.aslabAccent,
    borderRadius: 10,
    paddingHorizontal: 16,
    paddingVertical: 11,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnPrimaryText: { fontSize: 13.5, fontWeight: '700', color: '#FFFFFF' },
  btnOutlineIndigo: {
    backgroundColor: Colors.aslabTint,
    borderWidth: 1,
    borderColor: Colors.aslabBorder,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnOutlineIndigoText: { fontSize: 13.5, fontWeight: '700', color: Colors.aslabAccent },
  btnSecondary: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnSecondaryText: { fontSize: 13, fontWeight: '700', color: '#334155' },
  btnDangerOutline: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnDangerOutlineText: { fontSize: 13, fontWeight: '700', color: '#DC2626' },
  pressed: { opacity: 0.85 },
  bannerBox: { borderRadius: 12, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 11 },
  bannerSuccess: { backgroundColor: '#F0FDF4', borderColor: '#BBF7D0' },
  bannerError: { backgroundColor: '#FEF2F2', borderColor: '#FECACA' },
  bannerText: { fontSize: 13, fontWeight: '600' },
  bannerSuccessText: { color: '#15803D' },
  bannerErrorText: { color: '#B91C1C' },
  filterChipRow: { gap: 8, paddingBottom: 2 },
  filterChip: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 6,
    minHeight: 34,
    justifyContent: 'center',
  },
  filterChipActive: { backgroundColor: Colors.aslabTint, borderColor: Colors.aslabAccent },
  filterChipText: { fontSize: 12, fontWeight: '700', color: '#475569' },
  filterChipTextActive: { color: Colors.aslabAccent, fontWeight: '700' },
  searchInput: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 14,
    color: '#0F172A',
    minHeight: 44,
  },
  labCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 16,
    marginBottom: 12,
    gap: 12,
  },
  labTitleWrap: { gap: 4 },
  kodeRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  kodeChip: {
    backgroundColor: Colors.aslabTint,
    borderWidth: 1,
    borderColor: Colors.aslabBorder,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  kodeChipText: { fontSize: 11, fontWeight: '800', color: Colors.aslabAccent },
  statusBadge: { borderRadius: 20, paddingHorizontal: 9, paddingVertical: 3, borderWidth: 1 },
  statusActive: { backgroundColor: '#DCFCE7', borderColor: '#86EFAC' },
  statusInactive: { backgroundColor: '#F1F5F9', borderColor: '#CBD5E1' },
  statusText: { fontSize: 11, fontWeight: '700' },
  statusActiveText: { color: '#15803D' },
  statusInactiveText: { color: '#64748B' },
  courseTag: { fontSize: 11.5, fontWeight: '600', color: '#64748B' },
  labName: { fontSize: 16.5, fontWeight: '800', color: '#0F172A' },
  labBuilding: { fontSize: 13, color: '#64748B' },
  specGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  specBox: {
    flexGrow: 1,
    minWidth: 130,
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 10,
    gap: 2,
  },
  specLabel: { fontSize: 11, fontWeight: '600', color: '#64748B' },
  specValue: { fontSize: 14, fontWeight: '800', color: '#0F172A' },
  coordText: { fontSize: 12, color: '#64748B' },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  loadingBox: { paddingVertical: 48, alignItems: 'center', gap: 10 },
  loadingLabel: { fontSize: 13, color: '#64748B' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 14,
  },
  modalCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    width: '100%',
    maxWidth: 620,
    maxHeight: '92%',
    overflow: 'hidden',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  modalTitle: { fontSize: 17, fontWeight: '800', color: '#0F172A' },
  closeBtn: { paddingHorizontal: 10, paddingVertical: 6, minHeight: 44, justifyContent: 'center' },
  closeBtnText: { fontSize: 13, fontWeight: '700', color: '#64748B' },
  modalScroll: { flexShrink: 1 },
  modalBody: { padding: 18, gap: 12 },
  fieldGroup: { gap: 6 },
  label: { fontSize: 12.5, fontWeight: '700', color: '#334155' },
  input: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: '#0F172A',
    minHeight: 44,
  },
  rowTwo: { flexDirection: 'row', gap: 10 },
  rowThree: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  flexOne: { flex: 1, minWidth: 110 },
  gpsPanel: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 12,
    gap: 10,
  },
  gpsHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  gpsTitle: { fontSize: 13, fontWeight: '700', color: '#0F172A' },
  btnGps: {
    backgroundColor: Colors.aslabTint,
    borderWidth: 1,
    borderColor: Colors.aslabBorder,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    minHeight: 44,
    justifyContent: 'center',
  },
  btnGpsText: { fontSize: 12, fontWeight: '700', color: Colors.aslabAccent },
  gpsNoticeText: { fontSize: 12, color: '#475569' },
  gpsSettingsLink: { fontSize: 12, fontWeight: '700', color: Colors.aslabAccent },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 4 },
  switchHint: { fontSize: 12, color: '#64748B', marginTop: 2 },
  modalFooter: {
    flexDirection: 'row',
    gap: 10,
    padding: 16,
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
  },
});
