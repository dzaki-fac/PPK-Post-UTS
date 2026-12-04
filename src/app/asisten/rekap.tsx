import { router } from 'expo-router';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { notifyHeaderScroll } from '@/utils/header-scroll';
import {
  Animated,
  FlatList,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
// Mengimpor router Expo, hook React, utilitas scroll header, dan komponen UI React Native

import { EmptyState } from '@/components/empty-state';
import { PaginationControls } from '@/components/pagination-controls';
import { StatusBadge } from '@/components/status-badge';
import { useAuth } from '@/context/auth-context';
import { usePraktikum } from '@/context/praktikum-context';
import { DEFAULT_PAGE_SIZE, usePagination } from '@/hooks/use-pagination';
import {
  normalizeClassCode,
  subscribeAllAttendances,
  subscribePraktikanUsers,
} from '@/services/attendance-service';
import { subscribePraktikanMembersByLabIds } from '@/services/lab-member-service';
import { buildFallbackDefaultLabs, subscribeLabs } from '@/services/lab-service';
import {
  LeaveRequestDocument,
  subscribeLeaveRequests,
} from '@/services/leave-service';
import { subscribeSessionsByLabIds } from '@/services/session-service';
import {
  AttendanceDocument,
  LabLocationDocument,
  LabMemberDocument,
  Sesi,
  SessionDocument,
  UserDocument,
} from '@/types/praktikum';
// Mengimpor komponen lokal, konteks autentikasi/praktikum, layanan Firestore, dan tipe data

type RekapSesiItem = {
  sesi: Sesi | SessionDocument;
  totalKelas: number;
  totalHadir: number;
  totalTerlambat: number;
  totalIzin: number;
  persentase: number;
  daftarMahasiswa: {
    praktikan: { id: string; nama: string; nim: string; kelas: string };
    hadir: boolean;
    terlambat: boolean;
    lateMinutes?: number;
    izin: boolean;
    waktuHadir?: string;
    alasanIzin?: string;
  }[];
};
// Struktur data rekapitulasi kehadiran per sesi beserta roster status tiap mahasiswa

export default function RekapAsistenScreen() {
  // Layar rekapitulasi presensi praktikum untuk asisten
  const { userDoc } = useAuth();
  // Mengambil dokumen pengguna asisten yang sedang login
  const { sesiList: dummySesi, presensiList: dummyPresensi, daftarPraktikan: dummyStudents } = usePraktikum();
  // Mengambil data cadangan lokal dari konteks praktikum jika belum terhubung Firestore
  const [expandedSesiId, setExpandedSesiId] = useState<string | null>(null);
  // Menyimpan ID sesi yang kartu roster mahasiswanya sedang dibuka
  const [statusFilter, setStatusFilter] = useState<'semua' | 'dibuka' | 'ditutup'>('semua');
  // Menyimpan filter status sesi (semua, dibuka, atau ditutup)
  const [classFilter, setClassFilter] = useState<'semua' | 'A' | 'B'>('semua');
  // Menyimpan filter kelas praktikan yang sedang dipilih
  const [labFilter, setLabFilter] = useState<string>('semua');
  // Menyimpan filter laboratorium yang sedang dipilih
  const [approvedLeaves, setApprovedLeaves] = useState<LeaveRequestDocument[]>([]);
  // Menyimpan daftar pengajuan izin yang telah disetujui
  const [firestoreSessions, setFirestoreSessions] = useState<SessionDocument[]>([]);
  // Menyimpan daftar sesi praktikum dari Firestore untuk lab yang diampu
  const [sessionsLoaded, setSessionsLoaded] = useState(false);
  // Menandai apakah data sesi awal dari Firestore sudah selesai dimuat
  const [labs, setLabs] = useState<LabLocationDocument[]>([]);
  // Menyimpan daftar lokasi laboratorium dari Firestore
  const [firestoreAttendances, setFirestoreAttendances] = useState<AttendanceDocument[]>([]);
  // Menyimpan seluruh catatan presensi mahasiswa dari Firestore
  const [firestoreStudents, setFirestoreStudents] = useState<UserDocument[]>([]);
  // Menyimpan seluruh data akun pengguna praktikan dari Firestore
  const [labMembers, setLabMembers] = useState<LabMemberDocument[]>([]);
  // Menyimpan data anggota praktikan per laboratorium yang diampu

  const rawLabIds = userDoc?.labIds;
  // Mengambil array ID laboratorium yang diampu asisten
  const rawLabId = userDoc?.labId;
  // Mengambil ID laboratorium tunggal sebagai cadangan
  const assignedLabIds = useMemo(() => {
    // Menentukan daftar ID laboratorium final yang menjadi cakupan asisten
    if (rawLabIds && rawLabIds.length > 0) return rawLabIds;
    if (rawLabId) return [rawLabId];
    return [];
  }, [rawLabIds, rawLabId]);

  useEffect(() => {
    // Berlangganan pembaruan real-time sesi, lab, presensi, praktikan, anggota lab, dan izin disetujui
    const unsubSessions = subscribeSessionsByLabIds(
      assignedLabIds,
      (items) => {
        setFirestoreSessions(items);
        setSessionsLoaded(true);
      },
      () => setSessionsLoaded(true)
    );
    // Listener real-time sesi praktikum berdasarkan lab yang diampu

    const unsubLabs = subscribeLabs(
      (items) => setLabs(items.length > 0 ? items : buildFallbackDefaultLabs()),
      () => setLabs(buildFallbackDefaultLabs())
    );
    // Listener real-time daftar laboratorium dengan fallback default

    const unsubAttendances = subscribeAllAttendances((items) => {
      setFirestoreAttendances(items);
    });
    // Listener real-time seluruh data presensi mahasiswa

    const unsubStudents = subscribePraktikanUsers((items) => {
      setFirestoreStudents(items);
    });
    // Listener real-time seluruh akun pengguna praktikan

    const unsubMembers = subscribePraktikanMembersByLabIds(
      assignedLabIds,
      (items) => setLabMembers(items),
      () => setLabMembers([])
    );
    // Listener real-time keanggotaan praktikan pada lab yang diampu

    const unsubLeaves = subscribeLeaveRequests((data) => {
      setApprovedLeaves(data.filter((r) => r.status === 'disetujui'));
    }, 'disetujui');
    // Listener real-time khusus permohonan izin berstatus disetujui

    return () => {
      unsubSessions();
      unsubLabs();
      unsubAttendances();
      unsubStudents();
      unsubMembers();
      unsubLeaves();
    };
    // Membersihkan seluruh listener Firestore saat komponen dilepas atau lab berubah
  }, [assignedLabIds]);

  const scopedLabs = useMemo(
    () => labs.filter((l) => assignedLabIds.includes(l.id)),
    [labs, assignedLabIds]
  );
  // Menyaring daftar lab agar hanya menampilkan lab yang diampu asisten

  const sesiList = userDoc || sessionsLoaded ? firestoreSessions : dummySesi;
  // Memilih sumber daftar sesi dari Firestore atau data cadangan lokal
  const daftarMahasiswaMaster = useMemo(() => {
    // Menyusun daftar master praktikan gabungan tanpa duplikasi dari users dan labMembers
    if (userDoc || firestoreStudents.length > 0 || labMembers.length > 0) {
      const merged = new Map<
        string,
        { id: string; nama: string; nim: string; kelas: string; labId?: string; emailLower: string }
      >();

      firestoreStudents.forEach((s) => {
        // Memasukkan data praktikan dari koleksi users sebagai prioritas utama
        merged.set(s.uid, {
          id: s.uid,
          nama: s.nama,
          nim: s.nim || '-',
          kelas: s.kelas || 'A',
          labId: s.labId,
          emailLower: (s.emailLower ?? s.email ?? '').trim().toLowerCase(),
        });
      });

      const linkedEmails = new Set<string>();
      const linkedNims = new Set<string>();
      // Set penanda email dan NIM untuk mencegah duplikasi saat menggabungkan labMembers
      merged.forEach((entry) => {
        if (entry.emailLower) linkedEmails.add(entry.emailLower);
        if (entry.nim && entry.nim !== '-') linkedNims.add(entry.nim);
      });

      labMembers.forEach((m) => {
        // Menambahkan praktikan dari labMembers jika belum tercatat berdasarkan UID, email, atau NIM
        const emailLower = (m.emailLower ?? m.email ?? '').trim().toLowerCase();
        const nim = (m.nim ?? '').trim();
        if (m.uid && merged.has(m.uid)) return;
        if (emailLower && linkedEmails.has(emailLower)) return;
        if (nim && linkedNims.has(nim)) return;
        const id = m.uid || m.id;
        merged.set(id, {
          id,
          nama: m.nama,
          nim: nim || '-',
          kelas: m.kelas || 'A',
          labId: m.labId,
          emailLower,
        });
      });

      return Array.from(merged.values());
    }
    return dummyStudents.map((s) => ({
      id: s.id,
      nama: s.nama,
      nim: s.nim,
      kelas: s.kelas,
      labId: undefined as string | undefined,
      emailLower: '',
    }));
    // Menggunakan daftar praktikan dummy jika data Firestore belum tersedia
  }, [userDoc, firestoreStudents, labMembers, dummyStudents]);

  // Bangun rekap data untuk setiap sesi (dibuka dan ditutup diutamakan) sesuai filter aktif
  const rekapData: RekapSesiItem[] = useMemo(() => {
    // Menyusun rekapitulasi kehadiran per sesi sesuai filter status, kelas, dan lab
    return sesiList
      .filter((s) => {
        // Menyaring sesi agar hanya berstatus dibuka/ditutup dan cocok dengan filter aktif
        if (s.status !== 'dibuka' && s.status !== 'ditutup') return false;
        if (statusFilter !== 'semua' && s.status !== statusFilter) return false;
        if (classFilter !== 'semua' && normalizeClassCode(s.kelas) !== classFilter) return false;
        const sLabId = 'labId' in s ? s.labId : undefined;
        if (labFilter !== 'semua' && sLabId !== labFilter) return false;
        return true;
      })
      .map((sesi) => {
        // Memetakan tiap sesi menjadi ringkasan statistik dan roster status mahasiswa
        const kodeKelas = normalizeClassCode(sesi.kelas);
        const sessionLabId = 'labId' in sesi ? sesi.labId : undefined;
        const labAndClassMahasiswa = daftarMahasiswaMaster.filter((p) => {
          const matchClass = normalizeClassCode(p.kelas) === kodeKelas;
          if (!matchClass) return false;
          if (sessionLabId) return p.labId === sessionLabId;
          return true;
        });
        // Menyaring mahasiswa yang terdaftar pada kelas dan laboratorium sesi terkait
        const mahasiswaFinal = labAndClassMahasiswa;

        const attendancesForSession =
          userDoc || firestoreAttendances.length > 0
            ? firestoreAttendances.filter((a) => a.sessionId === sesi.id)
            : dummyPresensi.filter((p) => p.sesiId === sesi.id);
        // Mengambil seluruh catatan presensi yang terkait dengan sesi ini

        const daftar = mahasiswaFinal.map((m) => {
          // Mencocokkan tiap mahasiswa dengan catatan presensi dan izin yang disetujui
          const record = attendancesForSession.find(
            (pres) =>
              ('studentId' in pres ? pres.studentId : pres.praktikanId) === m.id ||
              ('studentNim' in pres && m.nim && m.nim !== '-' && pres.studentNim === m.nim)
          );
          // Mencari catatan kehadiran mahasiswa berdasarkan ID atau NIM
          const leave = approvedLeaves.find(
            (l) =>
              l.sessionId === sesi.id &&
              (l.studentId === m.id || (m.nim && m.nim !== '-' && l.studentNim === m.nim))
          );
          // Mencari pengajuan izin disetujui untuk mahasiswa pada sesi ini
          const isExcusedDoc =
            record && 'attendanceStatus' in record && record.attendanceStatus === 'izin';
          const isLateDoc =
            record && 'attendanceStatus' in record && record.attendanceStatus === 'terlambat';
          const lateMinutes =
            record && 'lateness' in record ? record.lateness?.minutesAfterStart : undefined;
          // Mengekstrak status izin, terlambat, dan durasi keterlambatan dari dokumen presensi
          return {
            praktikan: m,
            hadir: Boolean(record) && !isExcusedDoc,
            terlambat: Boolean(isLateDoc),
            lateMinutes,
            izin: Boolean(isExcusedDoc) || (!record && Boolean(leave)),
            waktuHadir: record?.waktuKehadiran,
            alasanIzin: leave?.alasan,
          };
        });

        const totalHadir = daftar.filter((d) => d.hadir).length;
        const totalTerlambat = daftar.filter((d) => d.terlambat).length;
        const totalIzin = daftar.filter((d) => d.izin).length;
        const totalKelas = mahasiswaFinal.length;
        const persentase =
          totalKelas > 0 ? Math.round((totalHadir / totalKelas) * 100) : 0;
        // Menghitung total hadir, terlambat, izin, jumlah peserta, dan persentase kehadiran

        return {
          sesi,
          totalKelas,
          totalHadir,
          totalTerlambat,
          totalIzin,
          persentase,
          daftarMahasiswa: daftar,
        };
      });
  }, [
    sesiList,
    statusFilter,
    classFilter,
    labFilter,
    firestoreAttendances,
    dummyPresensi,
    daftarMahasiswaMaster,
    approvedLeaves,
    userDoc,
  ]);

  const listRef = useRef<FlatList<RekapSesiItem>>(null);
  const pagination = usePagination(
    rekapData,
    DEFAULT_PAGE_SIZE,
    `${statusFilter}:${classFilter}:${labFilter}`
  );

  const scopedSessionIds = useMemo(() => new Set(sesiList.map((s) => s.id)), [sesiList]);
  // Set ID sesi yang berada dalam cakupan lab asisten
  const totalSesiDiproses = rekapData.length;
  // Jumlah total sesi yang tampil pada rekap saat ini
  const totalPresensiMasuk = useMemo(
    () =>
      userDoc || firestoreAttendances.length > 0
        ? firestoreAttendances.filter(
            (a) => scopedSessionIds.has(a.sessionId) && a.attendanceStatus !== 'izin'
          ).length
        : dummyPresensi.length,
    [userDoc, firestoreAttendances, scopedSessionIds, dummyPresensi]
  );
  // Menghitung total presensi hadir yang masuk pada seluruh sesi lab diampu
  const rataRataKehadiran = useMemo(() => {
    // Menghitung rata-rata persentase kehadiran dari seluruh sesi yang direkap
    if (rekapData.length === 0) return 0;
    const totalPersen = rekapData.reduce((acc, curr) => acc + curr.persentase, 0);
    return Math.round(totalPersen / rekapData.length);
  }, [rekapData]);

  const toggleExpand = (id: string) => {
    // Membuka atau menutup detail roster mahasiswa pada kartu sesi yang ditekan
    setExpandedSesiId((prev) => (prev === id ? null : id));
  };

  const renderRekapCard = ({ item }: { item: RekapSesiItem }) => {
    // Merender kartu rekap satu sesi praktikum beserta roster mahasiswa yang dapat diperluas
    const isExpanded = expandedSesiId === item.sesi.id;
    // Menentukan apakah kartu sesi ini sedang dalam kondisi terbuka

    return (
      <View style={styles.card}>
        {/* Kartu rekapitulasi kehadiran untuk satu sesi praktikum */}
        <Pressable
          style={styles.cardHeaderPressable}
          onPress={() => toggleExpand(item.sesi.id)}>
          {/* Header kartu yang dapat ditekan untuk menampilkan/menyembunyikan roster */}
          <View style={styles.cardHeaderTop}>
            <Text style={styles.praktikumTitle}>{item.sesi.praktikum}</Text>
            <View style={styles.headerBadges}>
              <View>
                <StatusBadge status={item.sesi.status} size="small" />
              </View>
              <View style={styles.kelasChip}>
                <Text style={styles.kelasText}>{item.sesi.kelas}</Text>
              </View>
            </View>
          </View>

          {item.sesi.materi ? (
            <Text style={styles.materiText} numberOfLines={2}>
              {item.sesi.materi}
            </Text>
          ) : null}

          {/* Quick Stats Row */}
          <View style={styles.quickStatsRow}>
            {/* Baris statistik ringkas jumlah kehadiran, izin, dan persentase */}
            <View style={styles.quickStatItem}>
              <Text style={styles.quickStatLabel}>Kehadiran:</Text>
              <Text style={styles.quickStatValue}>
                {item.totalHadir}/{item.totalKelas} Hadir{item.totalIzin > 0 ? ` • ${item.totalIzin} Izin` : ''}
              </Text>
            </View>
            <View style={styles.quickStatItem}>
              <Text style={styles.quickStatLabel}>Persentase:</Text>
              <Text
                style={[
                  styles.quickStatValue,
                  { color: item.persentase >= 75 ? '#15803D' : '#D97706' },
                ]}>
                {item.persentase}%
              </Text>
            </View>
          </View>

          {/* Progress Bar */}
          <View style={styles.progressContainer}>
            {/* Bilah progres visual persentase kehadiran sesi */}
            <View style={styles.progressBarBackground}>
              <View
                style={[
                  styles.progressBarFill,
                  { width: `${Math.min(item.persentase, 100)}%` },
                ]}
              />
            </View>
          </View>

          <View style={styles.toggleRow}>
            <Text style={styles.toggleText}>
              {isExpanded ? 'Sembunyikan Roster Mahasiswa' : 'Lihat Detail Roster Mahasiswa'}
            </Text>
          </View>
        </Pressable>

        {/* Collapsible Student Roster List */}
        {isExpanded ? (
          <View style={styles.rosterContainer}>
            {/* Daftar detail status kehadiran tiap mahasiswa saat kartu diperluas */}
            <View style={styles.rosterDivider} />
            <Text style={styles.rosterSectionTitle}>
              Roster Mahasiswa ({item.daftarMahasiswa.length})
            </Text>

            <View style={styles.studentList}>
              {/* Daftar baris mahasiswa beserta badge hadir, terlambat, izin, atau belum hadir */}
              {item.daftarMahasiswa.map(({ praktikan, hadir, terlambat, lateMinutes, izin, waktuHadir }) => (
                <View key={praktikan.id} style={styles.studentRow}>
                  <View style={styles.studentAvatar}>
                    <Text style={styles.studentAvatarText}>
                      {praktikan.nama.charAt(0)}
                    </Text>
                  </View>
                  <View style={styles.studentMeta}>
                    <Text style={styles.studentName}>{praktikan.nama}</Text>
                    <Text style={styles.studentSub}>NIM: {praktikan.nim}</Text>
                  </View>

                  <View style={styles.statusCol}>
                    {terlambat ? (
                      <View style={styles.lateBadge}>
                        <Text style={styles.lateBadgeText}>
                          Terlambat{lateMinutes !== undefined ? ` (${lateMinutes}m)` : ''}
                        </Text>
                        {waktuHadir ? (
                          <Text style={styles.lateTimeText}>
                            {waktuHadir.includes(',')
                              ? waktuHadir.split(',')[1]?.trim()
                              : waktuHadir}
                          </Text>
                        ) : null}
                      </View>
                    ) : hadir ? (
                      <View style={styles.hadirBadge}>
                        <Text style={styles.hadirBadgeText}>Hadir</Text>
                        {waktuHadir ? (
                          <Text style={styles.hadirTimeText}>
                            {waktuHadir.includes(',')
                              ? waktuHadir.split(',')[1]?.trim()
                              : waktuHadir}
                          </Text>
                        ) : null}
                      </View>
                    ) : izin ? (
                      <View style={styles.izinBadge}>
                        <Text style={styles.izinBadgeText}>Izin</Text>
                        <Text style={styles.izinSubText}>Disetujui</Text>
                      </View>
                    ) : (
                      <View style={styles.belumHadirBadge}>
                        <Text style={styles.belumHadirBadgeText}>Belum Hadir</Text>
                      </View>
                    )}
                  </View>
                </View>
              ))}
            </View>
          </View>
        ) : null}
      </View>
    );
  };

  const renderHeader = () => (
    <View style={styles.header}>
      {/* Bagian header layar rekap berisi judul, pintasan moderasi izin, metrik, dan filter */}
      <Text style={styles.headerTitle}>Rekapitulasi Presensi</Text>

      {/* Banner Menuju Panel Moderasi Izin */}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Buka Panel Moderasi Izin Asprak"
        onPress={() => router.push('/asisten/moderasi-izin')}
        style={({ pressed }) => [styles.moderasiBanner, pressed && styles.cardPressed]}>
        {/* Tombol banner navigasi cepat menuju halaman moderasi izin praktikum */}
        <View style={styles.moderasiBannerLeft}>
          <Text style={styles.moderasiBannerTitle}>Panel Moderasi Izin Praktikum</Text>
          <Text style={styles.moderasiBannerSub}>
            Tinjau dan putuskan permohonan izin ketidakhadiran praktikan.
          </Text>
        </View>
        <View style={styles.moderasiBannerButton}>
          <Text style={styles.moderasiBannerButtonText}>Buka Panel</Text>
        </View>
      </Pressable>

      {/* Aggregate Stats Banner */}
      <View style={styles.metricsGrid}>
        {/* Grid kartu statistik agregat sesi berjalan, presensi masuk, dan rata-rata hadir */}
        <View style={styles.metricCard}>
          <Text style={styles.metricVal}>{totalSesiDiproses}</Text>
          <Text style={styles.metricLbl}>Sesi Berjalan</Text>
          <Text style={styles.metricDesc}>Dibuka & Ditutup</Text>
        </View>

        <View style={[styles.metricCard, styles.metricCardPresensi]}>
          <Text style={[styles.metricVal, { color: '#0D9488' }]}>{totalPresensiMasuk}</Text>
          <Text style={styles.metricLbl}>Presensi Masuk</Text>
          <Text style={styles.metricDesc}>Kehadiran Tercatat</Text>
        </View>

        <View style={[styles.metricCard, styles.metricCardActive]}>
          <Text style={[styles.metricVal, { color: '#16A34A' }]}>{rataRataKehadiran}%</Text>
          <Text style={styles.metricLbl}>Rata-rata Hadir</Text>
          <Text style={styles.metricDesc}>Persentase Kehadiran</Text>
        </View>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.filterRow}>
        {/* Baris chip filter horizontal untuk status sesi praktikum */}
        {(
          [
            { key: 'semua', label: 'Semua Status' },
            { key: 'dibuka', label: 'Sesi Dibuka' },
            { key: 'ditutup', label: 'Sesi Ditutup' },
          ] as const
        ).map((st) => {
          const active = statusFilter === st.key;
          return (
            <Pressable
              key={st.key}
              onPress={() => setStatusFilter(st.key)}
              style={[styles.filterChip, active && styles.filterChipActive]}>
              <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>
                {st.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.filterRow}>
        {/* Baris chip filter horizontal untuk memilih kelas praktikum */}
        {(
          [
            { key: 'semua', label: 'Semua Kelas' },
            { key: 'A', label: 'Kelas A' },
            { key: 'B', label: 'Kelas B' },
          ] as const
        ).map((c) => {
          const active = classFilter === c.key;
          return (
            <Pressable
              key={c.key}
              onPress={() => setClassFilter(c.key)}
              style={[styles.filterChip, active && styles.filterChipActive]}>
              <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>
                {c.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {scopedLabs.length > 0 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterRow}>
          {/* Baris chip filter horizontal untuk memilih laboratorium yang diampu */}
          <Pressable
            onPress={() => setLabFilter('semua')}
            style={[styles.filterChip, labFilter === 'semua' && styles.filterChipActive]}>
            <Text style={[styles.filterChipText, labFilter === 'semua' && styles.filterChipTextActive]}>
              Semua Lab
            </Text>
          </Pressable>
          {scopedLabs.map((l) => {
            const active = labFilter === l.id;
            return (
              <Pressable
                key={l.id}
                onPress={() => setLabFilter(l.id)}
                style={[styles.filterChip, active && styles.filterChipActive]}>
                <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>
                  {l.kode} • {l.nama}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}
    </View>
  );

  return (
    <View style={styles.container}>
      {/* Kontainer utama layar rekapitulasi presensi */}
      <Animated.View style={[{ flex: 1 }, pagination.transitionStyle]}>
        <FlatList
          ref={listRef}
          data={pagination.paginatedItems}
          extraData={`${statusFilter}:${classFilter}:${labFilter}:${pagination.page}`}
          initialNumToRender={DEFAULT_PAGE_SIZE}
          maxToRenderPerBatch={DEFAULT_PAGE_SIZE}
          windowSize={5}
          keyExtractor={(item) => item.sesi.id}
          renderItem={renderRekapCard}
          ListHeaderComponent={renderHeader}
          ListFooterComponent={
            <PaginationControls
              page={pagination.page}
              totalPages={pagination.totalPages}
              totalItems={pagination.totalItems}
              startIndex={pagination.startIndex}
              endIndex={pagination.endIndex}
              accentColor="#0D9488"
              itemLabel="rekap sesi"
              onPageChange={(next) => pagination.setPageAndScrollTop(next, listRef)}
            />
          }
          contentContainerStyle={styles.listContainer}
          onScroll={(e) => notifyHeaderScroll(e.nativeEvent.contentOffset.y)}
          scrollEventThrottle={16}
          showsVerticalScrollIndicator={false}
          ListEmptyComponent={
            <EmptyState
              title="Belum Ada Rekap Presensi"
              message="Rekap kehadiran akan muncul setelah Anda membuka sesi praktikum pada tab Jadwal."
              actionText="Buka Jadwal Praktikum"
              onAction={() => router.push('/asisten/jadwal')}
            />
          }
        />
      </Animated.View>
      {/* Daftar gulir kartu rekap sesi presensi beserta tampilan kosong */}
    </View>
  );
}

const styles = StyleSheet.create({
  // Definisi gaya visual untuk layar rekapitulasi presensi asisten
  container: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  listContainer: {
    width: '100%',
    maxWidth: 960,
    alignSelf: 'center',
    paddingHorizontal: Platform.OS === 'web' ? 20 : 14,
    paddingTop: 20,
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
    backgroundColor: '#F0FDFA',
    borderWidth: 1,
    borderColor: '#99F6E4',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 16,
  },
  eyebrowText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#0D9488',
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
  metricCardPresensi: {
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
  },
  metricCardActive: {
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
  },
  metricVal: {
    fontSize: 24,
    fontWeight: '900',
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
  },
  cardHeaderPressable: {
    gap: 8,
  },
  cardHeaderTop: {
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
    fontSize: 16,
    fontWeight: '800',
    color: '#0F172A',
    lineHeight: 22,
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
  quickStatsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: '#F8FAFC',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    marginTop: 4,
  },
  quickStatItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  quickStatLabel: {
    fontSize: 12,
    color: '#64748B',
    fontWeight: '500',
  },
  quickStatValue: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0F172A',
  },
  progressContainer: {
    marginTop: 4,
  },
  progressBarBackground: {
    height: 6,
    backgroundColor: '#E2E8F0',
    borderRadius: 3,
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    backgroundColor: '#0D9488',
    borderRadius: 3,
  },
  toggleRow: {
    alignItems: 'center',
    paddingTop: 8,
  },
  toggleText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0D9488',
  },
  rosterContainer: {
    marginTop: 8,
  },
  rosterDivider: {
    height: 1,
    backgroundColor: '#F1F5F9',
    marginBottom: 12,
  },
  rosterSectionTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#334155',
    marginBottom: 10,
  },
  studentList: {
    gap: 8,
  },
  studentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 10,
    backgroundColor: '#F8FAFC',
    borderRadius: 8,
    gap: 10,
  },
  studentAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  studentAvatarText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#475569',
  },
  studentMeta: {
    flex: 1,
  },
  studentName: {
    fontSize: 13,
    fontWeight: '600',
    color: '#0F172A',
  },
  studentSub: {
    fontSize: 11,
    color: '#64748B',
  },
  statusCol: {
    alignItems: 'flex-end',
  },
  hadirBadge: {
    alignItems: 'flex-end',
  },
  hadirBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#15803D',
  },
  hadirTimeText: {
    fontSize: 10,
    color: '#16A34A',
  },
  lateBadge: {
    alignItems: 'flex-end',
  },
  lateBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#D97706',
  },
  lateTimeText: {
    fontSize: 10,
    color: '#B45309',
  },
  filterRow: {
    gap: 8,
    paddingVertical: 2,
  },
  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 18,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  filterChipActive: {
    backgroundColor: '#0D9488',
    borderColor: '#0D9488',
  },
  filterChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#475569',
  },
  filterChipTextActive: {
    color: '#FFFFFF',
  },
  belumHadirBadge: {
    backgroundColor: '#FEE2E2',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
  },
  belumHadirBadgeText: {
    fontSize: 10,
    fontWeight: '600',
    color: '#DC2626',
  },
  izinBadge: {
    backgroundColor: '#DBEAFE',
    borderWidth: 1,
    borderColor: '#93C5FD',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 2,
    alignItems: 'center',
  },
  izinBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#1E40AF',
  },
  izinSubText: {
    fontSize: 9,
    fontWeight: '600',
    color: '#2563EB',
  },
  moderasiBanner: {
    backgroundColor: '#F0FDFA',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#99F6E4',
    padding: 14,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
  },
  moderasiBannerLeft: {
    flex: 1,
    gap: 2,
  },
  moderasiBannerTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#0F766E',
  },
  moderasiBannerSub: {
    fontSize: 11,
    color: '#115E59',
    lineHeight: 16,
  },
  moderasiBannerButton: {
    backgroundColor: '#0D9488',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  moderasiBannerButtonText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
  },
  cardPressed: {
    opacity: 0.85,
  },
});
