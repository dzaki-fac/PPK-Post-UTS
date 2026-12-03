import { router, type Href } from 'expo-router';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { notifyHeaderScroll } from '@/utils/header-scroll';
import {
  ActivityIndicator,
  Animated,
  FlatList,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
// Mengimpor navigasi Expo Router, hooks React, utilitas scroll header, dan komponen UI React Native

import { EmptyState } from '@/components/empty-state';
import { ListItemSeparator12, PaginationControls } from '@/components/pagination-controls';
import { SesiCard } from '@/components/sesi-card';
import { useAuth } from '@/context/auth-context';
import { DEFAULT_PAGE_SIZE, usePagination } from '@/hooks/use-pagination';
import { normalizeClassCode, subscribeAllAttendances } from '@/services/attendance-service';
import { buildFallbackDefaultLabs, subscribeLabs } from '@/services/lab-service';
import { LeaveRequestDocument, subscribeLeaveRequests } from '@/services/leave-service';
import {
  isSessionExpired,
  subscribeSessionsByLabIds,
  updateSessionStatus,
} from '@/services/session-service';
import {
  AttendanceDocument,
  LabLocationDocument,
  SessionDocument,
  SessionStatus,
} from '@/types/praktikum';
// Mengimpor komponen lokal, konteks autentikasi, layanan Firestore (presensi, lab, izin, sesi), dan tipe data praktikum

type FilterType = 'semua' | SessionStatus;
// Tipe filter status sesi praktikum (semua atau status tertentu)
type ClassFilterType = 'semua' | 'A' | 'B';
// Tipe filter kelas praktikum (semua, Kelas A, atau Kelas B)

export default function JadwalAsprakScreen() {
  // Mendeklarasikan layar utama jadwal dan pelaksanaan sesi praktikum untuk Asprak
  const { userDoc } = useAuth();
  // Mengambil dokumen profil pengguna Asprak yang sedang login
  const [sesiList, setSesiList] = useState<SessionDocument[]>([]);
  // Menyimpan daftar sesi praktikum pada laboratorium yang diampu
  const [labs, setLabs] = useState<LabLocationDocument[]>([]);
  // Menyimpan daftar data lokasi laboratorium dari Firestore
  const [attendances, setAttendances] = useState<AttendanceDocument[]>([]);
  // Menyimpan daftar seluruh catatan presensi mahasiswa
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequestDocument[]>([]);
  // Menyimpan daftar pengajuan izin praktikan
  const [loadingSessions, setLoadingSessions] = useState(true);
  // Menandakan apakah data sesi praktikum masih dalam proses pemuatan awal
  const [filter, setFilter] = useState<FilterType>('semua');
  // Menyimpan pilihan filter status sesi yang sedang aktif
  const [classFilter, setClassFilter] = useState<ClassFilterType>('semua');
  // Menyimpan pilihan filter kelas yang sedang aktif
  const [labFilter, setLabFilter] = useState<string>('semua');
  // Menyimpan pilihan filter laboratorium yang sedang aktif

  const rawLabIds = userDoc?.labIds;
  const rawLabId = userDoc?.labId;
  // Mengambil daftar ID lab (jamak atau tunggal) yang ditugaskan ke akun Asprak
  const assignedLabIds = useMemo(() => {
    if (rawLabIds && rawLabIds.length > 0) return rawLabIds;
    if (rawLabId) return [rawLabId];
    return [];
  }, [rawLabIds, rawLabId]);
  // Menormalkan daftar ID laboratorium yang diampu menjadi array string

  useEffect(() => {
    const unsubSessions = subscribeSessionsByLabIds(
      assignedLabIds,
      (items) => {
        setSesiList(items);
        setLoadingSessions(false);
      },
      () => setLoadingSessions(false),
      { autoCloseExpired: true }
    );
    // Berlangganan real-time daftar sesi sesuai lab yang diampu dengan penutupan otomatis sesi kedaluwarsa

    const unsubLabs = subscribeLabs(
      (items) => setLabs(items.length > 0 ? items : buildFallbackDefaultLabs()),
      () => setLabs(buildFallbackDefaultLabs())
    );
    // Berlangganan real-time data laboratorium dengan fallback default bila kosong/gagal

    const unsubAttendances = subscribeAllAttendances((items) => {
      setAttendances(items);
    });
    // Berlangganan real-time seluruh data presensi untuk menghitung statistik kehadiran

    const unsubLeaves = subscribeLeaveRequests((items) => {
      setLeaveRequests(items);
    });
    // Berlangganan real-time pengajuan izin untuk memantau izin menunggu dan jumlah izin per sesi

    return () => {
      unsubSessions();
      unsubLabs();
      unsubAttendances();
      unsubLeaves();
    };
    // Membersihkan seluruh listener Firestore saat komponen dibongkar atau daftar lab berubah
  }, [assignedLabIds]);

  useEffect(() => {
    const timer = setInterval(() => {
      sesiList.forEach((s) => {
        if (s.status === 'dibuka' && isSessionExpired(s)) {
          updateSessionStatus(s.id, 'ditutup').catch(() => {});
        }
      });
    }, 30000);
    // Memeriksa setiap 30 detik apakah ada sesi terbuka yang sudah melewati waktu selesai untuk ditutup otomatis
    return () => clearInterval(timer);
    // Menghentikan interval pengecekan saat komponen dibongkar atau daftar sesi diperbarui
  }, [sesiList]);

  const scopedLabs = useMemo(
    () => labs.filter((l) => assignedLabIds.includes(l.id)),
    [labs, assignedLabIds]
  );
  // Menyaring daftar laboratorium agar hanya menampilkan lab yang diampu Asprak

  const scopedSessionIds = useMemo(() => new Set(sesiList.map((s) => s.id)), [sesiList]);
  // Membuat himpunan ID sesi dalam cakupan lab Asprak untuk pencarian cepat

  const scopedAttendances = useMemo(
    () =>
      attendances.filter(
        (a) => scopedSessionIds.has(a.sessionId) && a.attendanceStatus !== 'izin'
      ),
    [attendances, scopedSessionIds]
  );
  // Menyaring catatan presensi masuk (hadir/terlambat) yang termasuk dalam sesi lab Asprak

  const pendingLeaves = useMemo(
    () =>
      leaveRequests.filter(
        (r) => r.status === 'menunggu' && scopedSessionIds.has(r.sessionId)
      ).length,
    [leaveRequests, scopedSessionIds]
  );
  // Menghitung jumlah pengajuan izin berstatus menunggu pada sesi yang diampu

  const statusScopedSesiList = useMemo(() => {
    return sesiList.filter((s) => {
      const matchStatus = filter === 'semua' || s.status === filter;
      const matchLab = labFilter === 'semua' || s.labId === labFilter;
      return matchStatus && matchLab;
    });
  }, [sesiList, filter, labFilter]);
  // Menyaring sesi berdasarkan status dan lab untuk menghitung jumlah pada chip filter kelas

  const classScopedSesiList = useMemo(() => {
    return sesiList.filter((s) => {
      const matchClass = classFilter === 'semua' || normalizeClassCode(s.kelas) === classFilter;
      const matchLab = labFilter === 'semua' || s.labId === labFilter;
      return matchClass && matchLab;
    });
  }, [sesiList, classFilter, labFilter]);
  // Menyaring sesi berdasarkan kelas dan lab untuk menghitung jumlah pada chip filter status

  const labScopedSesiList = useMemo(() => {
    return sesiList.filter((s) => {
      const matchStatus = filter === 'semua' || s.status === filter;
      const matchClass = classFilter === 'semua' || normalizeClassCode(s.kelas) === classFilter;
      return matchStatus && matchClass;
    });
  }, [sesiList, filter, classFilter]);
  // Menyaring sesi berdasarkan status dan kelas untuk menghitung jumlah pada chip filter lab

  const filteredSesiList = useMemo(() => {
    const matched = sesiList.filter((s) => {
      const matchStatus = filter === 'semua' || s.status === filter;
      const matchClass = classFilter === 'semua' || normalizeClassCode(s.kelas) === classFilter;
      const matchLab = labFilter === 'semua' || s.labId === labFilter;
      return matchStatus && matchClass && matchLab;
    });
    // Menyaring daftar sesi berdasarkan kombinasi filter status, kelas, dan laboratorium
    const statusRank = (status: SessionStatus) =>
      status === 'dibuka' ? 0 : status === 'belum-dibuka' ? 1 : 2;
    // Menentukan prioritas urutan status sesi: dibuka paling atas, lalu belum-dibuka, lalu ditutup
    return [...matched].sort((a, b) => {
      const rankDiff = statusRank(a.status) - statusRank(b.status);
      if (rankDiff !== 0) return rankDiff;
      const aTime = a.openedAt || a.updatedAt || a.createdAt;
      const bTime = b.openedAt || b.updatedAt || b.createdAt;
      return bTime.localeCompare(aTime);
    });
    // Mengurutkan sesi berdasarkan prioritas status lalu waktu terbaru
  }, [sesiList, filter, classFilter, labFilter]);

  const listRef = useRef<FlatList<SessionDocument>>(null);
  const pagination = usePagination(
    filteredSesiList,
    DEFAULT_PAGE_SIZE,
    `${filter}:${classFilter}:${labFilter}`
  );

  const totalSesi = sesiList.length;
  const totalDibuka = sesiList.filter((s) => s.status === 'dibuka').length;
  const totalPresensiMasuk = scopedAttendances.length;
  const totalDitutup = sesiList.filter((s) => s.status === 'ditutup').length;
  // Menghitung metrik ringkasan: total sesi, sesi dibuka, presensi masuk, dan sesi ditutup

  const handleCardPress = (sesi: SessionDocument) => {
    router.push({
      pathname: '/asisten/detail-sesi/[id]',
      params: { id: sesi.id },
    });
    // Membuka halaman detail sesi praktikum sesuai ID kartu yang ditekan
  };

  const renderItem = ({ item }: { item: SessionDocument }) => {
    const totalHadir = attendances.filter(
      (p) => p.sessionId === item.id && p.attendanceStatus !== 'izin'
    ).length;
    // Menghitung jumlah mahasiswa hadir/terlambat untuk kartu sesi ini
    const totalIzin = leaveRequests.filter(
      (l) => l.sessionId === item.id && (l.status === 'disetujui' || l.status === 'menunggu')
    ).length;
    // Menghitung jumlah mahasiswa izin (disetujui/menunggu) untuk kartu sesi ini

    return (
      <SesiCard
        sesi={item}
        role="asprak"
        totalHadir={totalHadir}
        totalIzin={totalIzin}
        onPress={() => handleCardPress(item)}
      />
    );
  };
  // Merender setiap item sesi praktikum menggunakan komponen SesiCard

  const renderHeader = () => (
    <View style={styles.header}>
      {/* Bagian header daftar yang berisi judul, kartu metrik, banner, dan filter */}
      <View style={styles.titleBlock}>
        {/* Blok judul halaman pelaksanaan sesi praktikum */}
        <Text style={styles.headerTitle}>Pelaksanaan Sesi Praktikum</Text>
      </View>

      <View style={styles.metricsGrid}>
        {/* Grid kartu ringkasan statistik sesi, presensi, dan izin menunggu */}
        <View style={styles.metricCard}>
          {/* Kartu metrik total seluruh sesi pada lab yang diampu */}
          <Text style={styles.metricVal}>{totalSesi}</Text>
          <Text style={styles.metricLbl}>Total Sesi</Text>
          <Text style={styles.metricDesc}>Lab diampu</Text>
        </View>

        <View style={[styles.metricCard, styles.metricCardDibuka]}>
          {/* Kartu metrik jumlah sesi yang sedang dibuka */}
          <Text style={[styles.metricVal, { color: '#16A34A' }]}>{totalDibuka}</Text>
          <Text style={styles.metricLbl}>Sesi Dibuka</Text>
          <Text style={styles.metricDesc}>Presensi aktif</Text>
        </View>

        <View style={[styles.metricCard, styles.metricCardPresensi]}>
          {/* Kartu metrik total presensi masuk (hadir dan terlambat) */}
          <Text style={[styles.metricVal, { color: '#0D9488' }]}>{totalPresensiMasuk}</Text>
          <Text style={styles.metricLbl}>Presensi Masuk</Text>
          <Text style={styles.metricDesc}>Hadir & terlambat</Text>
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Buka Panel Moderasi Izin"
          onPress={() => router.push('/asisten/moderasi-izin')}
          style={({ pressed }) => [
            styles.metricCard,
            pendingLeaves > 0 && styles.metricCardIzin,
            pressed && styles.chipPressed,
          ]}>
          {/* Kartu metrik interaktif izin menunggu yang mengarah ke panel moderasi izin */}
          <Text
            style={[
              styles.metricVal,
              { color: pendingLeaves > 0 ? '#D97706' : '#64748B' },
            ]}>
            {pendingLeaves}
          </Text>
          <Text style={styles.metricLbl}>Izin Menunggu</Text>
          <Text style={styles.metricDesc}>
            {pendingLeaves > 0 ? 'Perlu ditinjau' : 'Semua ditinjau'}
          </Text>
        </Pressable>

        <View style={styles.metricCard}>
          {/* Kartu metrik jumlah sesi yang telah ditutup */}
          <Text style={[styles.metricVal, { color: '#64748B' }]}>{totalDitutup}</Text>
          <Text style={styles.metricLbl}>Sesi Ditutup</Text>
          <Text style={styles.metricDesc}>Selesai</Text>
        </View>
      </View>

      {pendingLeaves > 0 ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push('/asisten/moderasi-izin')}
          style={({ pressed }) => [styles.pendingLeaveBanner, pressed && styles.chipPressed]}>
          {/* Banner notifikasi pengajuan izin menunggu yang dapat ditekan untuk moderasi */}
          <View style={styles.pendingLeaveBadge}>
            <Text style={styles.pendingLeaveBadgeText}>MODERASI IZIN ({pendingLeaves})</Text>
          </View>
          <View style={styles.pendingLeaveContent}>
            <Text style={styles.pendingLeaveTitle}>
              Terdapat {pendingLeaves} pengajuan izin praktikan menunggu keputusan Anda
            </Text>
            <Text style={styles.pendingLeaveSubtitle}>
              Izin yang disetujui dicatat sebagai tidak hadir dengan izin dan bebas denda.
            </Text>
          </View>
          <View style={styles.pendingLeaveActionBtn}>
            <Text style={styles.pendingLeaveActionText}>Tinjau</Text>
          </View>
        </Pressable>
      ) : null}

      <Pressable
        accessibilityRole="button"
        onPress={() => router.push('/asisten/peta-lab' as Href)}
        style={({ pressed }) => [styles.mapBanner, pressed && styles.chipPressed]}>
        {/* Banner pintasan menuju halaman pemantauan peta laboratorium secara real-time */}
        <View style={styles.mapBannerLeft}>
          <View style={styles.mapBannerTagRow}>
            <Text style={styles.mapBannerTitle}>Monitoring Peta Laboratorium</Text>
            <View style={styles.mapTag}>
              <Text style={styles.mapTagText}>REAL-TIME</Text>
            </View>
          </View>
          <Text style={styles.mapBannerSub}>
            Pantau persebaran ruang lab, koordinat, dan aktivitas sesi berlangsung
          </Text>
        </View>
        <View style={styles.mapBannerBtn}>
          <Text style={styles.mapBannerBtnText}>Peta Lab</Text>
        </View>
      </Pressable>

      <View style={styles.filterSection}>
        {/* Bagian kumpulan chip filter status sesi, kelas, dan laboratorium */}
        <Text style={styles.filterTitle}>Filter Status Sesi:</Text>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterRow}>
          {/* Daftar horizontal chip filter berdasarkan status sesi */}
          {(
            [
              { key: 'semua', label: `Semua (${classScopedSesiList.length})` },
              {
                key: 'dibuka',
                label: `Dibuka (${classScopedSesiList.filter((s) => s.status === 'dibuka').length})`,
              },
              {
                key: 'belum-dibuka',
                label: `Belum Dibuka (${classScopedSesiList.filter((s) => s.status === 'belum-dibuka').length})`,
              },
              {
                key: 'ditutup',
                label: `Ditutup (${classScopedSesiList.filter((s) => s.status === 'ditutup').length})`,
              },
            ] as const
          ).map((f) => {
            const active = filter === f.key;
            return (
              <Pressable
                key={f.key}
                onPress={() => setFilter(f.key)}
                style={({ pressed }) => [
                  styles.filterChip,
                  active && styles.filterChipActive,
                  pressed && styles.chipPressed,
                ]}>
                <Text
                  style={[
                    styles.filterChipText,
                    active && styles.filterChipTextActive,
                  ]}>
                  {f.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <Text style={styles.filterTitle}>Filter Kelas:</Text>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterRow}>
          {/* Daftar horizontal chip filter berdasarkan kelas praktikum */}
          {(
            [
              { key: 'semua', label: `Semua Kelas (${statusScopedSesiList.length})` },
              {
                key: 'A',
                label: `Kelas A (${statusScopedSesiList.filter((s) => normalizeClassCode(s.kelas) === 'A').length})`,
              },
              {
                key: 'B',
                label: `Kelas B (${statusScopedSesiList.filter((s) => normalizeClassCode(s.kelas) === 'B').length})`,
              },
            ] as const
          ).map((c) => {
            const active = classFilter === c.key;
            return (
              <Pressable
                key={c.key}
                onPress={() => setClassFilter(c.key)}
                style={({ pressed }) => [
                  styles.filterChip,
                  active && styles.filterChipActive,
                  pressed && styles.chipPressed,
                ]}>
                <Text
                  style={[
                    styles.filterChipText,
                    active && styles.filterChipTextActive,
                  ]}>
                  {c.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {scopedLabs.length > 0 ? (
          <>
            {/* Menampilkan filter laboratorium jika Asprak memiliki minimal satu lab yang diampu */}
            <Text style={styles.filterTitle}>Filter Laboratorium:</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.filterRow}>
              {/* Daftar horizontal chip filter berdasarkan laboratorium yang diampu */}
              <Pressable
                onPress={() => setLabFilter('semua')}
                style={({ pressed }) => [
                  styles.filterChip,
                  labFilter === 'semua' && styles.filterChipActive,
                  pressed && styles.chipPressed,
                ]}>
                <Text
                  style={[
                    styles.filterChipText,
                    labFilter === 'semua' && styles.filterChipTextActive,
                  ]}>
                  Semua Lab ({labScopedSesiList.length})
                </Text>
              </Pressable>
              {scopedLabs.map((l) => {
                const active = labFilter === l.id;
                const count = labScopedSesiList.filter((s) => s.labId === l.id).length;
                return (
                  <Pressable
                    key={l.id}
                    onPress={() => setLabFilter(l.id)}
                    style={({ pressed }) => [
                      styles.filterChip,
                      active && styles.filterChipActive,
                      pressed && styles.chipPressed,
                    ]}>
                    <Text
                      style={[
                        styles.filterChipText,
                        active && styles.filterChipTextActive,
                      ]}>
                      {l.kode} • {l.nama} ({count})
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </>
        ) : null}
      </View>
    </View>
  );

  const hasActiveFilter = filter !== 'semua' || classFilter !== 'semua' || labFilter !== 'semua';
  // Mengecek apakah ada filter status, kelas, atau laboratorium yang sedang aktif

  return (
    <View style={styles.root}>
      {/* Wadah utama layar daftar jadwal sesi Asprak */}
      <Animated.View style={[styles.listAnimWrap, pagination.transitionStyle]}>
        <FlatList
          ref={listRef}
          data={pagination.paginatedItems}
          extraData={`${filter}:${classFilter}:${labFilter}:${pagination.page}`}
          initialNumToRender={DEFAULT_PAGE_SIZE}
          maxToRenderPerBatch={DEFAULT_PAGE_SIZE}
          windowSize={5}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          ListHeaderComponent={renderHeader()}
          ListFooterComponent={
            <PaginationControls
              page={pagination.page}
              totalPages={pagination.totalPages}
              totalItems={pagination.totalItems}
              startIndex={pagination.startIndex}
              endIndex={pagination.endIndex}
              accentColor="#0D9488"
              itemLabel="sesi"
              onPageChange={(next) => pagination.setPageAndScrollTop(next, listRef)}
            />
          }
          contentContainerStyle={styles.listContent}
          onScroll={(e) => notifyHeaderScroll(e.nativeEvent.contentOffset.y)}
          scrollEventThrottle={16}
          ItemSeparatorComponent={ListItemSeparator12}
          ListEmptyComponent={
          loadingSessions ? (
            <View style={styles.loadingWrap}>
              {/* Tampilan indikator loading saat sesi praktikum sedang dimuat */}
              <ActivityIndicator size="large" color="#0D9488" />
              <Text style={styles.loadingText}>Memuat sesi praktikum...</Text>
            </View>
          ) : (
            <EmptyState
              title={
                hasActiveFilter && sesiList.length > 0
                  ? 'Tidak Ada Sesi Sesuai Filter'
                  : 'Belum Ada Sesi di Lab Anda'
              }
              message={
                hasActiveFilter && sesiList.length > 0
                  ? 'Tidak ditemukan sesi untuk kombinasi filter status, kelas, dan lab saat ini.'
                  : assignedLabIds.length === 0
                  ? 'Akun Asprak Anda belum ditugaskan ke laboratorium mana pun. Hubungi Aslab untuk penugasan lab.'
                  : 'Jadwal sesi praktikum dibuat oleh Aslab untuk laboratorium yang Anda ampu.'
              }
              actionText={hasActiveFilter ? 'Reset Filter' : undefined}
              onAction={
                hasActiveFilter
                  ? () => {
                      setFilter('semua');
                      setClassFilter('semua');
                      setLabFilter('semua');
                    }
                  : undefined
              }
            />
          )
        }
        />
      </Animated.View>
      {/* Daftar gulir sesi praktikum dengan header statistik, filter, dan status kosong */}
    </View>
  );
}

const styles = StyleSheet.create({
  // Definisi gaya tampilan untuk daftar sesi, kartu metrik, banner izin/peta, chip filter, dan loading
  root: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  listAnimWrap: {
    flex: 1,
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
    gap: 14,
    marginBottom: 14,
  },
  eyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
  },
  eyebrowBadge: {
    backgroundColor: '#F0FDFA',
    borderWidth: 1,
    borderColor: '#99F6E4',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 20,
  },
  eyebrowText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#0D9488',
    letterSpacing: 0.6,
  },
  liveTag: {
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 20,
  },
  liveTagText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#15803D',
  },
  titleBlock: {
    gap: 6,
  },
  headerTitle: {
    fontSize: 22,
    fontWeight: '700',
    color: '#0F172A',
    letterSpacing: -0.2,
  },
  headerSubtitle: {
    fontSize: 13,
    color: '#475569',
    lineHeight: 19,
  },
  scopePill: {
    alignSelf: 'flex-start',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginTop: 2,
  },
  scopePillText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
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
  metricCardDibuka: {
    backgroundColor: '#FFFFFF',
    borderColor: '#E2E8F0',
  },
  metricCardPresensi: {
    backgroundColor: '#FFFFFF',
    borderColor: '#E2E8F0',
  },
  metricCardIzin: {
    backgroundColor: '#FFFFFF',
    borderColor: '#E2E8F0',
  },
  metricVal: {
    fontSize: 22,
    fontWeight: '700',
    color: '#0F172A',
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
  pendingLeaveBanner: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 14,
    padding: 14,
    gap: 8,
  },
  pendingLeaveBadge: {
    alignSelf: 'flex-start',
    backgroundColor: '#FEF3C7',
    borderRadius: 20,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  pendingLeaveBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#B45309',
  },
  pendingLeaveContent: {
    gap: 2,
  },
  pendingLeaveTitle: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#92400E',
  },
  pendingLeaveSubtitle: {
    fontSize: 12,
    color: '#B45309',
  },
  pendingLeaveActionBtn: {
    alignSelf: 'flex-end',
  },
  pendingLeaveActionText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#B45309',
  },
  mapBanner: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#99F6E4',
    borderRadius: 14,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  mapBannerLeft: {
    flex: 1,
    gap: 4,
  },
  mapBannerTagRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  mapBannerTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#0F172A',
  },
  mapTag: {
    backgroundColor: '#F0FDFA',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 20,
  },
  mapTagText: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#0D9488',
  },
  mapBannerSub: {
    fontSize: 12,
    color: '#64748B',
  },
  mapBannerBtn: {
    backgroundColor: '#0D9488',
    borderRadius: 10,
    paddingHorizontal: 12,
    minHeight: 40,
    justifyContent: 'center',
  },
  mapBannerBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  filterSection: {
    gap: 8,
  },
  filterTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#475569',
  },
  filterRow: {
    gap: 8,
  },
  filterChip: {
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
  filterChipActive: {
    backgroundColor: '#0D9488',
    borderColor: '#0D9488',
  },
  filterChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
  },
  filterChipTextActive: {
    color: '#FFFFFF',
  },
  chipPressed: {
    opacity: 0.82,
    transform: [{ scale: 0.98 }],
  },
  loadingWrap: {
    paddingVertical: 40,
    alignItems: 'center',
    gap: 10,
  },
  loadingText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#64748B',
  },
});
