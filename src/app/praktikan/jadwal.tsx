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
// Mengimpor router, hook React, utilitas scroll header, dan komponen UI React Native

import { EmptyState } from '@/components/empty-state';
import { PaginationControls } from '@/components/pagination-controls';
import { SesiCard } from '@/components/sesi-card';
import { useAuth } from '@/context/auth-context';
import { DEFAULT_PAGE_SIZE, usePagination } from '@/hooks/use-pagination';
import {
  normalizeClassCode,
  subscribeStudentAttendances,
} from '@/services/attendance-service';
import {
  LeaveRequestDocument,
  subscribeStudentLeaveRequests,
} from '@/services/leave-service';
import {
  subscribeSessions,
} from '@/services/session-service';
import {
  AttendanceDocument,
  SessionDocument,
  SessionStatus,
} from '@/types/praktikum';
// Mengimpor komponen tampilan sesi, konteks autentikasi, layanan Firestore, dan tipe data praktikum

type StatusFilter = 'semua' | SessionStatus;
// Tipe filter status sesi yang mencakup semua status atau status spesifik sesi

export default function PraktikanJadwalScreen() {
  // Komponen layar daftar jadwal praktikum milik praktikan
  const { user, userDoc } = useAuth();
  // Mengambil data akun autentikasi dan dokumen profil praktikan
  const [sesiList, setSesiList] = useState<SessionDocument[]>([]);
  // State seluruh daftar sesi praktikum yang disinkronkan dari Firestore
  const [myAttendances, setMyAttendances] = useState<AttendanceDocument[]>([]);
  // State daftar catatan kehadiran milik praktikan yang sedang masuk
  const [myLeaves, setMyLeaves] = useState<LeaveRequestDocument[]>([]);
  // State daftar pengajuan izin ketidakhadiran milik praktikan
  const [loadingSessions, setLoadingSessions] = useState(true);
  // State indikator pemuatan awal jadwal sesi dari Firestore
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('semua');
  // State filter status sesi yang sedang aktif dipilih pengguna

  const studentUid = userDoc?.uid || user?.uid;
  // Menentukan UID praktikan dari profil Firestore atau akun Firebase Auth

  useEffect(() => {
    // Mendaftarkan listener real-time untuk sesi praktikum, presensi, dan pengajuan izin
    const unsubSessions = subscribeSessions(
      (items) => {
        setSesiList(items);
        // Memperbarui daftar sesi praktikum secara real-time
        setLoadingSessions(false);
        // Menghentikan indikator loading setelah data sesi berhasil dimuat
      },
      () => {
        setLoadingSessions(false);
        // Menghentikan indikator loading apabila terjadi galat saat memuat sesi
      },
      { autoCloseExpired: false }
    );

    let unsubAttendances: (() => void) | null = null;
    // Menyimpan fungsi berhenti berlangganan listener presensi praktikan
    let unsubLeaves: (() => void) | null = null;
    // Menyimpan fungsi berhenti berlangganan listener pengajuan izin praktikan

    if (studentUid) {
      // Mendaftarkan listener kehadiran dan izin hanya jika UID praktikan tersedia
      unsubAttendances = subscribeStudentAttendances(studentUid, (items) => {
        setMyAttendances(items);
        // Memperbarui daftar riwayat kehadiran praktikan
      });
      unsubLeaves = subscribeStudentLeaveRequests(
        studentUid,
        (items) => {
          setMyLeaves(items);
          // Memperbarui daftar permohonan izin praktikan
        },
        userDoc?.nim
      );
    }

    return () => {
      // Membersihkan seluruh listener Firestore saat layar tidak lagi aktif
      unsubSessions();
      if (unsubAttendances) {
        unsubAttendances();
      }
      if (unsubLeaves) {
        unsubLeaves();
      }
    };
  }, [studentUid, userDoc?.nim]);

  const studentClass = normalizeClassCode(userDoc?.kelas);
  // Menormalisasi kode kelas praktikan agar pencocokan dengan sesi konsisten
  const studentLabId = userDoc?.labId?.trim() || '';
  // Mengambil ID laboratorium penempatan praktikan dengan menghapus spasi berlebih

  const scopedSesiList = useMemo(() => {
    // Menyaring daftar sesi agar hanya menampilkan sesi sesuai lab dan kelas praktikan
    if (userDoc && !studentLabId) return [];
    // Mengembalikan daftar kosong jika profil sudah dimuat namun belum memiliki labId
    return sesiList.filter((s) => {
      if (studentLabId && s.labId?.trim() !== studentLabId) {
        return false;
      }
      if (studentClass) {
        const sessionClass = normalizeClassCode(s.kelas);
        if (sessionClass && sessionClass !== studentClass) {
          return false;
        }
      }
      return true;
    });
  }, [sesiList, studentLabId, studentClass, userDoc]);

  const filteredSesiList = useMemo(() => {
    // Menyaring sesi berdasarkan chip status aktif lalu mengurutkan prioritas dan waktu terbaru
    const byStatus =
      statusFilter === 'semua'
        ? scopedSesiList
        : scopedSesiList.filter((s) => s.status === statusFilter);
    // Menerapkan filter status sesi sesuai pilihan pengguna

    const statusRank = (status: SessionStatus) =>
      status === 'dibuka' ? 0 : status === 'belum-dibuka' ? 1 : 2;
    // Memberi prioritas urutan tampilan: dibuka paling atas, lalu belum dibuka, lalu ditutup

    return [...byStatus].sort((a, b) => {
      const rankDiff = statusRank(a.status) - statusRank(b.status);
      if (rankDiff !== 0) return rankDiff;

      const aTime = a.openedAt || a.updatedAt || a.createdAt;
      const bTime = b.openedAt || b.updatedAt || b.createdAt;
      return bTime.localeCompare(aTime);
    });
  }, [scopedSesiList, statusFilter]);

  const listRef = useRef<FlatList<SessionDocument>>(null);
  const pagination = usePagination(filteredSesiList, DEFAULT_PAGE_SIZE, statusFilter);

  const totalSesi = scopedSesiList.length;
  // Menghitung total sesi praktikum yang terjadwal untuk praktikan
  const totalDibuka = scopedSesiList.filter((s) => s.status === 'dibuka').length;
  // Menghitung jumlah sesi yang sedang dibuka untuk presensi
  const totalSudahHadir = myAttendances.filter((a) => a.attendanceStatus !== 'izin').length;
  // Menghitung jumlah sesi yang sudah dihadiri (tidak termasuk status izin)
  const totalBelumBuka = scopedSesiList.filter((s) => s.status === 'belum-dibuka').length;
  // Menghitung jumlah sesi mendatang yang belum dibuka
  const totalIzinDisetujui = myLeaves.filter((l) => l.status === 'disetujui').length;
  // Menghitung jumlah pengajuan izin yang telah disetujui Asprak
  const totalIzinMenunggu = myLeaves.filter((l) => l.status === 'menunggu').length;
  // Menghitung jumlah pengajuan izin yang masih menunggu verifikasi

  const handleCardPress = (sesi: SessionDocument) => {
    // Menavigasi ke halaman detail sesi saat kartu praktikum diketuk
    router.push({
      pathname: '/praktikan/detail-sesi/[id]',
      params: { id: sesi.id },
    });
  };

  const renderItem = ({ item }: { item: SessionDocument }) => {
    // Merender setiap kartu sesi beserta status kehadiran, izin, dan tombol pintas presensi
    const presensiItem = myAttendances.find((p) => p.sessionId === item.id);
    // Mencari catatan presensi praktikan untuk sesi ini
    const leaveItem = myLeaves.find((l) => l.sessionId === item.id);
    // Mencari catatan pengajuan izin praktikan untuk sesi ini
    const isExcused = presensiItem?.attendanceStatus === 'izin';
    // Menentukan apakah catatan kehadiran bertipe izin yang telah disetujui
    const isHadir = Boolean(presensiItem && !isExcused);
    // Menentukan apakah praktikan sudah tercatat hadir secara fisik
    const effectiveLeaveStatus = isExcused ? 'disetujui' : leaveItem?.status;
    // Menentukan status izin efektif yang ditampilkan pada kartu sesi

    return (
      <SesiCard
        sesi={item}
        role="praktikan"
        isHadir={isHadir}
        waktuHadir={presensiItem?.waktuKehadiran}
        leaveStatus={effectiveLeaveStatus}
        leaveCategory={leaveItem?.aiClassification?.category}
        onPress={() => handleCardPress(item)}
        onPresensiPress={
          item.status === 'dibuka' &&
          !isHadir &&
          effectiveLeaveStatus !== 'disetujui' &&
          effectiveLeaveStatus !== 'menunggu' &&
          (!studentLabId || item.labId === studentLabId) &&
          (!studentClass || normalizeClassCode(item.kelas) === studentClass)
            ? () =>
                router.push({
                  pathname: '/praktikan/presensi',
                  params: { sessionId: item.id, ts: String(Date.now()) },
                } as unknown as Href)
            : undefined
        }
      />
    );
  };

  const renderHeader = () => (
    <View style={styles.header}>
      {/* Bagian header daftar jadwal berisi judul, notifikasi izin, kartu metrik, dan filter */}
      <Text style={styles.headerTitle}>Jadwal Praktikum</Text>

      {/* Notice jika ada izin yang sedang menunggu keputusan */}
      {totalIzinMenunggu > 0 && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Pantau Status Izin Menunggu"
          onPress={() => router.push('/praktikan/riwayat')}
          style={({ pressed }) => [styles.pendingStudentNotice, pressed && styles.cardPressed]}>
          {/* Banner notifikasi interaktif menuju halaman riwayat izin yang menunggu verifikasi */}
          <View style={{ flex: 1 }}>
            <Text style={styles.pendingStudentTitle}>
              {totalIzinMenunggu} Pengajuan Izin Menunggu Verifikasi Asprak
            </Text>
            <Text style={styles.pendingStudentSub}>
              Ketuk untuk memantau status persetujuan izin Anda.
            </Text>
          </View>
          <Text style={styles.pendingStudentAction}>Cek Status</Text>
        </Pressable>
      )}

      {/* Metrics Overview Cards */}
      <View style={styles.metricsGrid}>
        {/* Kumpulan kartu ringkasan statistik sesi, kehadiran, dan izin praktikan */}
        <View style={styles.metricCard}>
          <Text style={styles.metricVal}>{totalSesi}</Text>
          <Text style={styles.metricLbl}>Total Sesi</Text>
          <Text style={styles.metricDesc}>Terjadwal</Text>
        </View>

        <View style={[styles.metricCard, styles.metricCardDibuka]}>
          <Text style={[styles.metricVal, { color: '#16A34A' }]}>{totalDibuka}</Text>
          <Text style={styles.metricLbl}>Sesi Dibuka</Text>
          <Text style={styles.metricDesc}>Presensi Aktif</Text>
        </View>

        <View style={[styles.metricCard, styles.metricCardHadir]}>
          <Text style={[styles.metricVal, { color: '#EA580C' }]}>{totalSudahHadir}</Text>
          <Text style={styles.metricLbl}>Sudah Hadir</Text>
          <Text style={styles.metricDesc}>Tercatat Sistem</Text>
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Lihat Riwayat Izin"
          onPress={() => router.push('/praktikan/riwayat')}
          style={({ pressed }) => [
            styles.metricCard,
            styles.metricCardIzin,
            pressed && styles.cardPressed,
          ]}>
          <Text style={[styles.metricVal, { color: '#2563EB' }]}>
            {totalIzinDisetujui}
          </Text>
          <Text style={styles.metricLbl}>Izin Disetujui</Text>
          <Text style={styles.metricDesc}>
            {totalIzinMenunggu > 0 ? `${totalIzinMenunggu} Menunggu ` : 'Riwayat Izin'}
          </Text>
        </Pressable>

        <View style={styles.metricCard}>
          <Text style={[styles.metricVal, { color: '#64748B' }]}>{totalBelumBuka}</Text>
          <Text style={styles.metricLbl}>Belum Buka</Text>
          <Text style={styles.metricDesc}>Sesi Mendatang</Text>
        </View>
      </View>

      {/* Filter Section */}
      <View style={styles.filterSection}>
        {/* Bagian chip filter horizontal untuk menyaring sesi berdasarkan status */}
        <Text style={styles.filterTitle}>Filter Status Sesi:</Text>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterRow}>
          <FilterChip
            label="Semua Status"
            active={statusFilter === 'semua'}
            count={scopedSesiList.length}
            onPress={() => setStatusFilter('semua')}
          />
          <FilterChip
            label="Dibuka"
            active={statusFilter === 'dibuka'}
            count={scopedSesiList.filter((s) => s.status === 'dibuka').length}
            variant="dibuka"
            onPress={() => setStatusFilter('dibuka')}
          />
          <FilterChip
            label="Belum Dibuka"
            active={statusFilter === 'belum-dibuka'}
            count={scopedSesiList.filter((s) => s.status === 'belum-dibuka').length}
            variant="belum-dibuka"
            onPress={() => setStatusFilter('belum-dibuka')}
          />
          <FilterChip
            label="Ditutup"
            active={statusFilter === 'ditutup'}
            count={scopedSesiList.filter((s) => s.status === 'ditutup').length}
            variant="ditutup"
            onPress={() => setStatusFilter('ditutup')}
          />
        </ScrollView>
      </View>
    </View>
  );

  const hasActiveFilter = statusFilter !== 'semua';
  // Menandakan apakah filter status spesifik sedang diterapkan

  return (
    <View style={styles.container}>
      {/* Wadah utama layar jadwal praktikum dengan daftar FlatList */}
      <Animated.View style={[{ flex: 1 }, pagination.transitionStyle]}>
        <FlatList
          ref={listRef}
          data={pagination.paginatedItems}
          extraData={`${statusFilter}:${pagination.page}`}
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
              accentColor="#EA580C"
              itemLabel="sesi"
              onPageChange={(next) => pagination.setPageAndScrollTop(next, listRef)}
            />
          }
          contentContainerStyle={styles.listContainer}
          onScroll={(e) => notifyHeaderScroll(e.nativeEvent.contentOffset.y)}
          scrollEventThrottle={16}
          showsVerticalScrollIndicator={false}
          ListEmptyComponent={
            loadingSessions ? (
              <View style={styles.loadingState}>
                {/* Tampilan indikator loading saat jadwal sedang disinkronkan */}
                <ActivityIndicator size="large" color="#EA580C" />
                <Text style={styles.loadingStateText}>
                  Menyinkronkan jadwal praktikum dari Firestore...
                </Text>
              </View>
            ) : (
              <EmptyState
                title="Tidak Ada Sesi"
                message={
                  statusFilter === 'semua'
                    ? `Belum ada jadwal praktikum untuk lab${studentClass ? ` & Kelas ${studentClass}` : ''} Anda saat ini.`
                    : `Tidak ada sesi praktikum dengan status "${statusFilter}" pada lab${studentClass ? ` & Kelas ${studentClass}` : ''} Anda.`
                }
                actionText={hasActiveFilter ? 'Reset Filter' : undefined}
                onAction={hasActiveFilter ? () => setStatusFilter('semua') : undefined}
              />
            )
          }
        />
      </Animated.View>
    </View>
  );
}

