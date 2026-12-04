import { router, type Href } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { notifyHeaderScroll } from '@/utils/header-scroll';
import {
  Animated,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { LabStatusCard } from '@/components/dashboard/lab-status-card';
import { PeriodFilterBar } from '@/components/dashboard/period-filter-bar';
import { EmptyState } from '@/components/empty-state';
import { MetricsGrid } from '@/components/metrics-grid';
import { PaginationControls } from '@/components/pagination-controls';
import { StatusBadge } from '@/components/status-badge';
import { Colors } from '@/constants/theme';
import { useAuth } from '@/context/auth-context';
import { DEFAULT_PAGE_SIZE, usePagination } from '@/hooks/use-pagination';
import { subscribeManagedCourses } from '@/services/course-service';
import {
  DashboardRawData,
  buildDashboardSnapshot,
  subscribeAslabDashboardData,
} from '@/services/dashboard-service';
import { CourseDocument } from '@/types/praktikum';
import { formatRupiah } from '@/utils/format';
import { DashboardPeriodType, formatWib, shiftWibAnchor } from '@/utils/wib';

type DashboardSectionFilter = 'semua' | 'lab' | 'jadwal' | 'riwayat' | 'keuangan';

export default function AslabDashboardScreen() {
  const { userDoc } = useAuth();
  const [courses, setCourses] = useState<CourseDocument[]>([]);
  const [period, setPeriod] = useState<DashboardPeriodType>('hari');
  const [sectionFilter, setSectionFilter] = useState<DashboardSectionFilter>('semua');
  const [anchorDate, setAnchorDate] = useState<Date>(() => new Date());
  const [loading, setLoading] = useState(true);
  const [rawData, setRawData] = useState<DashboardRawData>({
    labs: [],
    members: [],
    users: [],
    sessions: [],
    attendances: [],
    fines: [],
    payments: [],
  });

  useEffect(() => {
    if (!userDoc?.uid) return;
    return subscribeManagedCourses(userDoc.uid, userDoc.managedCourseIds, (list) =>
      setCourses(list)
    );
  }, [userDoc?.uid, userDoc?.managedCourseIds]);

  const managedCourseIds = useMemo(() => {
    const base = userDoc?.managedCourseIds ?? [];
    if (base.length === 0) return [];
    const merged = new Set(base);
    courses.forEach((c) => merged.add(c.id));
    return Array.from(merged);
  }, [userDoc?.managedCourseIds, courses]);

  useEffect(() => {
    const unsub = subscribeAslabDashboardData(managedCourseIds, (next) => {
      setRawData(next);
      setLoading(false);
    });
    return () => unsub();
  }, [managedCourseIds]);

  const snapshot = useMemo(
    () => buildDashboardSnapshot(rawData, period, anchorDate),
    [rawData, period, anchorDate]
  );

  const periodKey = `${period}:${anchorDate.toISOString().slice(0, 10)}`;
  const labStatusesPagination = usePagination(snapshot.labStatuses, DEFAULT_PAGE_SIZE, periodKey);
  const ongoingPagination = usePagination(snapshot.ongoingSessions, DEFAULT_PAGE_SIZE, periodKey);
  const upcomingPagination = usePagination(snapshot.upcomingSessions, DEFAULT_PAGE_SIZE, periodKey);
  const historyPagination = usePagination(snapshot.activityHistory, DEFAULT_PAGE_SIZE, periodKey);
  const transactionsPagination = usePagination(
    snapshot.financeSummary.transactions,
    DEFAULT_PAGE_SIZE,
    periodKey
  );

  const handleShiftPeriod = (delta: -1 | 1) => {
    setAnchorDate((prev) => shiftWibAnchor(period, prev, delta));
  };

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.scrollContent}
      onScroll={(e) => notifyHeaderScroll(e.nativeEvent.contentOffset.y)}
      scrollEventThrottle={16}
      showsVerticalScrollIndicator={false}>
      <View style={styles.centerContainer}>
        {/* Header Judul — diselaraskan dengan header utama Praktikan & Asprak */}
        <Text style={styles.screenTitle}>Dasbor Laboratorium</Text>

        {/* 4 Kartu Metrik Ringkasan — memakai MetricsGrid aman lintas platform */}
        <MetricsGrid
          accentColor={Colors.aslabPrimary}
          items={[
            {
              key: 'labs',
              label: 'Total Laboratorium',
              value: snapshot.metrics.totalLabs,
              tone: 'primary',
              hint: 'Lab aktif terkelola',
            },
            {
              key: 'praktikan',
              label: 'Total Praktikan',
              value: snapshot.metrics.totalPraktikan,
              tone: 'default',
              hint: 'Terdaftar di lab',
            },
            {
              key: 'asprak',
              label: 'Total Asprak',
              value: snapshot.metrics.totalAsprak,
              tone: 'info',
              hint: 'Pengampu sesi aktif',
            },
            {
              key: 'ongoing',
              label: 'Sesi Berlangsung',
              value: snapshot.metrics.ongoingSessionsCount,
              tone: 'success',
              hint: 'Presensi sedang dibuka',
            },
          ]}
        />

        {/* Pintasan Peta Lab — seragam dengan Praktikan & Asprak */}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Buka Peta Laboratorium"
          onPress={() => router.push('/aslab/peta-lab' as Href)}
          style={({ pressed }) => [styles.mapBanner, pressed && styles.pressed]}>
          <View style={styles.mapBannerLeft}>
            <View style={styles.mapBannerTagRow}>
              <Text style={styles.mapBannerTitle}>Peta Lokasi & Aktivitas Lab</Text>
              <View style={styles.mapTag}>
                <Text style={styles.mapTagText}>REAL-TIME</Text>
              </View>
            </View>
            <Text style={styles.mapBannerSub}>
              Pantau sebaran ruang laboratorium dan aktivitas praktikum yang berjalan.
            </Text>
          </View>
          <View style={styles.mapBannerBtn}>
            <Text style={styles.mapBannerBtnText}>Peta Lab</Text>
          </View>
        </Pressable>

        {/* Filter Periode (Hari / Minggu / Bulan) */}
        <PeriodFilterBar
          period={period}
          periodLabel={snapshot.range.label}
          onSelectPeriod={setPeriod}
          onShiftPeriod={handleShiftPeriod}
          onResetToday={() => setAnchorDate(new Date())}
        />

        {/* Chip Filter Data Dasbor — konsisten dengan gaya FilterChip Praktikan */}
        <View style={styles.filterSection}>
          <Text style={styles.filterTitle}>Filter Data:</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filterRow}>
            {(
              [
                { key: 'semua', label: 'Semua' },
                { key: 'lab', label: 'Status Lab', count: snapshot.labStatuses.length },
                {
                  key: 'jadwal',
                  label: 'Jadwal',
                  count: snapshot.ongoingSessions.length + snapshot.upcomingSessions.length,
                },
                { key: 'riwayat', label: 'Riwayat', count: snapshot.activityHistory.length },
                {
                  key: 'keuangan',
                  label: 'Keuangan',
                  count: snapshot.financeSummary.issuedCount,
                },
              ] as const
            ).map((tab) => {
              const active = sectionFilter === tab.key;
              return (
                <Pressable
                  key={tab.key}
                  onPress={() => setSectionFilter(tab.key)}
                  style={({ pressed }) => [
                    styles.filterChip,
                    active ? styles.filterChipActive : styles.filterChipInactive,
                    pressed && styles.pressed,
                  ]}>
                  <Text
                    style={[
                      styles.filterChipText,
                      active ? styles.filterChipTextActive : styles.filterChipTextInactive,
                    ]}>
                    {tab.label}
                  </Text>
                  {'count' in tab ? (
                    <View style={[styles.countBadge, active && styles.countBadgeActive]}>
                      <Text style={[styles.countText, active && styles.countTextActive]}>
                        {tab.count}
                      </Text>
                    </View>
                  ) : null}
                </Pressable>
              );
            })}
          </ScrollView>
        </View>

        {/* Skeleton saat pemuatan awal */}
        {loading ? (
          <View style={styles.skeletonGroup}>
            <View style={styles.skeletonCard} />
            <View style={styles.skeletonCard} />
          </View>
        ) : (
          <>
            {/* Bagian 1: Status Kegiatan Setiap Laboratorium */}
            {sectionFilter === 'semua' || sectionFilter === 'lab' ? (
              <View style={styles.sectionBlock}>
                <View style={styles.sectionHeader}>
                  <Text style={styles.sectionTitle}>Status Kegiatan per Laboratorium</Text>
                  <Text style={styles.sectionCount}>
                    {snapshot.labStatuses.filter((l) => l.periodSessionCount > 0).length}/
                    {snapshot.labStatuses.length} Lab Aktif
                  </Text>
                </View>
                {snapshot.labStatuses.length === 0 ? (
                  <EmptyState
                    title="Belum Ada Laboratorium Aktif"
                    message="Tambahkan laboratorium pada mata kuliah yang Anda kelola untuk mulai memantau kegiatan."
                  />
                ) : (
                  <View style={styles.cardList}>
                    <Animated.View style={[styles.cardList, labStatusesPagination.transitionStyle]}>
                      {labStatusesPagination.paginatedItems.map((item) => (
                        <LabStatusCard key={item.lab.id} item={item} />
                      ))}
                    </Animated.View>
                    <PaginationControls
                      page={labStatusesPagination.page}
                      totalPages={labStatusesPagination.totalPages}
                      totalItems={labStatusesPagination.totalItems}
                      startIndex={labStatusesPagination.startIndex}
                      endIndex={labStatusesPagination.endIndex}
                      accentColor={Colors.aslabAccent}
                      itemLabel="lab"
                      onPageChange={labStatusesPagination.setPage}
                    />
                  </View>
                )}
              </View>
            ) : null}

            {/* Bagian 2: Jadwal Berlangsung & Akan Datang */}
            {sectionFilter === 'semua' || sectionFilter === 'jadwal' ? (
              <View style={styles.sectionBlock}>
                <View style={styles.sectionHeader}>
                  <Text style={styles.sectionTitle}>Jadwal pada {snapshot.range.label}</Text>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => router.push('/aslab/jadwal' as Href)}
                    style={({ pressed }) => [styles.inlineLinkBtn, pressed && styles.pressed]}>
                    <Text style={styles.inlineLinkText}>Kelola Jadwal</Text>
                  </Pressable>
                </View>

                <Text style={styles.subSectionLabel}>
                  Sedang Berlangsung ({snapshot.ongoingSessions.length})
                </Text>
                {snapshot.ongoingSessions.length === 0 ? (
                  <EmptyState
                    title="Tidak Ada Sesi Berlangsung"
                    message={`Belum ada sesi berstatus dibuka pada ${snapshot.range.label}.`}
                  />
                ) : (
                  <View style={styles.cardList}>
                    <Animated.View style={[styles.cardList, ongoingPagination.transitionStyle]}>
                      {ongoingPagination.paginatedItems.map((sesi) => (
                        <View key={sesi.id} style={styles.compactCard}>
                          <View style={styles.compactTopRow}>
                            <Text style={styles.compactTitle}>{sesi.praktikum}</Text>
                            <View style={styles.compactBadges}>
                              <View style={styles.kelasChip}>
                                <Text style={styles.kelasChipText}>{sesi.kelas}</Text>
                              </View>
                              <StatusBadge status={sesi.status} size="small" />
                            </View>
                          </View>
                          <Text style={styles.compactMeta}>
                            {sesi.ruang} • {sesi.tanggal} • {sesi.waktuMulai} - {sesi.waktuSelesai}{' '}
                            WIB
                          </Text>
                          {sesi.materi ? (
                            <Text style={styles.compactSub}>{sesi.materi}</Text>
                          ) : null}
                        </View>
                      ))}
                    </Animated.View>
                    <PaginationControls
                      page={ongoingPagination.page}
                      totalPages={ongoingPagination.totalPages}
                      totalItems={ongoingPagination.totalItems}
                      startIndex={ongoingPagination.startIndex}
                      endIndex={ongoingPagination.endIndex}
                      accentColor={Colors.aslabAccent}
                      itemLabel="sesi"
                      onPageChange={ongoingPagination.setPage}
                    />
                  </View>
                )}

                <Text style={[styles.subSectionLabel, { marginTop: 6 }]}>
                  Terjadwal / Belum Dibuka ({snapshot.upcomingSessions.length})
                </Text>
                {snapshot.upcomingSessions.length === 0 ? (
                  <EmptyState
                    title="Tidak Ada Jadwal Terjadwal"
                    message={`Tidak ada sesi belum dibuka pada ${snapshot.range.label}.`}
                  />
                ) : (
                  <View style={styles.cardList}>
                    <Animated.View style={[styles.cardList, upcomingPagination.transitionStyle]}>
                      {upcomingPagination.paginatedItems.map((sesi) => (
                        <View key={sesi.id} style={styles.compactCard}>
                          <View style={styles.compactTopRow}>
                            <Text style={styles.compactTitle}>{sesi.praktikum}</Text>
                            <View style={styles.compactBadges}>
                              <View style={styles.kelasChip}>
                                <Text style={styles.kelasChipText}>{sesi.kelas}</Text>
                              </View>
                              <StatusBadge status={sesi.status} size="small" />
                            </View>
                          </View>
                          <Text style={styles.compactMeta}>
                            {sesi.ruang} • {sesi.tanggal} • {sesi.waktuMulai} - {sesi.waktuSelesai}{' '}
                            WIB
                          </Text>
                          {sesi.materi ? (
                            <Text style={styles.compactSub}>{sesi.materi}</Text>
                          ) : null}
                        </View>
                      ))}
                    </Animated.View>
                    <PaginationControls
                      page={upcomingPagination.page}
                      totalPages={upcomingPagination.totalPages}
                      totalItems={upcomingPagination.totalItems}
                      startIndex={upcomingPagination.startIndex}
                      endIndex={upcomingPagination.endIndex}
                      accentColor={Colors.aslabAccent}
                      itemLabel="sesi"
                      onPageChange={upcomingPagination.setPage}
                    />
                  </View>
                )}
              </View>
            ) : null}

            {/* Bagian 3: Riwayat Kegiatan Laboratorium */}
            {sectionFilter === 'semua' || sectionFilter === 'riwayat' ? (
              <View style={styles.sectionBlock}>
                <View style={styles.sectionHeader}>
                  <Text style={styles.sectionTitle}>Riwayat Kegiatan Laboratorium</Text>
                  <Text style={styles.sectionCount}>
                    {snapshot.activityHistory.length} Sesi Selesai
                  </Text>
                </View>

                {snapshot.activityHistory.length === 0 ? (
                  <EmptyState
                    title="Belum Ada Riwayat Kegiatan"
                    message={`Tidak ada sesi praktikum yang selesai pada ${snapshot.range.label}.`}
                  />
                ) : (
                  <View style={styles.cardList}>
                    <Animated.View style={[styles.cardList, historyPagination.transitionStyle]}>
                      {historyPagination.paginatedItems.map((hist) => (
                        <View key={hist.session.id} style={styles.compactCard}>
                          <View style={styles.compactTopRow}>
                            <Text style={styles.compactTitle}>{hist.session.praktikum}</Text>
                            <View style={styles.compactBadges}>
                              <View style={styles.kelasChip}>
                                <Text style={styles.kelasChipText}>{hist.session.kelas}</Text>
                              </View>
                              <StatusBadge status="ditutup" size="small" />
                            </View>
                          </View>
                          <Text style={styles.compactMeta}>
                            {hist.labName} • {hist.session.tanggal} • {hist.session.waktuMulai} -{' '}
                            {hist.session.waktuSelesai} WIB
                          </Text>
                          <Text style={styles.compactMeta}>
                            Buka: {formatWib(hist.session.openedAt)} • Tutup:{' '}
                            {formatWib(hist.session.closedAt)}
                          </Text>
                          <View style={styles.historyStatsRow}>
                            <View
                              style={[
                                styles.pillCount,
                                { backgroundColor: '#F2F8F5', borderColor: '#CBE3D6' },
                              ]}>
                              <Text style={[styles.pillCountText, { color: '#1E6B47' }]}>
                                {hist.hadirCount} Hadir
                              </Text>
                            </View>
                            <View
                              style={[
                                styles.pillCount,
                                { backgroundColor: '#FAF6EE', borderColor: '#E8D9BA' },
                              ]}>
                              <Text style={[styles.pillCountText, { color: '#8F6014' }]}>
                                {hist.terlambatCount} Terlambat
                              </Text>
                            </View>
                            <View
                              style={[
                                styles.pillCount,
                                { backgroundColor: '#F3F6FA', borderColor: '#CDD9E8' },
                              ]}>
                              <Text style={[styles.pillCountText, { color: '#2B507A' }]}>
                                {hist.izinCount} Izin
                              </Text>
                            </View>
                            <View
                              style={[
                                styles.pillCount,
                                { backgroundColor: '#F8FAFC', borderColor: '#DCE3EC' },
                              ]}>
                              <Text style={[styles.pillCountText, { color: '#475569' }]}>
                                {hist.belumHadirCount} Belum Hadir
                              </Text>
                            </View>
                          </View>
                        </View>
                      ))}
                    </Animated.View>
                    <PaginationControls
                      page={historyPagination.page}
                      totalPages={historyPagination.totalPages}
                      totalItems={historyPagination.totalItems}
                      startIndex={historyPagination.startIndex}
                      endIndex={historyPagination.endIndex}
                      accentColor={Colors.aslabAccent}
                      itemLabel="riwayat"
                      onPageChange={historyPagination.setPage}
                    />
                  </View>
                )}
              </View>
            ) : null}

            {/* Bagian 4: Riwayat Keuangan Hasil Denda Praktikum (Read-Only) */}
            {sectionFilter === 'semua' || sectionFilter === 'keuangan' ? (
              <View style={styles.sectionBlock}>
                <View style={styles.sectionHeader}>
                  <Text style={styles.sectionTitle}>Riwayat Keuangan Denda Praktikum</Text>
                  <Text style={styles.sectionCount}>
                    {snapshot.financeSummary.issuedCount} Tagihan
                  </Text>
                </View>

                <View style={styles.financeGrid}>
                  <View style={styles.financeCard}>
                    <Text style={styles.financeLabel}>Tagihan Diterbitkan</Text>
                    <Text style={styles.financeValue}>
                      {formatRupiah(snapshot.financeSummary.issuedAmount)}
                    </Text>
                  </View>
                  <View style={styles.financeCard}>
                    <Text style={styles.financeLabel}>Terbayar</Text>
                    <Text style={[styles.financeValue, { color: '#1E6B47' }]}>
                      {formatRupiah(snapshot.financeSummary.paidAmount)}
                    </Text>
                  </View>
                  <View style={styles.financeCard}>
                    <Text style={styles.financeLabel}>Menunggu / Belum Bayar</Text>
                    <Text style={[styles.financeValue, { color: '#8F6014' }]}>
                      {formatRupiah(snapshot.financeSummary.pendingAmount)}
                    </Text>
                  </View>
                </View>

                {snapshot.financeSummary.transactions.length === 0 ? (
                  <EmptyState
                    title="Belum Ada Transaksi Lunas"
                    message={`Belum ada pembayaran denda berstatus berhasil pada ${snapshot.range.label}.`}
                  />
                ) : (
                  <View style={styles.cardList}>
                    <Animated.View style={[styles.cardList, transactionsPagination.transitionStyle]}>
                      {transactionsPagination.paginatedItems.map((tx) => (
                        <View key={tx.paymentId} style={styles.txCard}>
                          <View style={styles.txLeft}>
                            <Text style={styles.txStudent}>{tx.studentName}</Text>
                            <Text style={styles.txMeta}>
                              {tx.praktikum} • {tx.invoiceNumber}
                            </Text>
                            <Text style={styles.txTime}>
                              {formatWib(tx.settledAt)}
                              {tx.paymentType ? ` • ${tx.paymentType.toUpperCase()}` : ''}
                            </Text>
                          </View>
                          <View style={styles.txRight}>
                            <Text style={styles.txAmount}>{formatRupiah(tx.amount)}</Text>
                            <StatusBadge status="paid" size="small" />
                          </View>
                        </View>
                      ))}
                    </Animated.View>
                    <PaginationControls
                      page={transactionsPagination.page}
                      totalPages={transactionsPagination.totalPages}
                      totalItems={transactionsPagination.totalItems}
                      startIndex={transactionsPagination.startIndex}
                      endIndex={transactionsPagination.endIndex}
                      accentColor={Colors.aslabAccent}
                      itemLabel="transaksi"
                      onPageChange={transactionsPagination.setPage}
                    />
                  </View>
                )}
              </View>
            ) : null}
          </>
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  scrollContent: {
    paddingHorizontal: Platform.OS === 'web' ? 20 : 14,
    paddingTop: 20,
    paddingBottom: 90,
  },
  centerContainer: {
    maxWidth: 960,
    width: '100%',
    alignSelf: 'center',
    gap: 14,
  },
  screenTitle: {
    fontSize: 22,
    fontWeight: '700',
    color: '#0F172A',
    letterSpacing: -0.3,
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
  filterSection: {
    gap: 8,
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
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 34,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    borderWidth: 1,
  },
  filterChipInactive: {
    backgroundColor: '#FFFFFF',
    borderColor: '#CBD5E1',
  },
  filterChipActive: {
    backgroundColor: Colors.aslabPrimary,
    borderColor: Colors.aslabPrimary,
  },
  filterChipText: {
    fontSize: 12,
    fontWeight: '700',
  },
  filterChipTextInactive: {
    color: '#475569',
  },
  filterChipTextActive: {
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
  metricsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginTop: 4,
  },
  metricCard: {
    flex: 1,
    minWidth: 140,
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
    gap: 3,
  },
  metricCardActive: {
    backgroundColor: '#FFFFFF',
    borderColor: '#E2E8F0',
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
  skeletonGroup: {
    gap: 12,
  },
  periodSummaryCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
    gap: 10,
  },
  periodSummaryHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  periodSummaryTitle: {
    fontSize: 14.5,
    fontWeight: '800',
    color: '#0F172A',
  },
  periodSummaryPill: {
    backgroundColor: Colors.aslabTint,
    borderColor: Colors.aslabBorder,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 20,
  },
  periodSummaryPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.aslabPrimary,
  },
  periodSummaryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  periodStatItem: {
    flexGrow: 1,
    flexBasis: '47%',
    minWidth: 130,
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingVertical: 10,
    paddingHorizontal: 12,
    gap: 3,
  },
  periodStatVal: {
    fontSize: 18,
    fontWeight: '900',
    color: '#0F172A',
  },
  periodStatLbl: {
    fontSize: 12,
    fontWeight: '600',
    color: '#64748B',
  },
  skeletonCard: {
    height: 120,
    backgroundColor: '#E2E8F0',
    borderRadius: 14,
    opacity: 0.65,
  },
  sectionBlock: {
    gap: 10,
  },
  sectionHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  sectionTitle: {
    flex: 1,
    flexShrink: 1,
    fontSize: 15,
    fontWeight: '700',
    color: '#0F172A',
  },
  sectionCount: {
    flexShrink: 0,
    fontSize: 12,
    fontWeight: '700',
    color: '#64748B',
  },
  inlineLinkBtn: {
    flexShrink: 0,
    minHeight: 34,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    justifyContent: 'center',
  },
  inlineLinkText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
  },
  subSectionLabel: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#475569',
  },
  cardList: {
    gap: 10,
  },
  compactCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
    gap: 5,
  },
  compactTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  compactBadges: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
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
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
  },
  compactTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#0F172A',
    flex: 1,
    flexShrink: 1,
    lineHeight: 20,
  },
  compactMeta: {
    fontSize: 12,
    color: '#475569',
    fontWeight: '500',
  },
  compactSub: {
    fontSize: 12,
    color: '#64748B',
  },
  historyStatsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 4,
  },
  pillCount: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 20,
    borderWidth: 1,
  },
  pillCountText: {
    fontSize: 11,
    fontWeight: '700',
  },
  financeGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  financeCard: {
    flexBasis: '47%',
    flexGrow: 1,
    flexShrink: 0,
    minWidth: 150,
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
    gap: 4,
  },
  financeLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#64748B',
  },
  financeValue: {
    fontSize: 18,
    fontWeight: '900',
    color: '#0F172A',
  },
  txCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
  },
  txLeft: {
    flex: 1,
    gap: 2,
  },
  txStudent: {
    fontSize: 14,
    fontWeight: '800',
    color: '#0F172A',
  },
  txMeta: {
    fontSize: 12,
    color: '#475569',
    fontWeight: '600',
  },
  txTime: {
    fontSize: 11,
    color: '#64748B',
  },
  txRight: {
    alignItems: 'flex-end',
    gap: 4,
  },
  txAmount: {
    fontSize: 14,
    fontWeight: '900',
    color: '#15803D',
  },
  pressed: {
    opacity: 0.82,
    transform: [{ scale: 0.98 }],
  },
});