function FilterChip({
  label,
  active,
  count,
  onPress,
}: {
  label: string;
  active: boolean;
  count?: number;
  variant?: SessionStatus;
  onPress: () => void;
}) {
  // Komponen tombol chip filter status sesi beserta lencana jumlah item
  const getBadgeStyle = () => {
    // Mengembalikan gaya latar belakang chip sesuai status aktif atau tidak aktif
    if (active) return styles.chipActive;
    return styles.chipInactive;
  };

  const getTextStyle = () => {
    // Mengembalikan gaya teks label chip sesuai status aktif atau tidak aktif
    if (active) return styles.chipTextActive;
    return styles.chipTextInactive;
  };

  return (
    <Pressable
      style={({ pressed }) => [
        styles.chip,
        getBadgeStyle(),
        pressed && styles.chipPressed,
      ]}
      onPress={onPress}>
      {/* Tombol chip interaktif dengan label status dan lencana angka opsional */}
      <Text style={[styles.chipText, getTextStyle()]}>{label}</Text>
      {count !== undefined ? (
        <View style={[styles.countBadge, active && styles.countBadgeActive]}>
          <Text style={[styles.countText, active && styles.countTextActive]}>
            {count}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // Kumpulan gaya tata letak untuk layar jadwal, kartu metrik, chip filter, dan status loading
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
    backgroundColor: '#FFF7ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 16,
  },
  eyebrowText: {
    fontSize: 11,
    fontWeight: '800',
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
  scopePill: {
    alignSelf: 'flex-start',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  scopePillText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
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
  },
  metricCardDibuka: {
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
  },
  metricCardHadir: {
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
  },
  metricCardIzin: {
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
  },
  pendingStudentNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 12,
    padding: 12,
    gap: 10,
    marginTop: 6,
  },
  pendingStudentTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#92400E',
  },
  pendingStudentSub: {
    fontSize: 11,
    color: '#B45309',
    marginTop: 1,
  },
  pendingStudentAction: {
    fontSize: 12,
    fontWeight: '800',
    color: '#B45309',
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
  filterSection: {
    gap: 8,
    marginTop: 8,
  },
  filterTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#334155',
  },
  filterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 2,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 34,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    borderWidth: 1,
  },
  chipInactive: {
    backgroundColor: '#FFFFFF',
    borderColor: '#CBD5E1',
  },
  chipActive: {
    backgroundColor: '#EA580C',
    borderColor: '#EA580C',
  },
  chipPressed: {
    opacity: 0.85,
  },
  chipText: {
    fontSize: 12,
    fontWeight: '700',
  },
  chipTextInactive: {
    color: '#475569',
  },
  chipTextActive: {
    color: '#FFFFFF',
  },
  countBadge: {
    marginLeft: 6,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 10,
    backgroundColor: '#E2E8F0',
  },
  countBadgeActive: {
    backgroundColor: 'rgba(255, 255, 255, 0.3)',
  },
  countText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
  },
  countTextActive: {
    color: '#FFFFFF',
  },
  mapBanner: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    padding: 14,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
  },
  mapBannerLeft: {
    flex: 1,
    gap: 3,
  },
  mapBannerTagRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  mapBannerTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0F172A',
  },
  mapTag: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 6,
  },
  mapTagText: {
    fontSize: 9.5,
    fontWeight: '700',
    color: '#475569',
    letterSpacing: 0.3,
  },
  mapBannerSub: {
    fontSize: 12,
    lineHeight: 17,
    color: '#64748B',
  },
  mapBannerBtn: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    minHeight: 36,
    justifyContent: 'center',
    alignItems: 'center',
  },
  mapBannerBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
  },
  izinBanner: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    padding: 14,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
  },
  izinBannerLeft: {
    flex: 1,
    gap: 2,
  },
  izinBannerTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0F172A',
  },
  izinBannerSub: {
    fontSize: 12,
    color: '#64748B',
    lineHeight: 17,
  },
  izinBannerBtn: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    minHeight: 36,
    justifyContent: 'center',
    alignItems: 'center',
  },
  izinBannerBtnText: {
    color: '#334155',
    fontSize: 12,
    fontWeight: '700',
  },
  cardPressed: {
    opacity: 0.85,
  },
  loadingState: {
    paddingVertical: 48,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  loadingStateText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#64748B',
  },
});
