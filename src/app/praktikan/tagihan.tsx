import { router, type Href } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { EmptyState } from '@/components/empty-state';
import { MetricGridItem, MetricsGrid } from '@/components/metrics-grid';
import { StatusBadge } from '@/components/status-badge';
import { useAuth } from '@/context/auth-context';
import {
  subscribeStudentFines,
  subscribeStudentPayments,
  syncPendingStudentLateness,
} from '@/services/payment-service';
import {
  FineDocument,
  FineStatus,
  PaymentDocument,
  PaymentStatus,
} from '@/types/praktikum';
import { formatRupiah } from '@/utils/format';
import { notifyHeaderScroll } from '@/utils/header-scroll';
import { formatWib } from '@/utils/wib';

type ActiveSubTab = 'tagihan' | 'riwayat';
type FineFilter = 'semua' | FineStatus;
type PaymentFilter = 'semua' | PaymentStatus;

export default function PraktikanTagihanScreen() {
  const { user, userDoc } = useAuth();
  const studentUid = userDoc?.uid || user?.uid || '';

  const [activeTab, setActiveTab] = useState<ActiveSubTab>('tagihan');
  const [fines, setFines] = useState<FineDocument[]>([]);
  const [payments, setPayments] = useState<PaymentDocument[]>([]);
  const [loadingFines, setLoadingFines] = useState(Boolean(studentUid));
  const [loadingPayments, setLoadingPayments] = useState(Boolean(studentUid));
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [fineFilter, setFineFilter] = useState<FineFilter>('semua');
  const [paymentFilter, setPaymentFilter] = useState<PaymentFilter>('semua');

  useEffect(() => {
    if (!studentUid) return;

    void syncPendingStudentLateness();

    const unsubFines = subscribeStudentFines(
      studentUid,
      (items) => {
        setFines(items);
        setLoadingFines(false);
        setErrorMessage(null);
      },
      (err) => {
        setLoadingFines(false);
        setErrorMessage(err.message || 'Gagal memuat daftar tagihan denda.');
      }
    );

    const unsubPayments = subscribeStudentPayments(
      studentUid,
      (items) => {
        setPayments(items);
        setLoadingPayments(false);
      },
      (err) => {
        setLoadingPayments(false);
        setErrorMessage((prev) => prev || err.message || 'Gagal memuat riwayat pembayaran.');
      }
    );

    return () => {
      unsubFines();
      unsubPayments();
    };
  }, [studentUid]);

  const fineMetrics = useMemo(() => {
    const unpaid = fines.filter((f) => f.status === 'unpaid');
    const pending = fines.filter((f) => f.status === 'pending');
    const paid = fines.filter((f) => f.status === 'paid');
    const unpaidAmount = unpaid.reduce(
      (acc, item) => acc + (Number(item.amount) || 0),
      0
    );
    const paidAmount = paid.reduce((acc, item) => acc + (Number(item.amount) || 0), 0);
    const outstandingAmount = fines
      .filter((f) => f.status !== 'paid')
      .reduce((acc, item) => acc + (Number(item.amount) || 0), 0);

    return {
      total: fines.length,
      unpaid: unpaid.length,
      pending: pending.length,
      paid: paid.length,
      unpaidAmount,
      paidAmount,
      outstandingAmount,
    };
  }, [fines]);

  const fineMetricItems = useMemo<MetricGridItem[]>(
    () => [
      {
        key: 'total',
        label: 'Total Tagihan',
        value: fineMetrics.total,
        hint: `${fineMetrics.paid} lunas • ${formatRupiah(fineMetrics.outstandingAmount)} tunggakan`,
      },
      {
        key: 'unpaid',
        label: 'Belum Dibayar',
        value: fineMetrics.unpaid,
        tone: 'danger',
        hint: formatRupiah(fineMetrics.unpaidAmount),
      },
      {
        key: 'pending',
        label: 'Menunggu',
        value: fineMetrics.pending,
        tone: 'warning',
        hint: 'Proses pembayaran',
      },
      {
        key: 'paidAmount',
        label: 'Lunas',
        value: formatRupiah(fineMetrics.paidAmount),
        tone: 'success',
        hint: `${fineMetrics.paid} tagihan selesai`,
      },
    ],
    [fineMetrics]
  );

  const paymentMetrics = useMemo(() => {
    const successItems = payments.filter((p) => p.status === 'success');
    const pendingItems = payments.filter((p) => p.status === 'pending');
    const failedItems = payments.filter((p) => p.status === 'failed');
    const totalPaid = successItems.reduce(
      (sum, item) => sum + (Number(item.amount) || 0),
      0
    );

    return {
      total: payments.length,
      success: successItems.length,
      pending: pendingItems.length,
      failed: failedItems.length,
      totalPaid,
    };
  }, [payments]);

  const paymentMetricItems = useMemo<MetricGridItem[]>(
    () => [
      {
        key: 'total',
        label: 'Total Transaksi',
        value: paymentMetrics.total,
        hint: `${paymentMetrics.failed} gagal / kedaluwarsa`,
      },
      {
        key: 'success',
        label: 'Berhasil',
        value: paymentMetrics.success,
        tone: 'success',
        hint: 'Settlement terverifikasi',
      },
      {
        key: 'pending',
        label: 'Menunggu',
        value: paymentMetrics.pending,
        tone: 'warning',
        hint: 'Belum final',
      },
      {
        key: 'paidTotal',
        label: 'Total Dibayarkan',
        value: formatRupiah(paymentMetrics.totalPaid),
        tone: 'primary',
        hint: 'Akumulasi lunas',
      },
    ],
    [paymentMetrics]
  );

  const filteredFines = useMemo(() => {
    if (fineFilter === 'semua') return fines;
    return fines.filter((item) => item.status === fineFilter);
  }, [fines, fineFilter]);

  const filteredPayments = useMemo(() => {
    if (paymentFilter === 'semua') return payments;
    return payments.filter((item) => item.status === paymentFilter);
  }, [payments, paymentFilter]);

  const renderHeader = () => (
    <View style={styles.headerBlock}>
      <View style={styles.headerTopRow}>
        <Text style={styles.headerTitle}>Tagihan & Pembayaran</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Buka halaman riwayat pembayaran lengkap"
          onPress={() => router.push('/praktikan/riwayat-pembayaran' as Href)}
          style={({ pressed }) => [styles.historyLinkBtn, pressed && styles.pressed]}>
          <Text style={styles.historyLinkText}>Riwayat Lengkap</Text>
        </Pressable>
      </View>

      <View style={styles.segmentedContainer}>
        <Pressable
          accessibilityRole="tab"
          accessibilityState={{ selected: activeTab === 'tagihan' }}
          onPress={() => setActiveTab('tagihan')}
          style={[
            styles.segmentButton,
            activeTab === 'tagihan' && styles.segmentButtonActive,
          ]}>
          <Text
            style={[
              styles.segmentText,
              activeTab === 'tagihan' && styles.segmentTextActive,
            ]}>
            Tagihan Denda ({fines.length})
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="tab"
          accessibilityState={{ selected: activeTab === 'riwayat' }}
          onPress={() => setActiveTab('riwayat')}
          style={[
            styles.segmentButton,
            activeTab === 'riwayat' && styles.segmentButtonActive,
          ]}>
          <Text
            style={[
              styles.segmentText,
              activeTab === 'riwayat' && styles.segmentTextActive,
            ]}>
            Riwayat Pembayaran ({payments.length})
          </Text>
        </Pressable>
      </View>

      {errorMessage ? (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{errorMessage}</Text>
        </View>
      ) : null}

      {activeTab === 'tagihan' ? (
        <>
          <MetricsGrid items={fineMetricItems} accentColor="#EA580C" />

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filterRow}>
            <FilterChip
              label="Semua"
              count={fineMetrics.total}
              active={fineFilter === 'semua'}
              onPress={() => setFineFilter('semua')}
            />
            <FilterChip
              label="Belum Dibayar"
              count={fineMetrics.unpaid}
              active={fineFilter === 'unpaid'}
              onPress={() => setFineFilter('unpaid')}
            />
            <FilterChip
              label="Menunggu"
              count={fineMetrics.pending}
              active={fineFilter === 'pending'}
              onPress={() => setFineFilter('pending')}
            />
            <FilterChip
              label="Lunas"
              count={fineMetrics.paid}
              active={fineFilter === 'paid'}
              onPress={() => setFineFilter('paid')}
            />
          </ScrollView>
        </>
      ) : (
        <>
          <MetricsGrid items={paymentMetricItems} accentColor="#EA580C" />

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filterRow}>
            <FilterChip
              label="Semua"
              count={paymentMetrics.total}
              active={paymentFilter === 'semua'}
              onPress={() => setPaymentFilter('semua')}
            />
            <FilterChip
              label="Berhasil"
              count={paymentMetrics.success}
              active={paymentFilter === 'success'}
              onPress={() => setPaymentFilter('success')}
            />
            <FilterChip
              label="Menunggu"
              count={paymentMetrics.pending}
              active={paymentFilter === 'pending'}
              onPress={() => setPaymentFilter('pending')}
            />
            <FilterChip
              label="Gagal"
              count={paymentMetrics.failed}
              active={paymentFilter === 'failed'}
              onPress={() => setPaymentFilter('failed')}
            />
          </ScrollView>
        </>
      )}
    </View>
  );

  const renderFineCard = ({ item }: { item: FineDocument }) => {
    const canPay = item.status !== 'paid';

    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Lihat detail tagihan ${item.invoiceNumber}`}
        onPress={() => router.push(`/praktikan/tagihan/${item.id}` as Href)}
        style={({ pressed }) => [styles.fineCard, pressed && styles.pressed]}>
        <View style={styles.cardTopRow}>
          <View style={styles.invoiceWrap}>
            <Text style={styles.invoiceLabel}>{item.invoiceNumber}</Text>
            <Text style={styles.praktikumTitle} numberOfLines={2}>
              {item.praktikum}
            </Text>
          </View>
          <StatusBadge status={item.status} />
        </View>

        <View style={styles.metaGrid}>
          <View style={styles.metaItem}>
            <Text style={styles.metaLabel}>Tanggal Sesi</Text>
            <Text style={styles.metaValue}>{item.sessionDate || '-'}</Text>
          </View>
          <View style={styles.metaItem}>
            <Text style={styles.metaLabel}>Keterlambatan</Text>
            <Text style={styles.metaValue}>
              {item.lateMinutes} menit (toleransi {item.graceMinutes} menit)
            </Text>
          </View>
          <View style={styles.metaItem}>
            <Text style={styles.metaLabel}>Nominal Denda</Text>
            <Text style={styles.amountText}>{formatRupiah(item.amount)}</Text>
          </View>
        </View>

        <View style={styles.cardFooter}>
          <Text style={styles.timestampText}>
            {item.paidAt
              ? `Lunas pada ${formatWib(item.paidAt)}`
              : `Diterbitkan ${formatWib(item.createdAt)}`}
          </Text>
          <View
            style={[
              styles.detailCta,
              canPay ? styles.detailCtaPrimary : styles.detailCtaSecondary,
            ]}>
            <Text
              style={[
                styles.detailCtaText,
                canPay ? styles.detailCtaTextPrimary : styles.detailCtaTextSecondary,
              ]}>
              {item.status === 'pending'
                ? 'Lanjutkan Bayar'
                : canPay
                ? 'Bayar Sekarang'
                : 'Lihat Rincian'}
            </Text>
          </View>
        </View>
      </Pressable>
    );
  };

  const renderPaymentCard = ({ item }: { item: PaymentDocument }) => (
    <Pressable
      accessibilityRole="button"
      onPress={() =>
        router.push(
          `/praktikan/pembayaran-hasil?fineId=${encodeURIComponent(
            item.fineId
          )}&paymentId=${encodeURIComponent(item.id)}` as Href
        )
      }
      style={({ pressed }) => [styles.fineCard, pressed && styles.pressed]}>
      <View style={styles.cardTopRow}>
        <View style={styles.invoiceWrap}>
          <Text style={styles.invoiceLabel}>
            {item.invoiceNumber} • Percobaan #{item.attempt}
          </Text>
          <Text style={styles.praktikumTitle} numberOfLines={2}>
            {item.praktikum}
          </Text>
        </View>
        <StatusBadge status={item.status} />
      </View>

      <View style={styles.metaGrid}>
        <View style={styles.metaItem}>
          <Text style={styles.metaLabel}>Nominal</Text>
          <Text style={styles.amountText}>{formatRupiah(item.amount)}</Text>
        </View>
        <View style={styles.metaItem}>
          <Text style={styles.metaLabel}>Metode Pembayaran</Text>
          <Text style={styles.metaValue}>
            {item.paymentType ? item.paymentType.toUpperCase() : 'Menunggu pilihan'}
          </Text>
        </View>
        <View style={styles.metaItem}>
          <Text style={styles.metaLabel}>Waktu Dibuat</Text>
          <Text style={styles.metaValue}>{formatWib(item.createdAt)}</Text>
        </View>
      </View>

      <View style={styles.cardFooter}>
        <Text style={styles.timestampText}>
          {item.settledAt
            ? `Selesai pada ${formatWib(item.settledAt)}`
            : item.failureReason
            ? item.failureReason
            : `Order ID: ${item.id}`}
        </Text>
        <Text style={styles.footerAction}>Cek Status</Text>
      </View>
    </Pressable>
  );

  const isLoading = activeTab === 'tagihan' ? loadingFines : loadingPayments;

  return (
    <View style={styles.page}>
      {isLoading ? (
        <View style={styles.loadingWrap}>
          <ActivityIndicator size="large" color="#EA580C" />
          <Text style={styles.loadingText}>
            {activeTab === 'tagihan'
              ? 'Memuat tagihan denda...'
              : 'Memuat riwayat pembayaran...'}
          </Text>
        </View>
      ) : activeTab === 'tagihan' ? (
        <FlatList
          data={filteredFines}
          extraData={`${activeTab}:${fineFilter}`}
          keyExtractor={(item) => item.id}
          ListHeaderComponent={renderHeader()}
          renderItem={renderFineCard}
          contentContainerStyle={styles.listContent}
          onScroll={(e) => notifyHeaderScroll(e.nativeEvent.contentOffset.y)}
          scrollEventThrottle={16}
          showsVerticalScrollIndicator={false}
          ListEmptyComponent={
            <EmptyState
              title={
                fines.length === 0
                  ? 'Tidak Ada Tagihan Denda'
                  : 'Tidak Ada Tagihan pada Filter Ini'
              }
              message={
                fines.length === 0
                  ? 'Anda belum memiliki tagihan denda keterlambatan. Seluruh presensi tercatat tepat waktu.'
                  : 'Ubah pilihan filter di atas untuk melihat tagihan dengan status lainnya.'
              }
              actionText={fineFilter !== 'semua' ? 'Tampilkan Semua' : undefined}
              onAction={fineFilter !== 'semua' ? () => setFineFilter('semua') : undefined}
            />
          }
        />
      ) : (
        <FlatList
          data={filteredPayments}
          extraData={`${activeTab}:${paymentFilter}`}
          keyExtractor={(item) => item.id}
          ListHeaderComponent={renderHeader()}
          renderItem={renderPaymentCard}
          contentContainerStyle={styles.listContent}
          onScroll={(e) => notifyHeaderScroll(e.nativeEvent.contentOffset.y)}
          scrollEventThrottle={16}
          showsVerticalScrollIndicator={false}
          ListEmptyComponent={
            <EmptyState
              title="Belum Ada Riwayat Pembayaran"
              message="Transaksi pembayaran Midtrans Anda akan tampil di sini."
              actionText={paymentFilter !== 'semua' ? 'Tampilkan Semua' : 'Lihat Tagihan'}
              onAction={() =>
                paymentFilter !== 'semua'
                  ? setPaymentFilter('semua')
                  : setActiveTab('tagihan')
              }
            />
          }
        />
      )}
    </View>
  );
}

function FilterChip({
  label,
  count,
  active,
  onPress,
}: {
  label: string;
  count: number;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        active && styles.chipActive,
        pressed && styles.pressed,
      ]}>
      <Text style={[styles.chipText, active && styles.chipTextActive]}>
        {label} ({count})
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  page: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  listContent: {
    width: '100%',
    maxWidth: 960,
    alignSelf: 'center',
    paddingHorizontal: Platform.OS === 'web' ? 20 : 14,
    paddingTop: 16,
    paddingBottom: 90,
    gap: 12,
  },
  loadingWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  loadingText: {
    fontSize: 13,
    color: '#64748B',
    fontWeight: '600',
  },
  headerBlock: {
    gap: 14,
    marginBottom: 4,
  },
  headerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  headerTitle: {
    flex: 1,
    fontSize: 22,
    fontWeight: '700',
    color: '#0F172A',
    letterSpacing: -0.3,
  },
  historyLinkBtn: {
    backgroundColor: '#FFF7ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    minHeight: 38,
    justifyContent: 'center',
  },
  historyLinkText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#EA580C',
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
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  segmentText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#64748B',
  },
  segmentTextActive: {
    color: '#EA580C',
    fontWeight: '700',
  },
  errorBox: {
    backgroundColor: '#FEE2E2',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#FCA5A5',
    padding: 12,
  },
  errorText: {
    color: '#B91C1C',
    fontSize: 13,
    fontWeight: '600',
  },
  filterRow: {
    gap: 8,
    paddingRight: 16,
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
    backgroundColor: '#EA580C',
    borderColor: '#EA580C',
  },
  chipText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#475569',
  },
  chipTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  fineCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 16,
    gap: 14,
  },
  cardTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 12,
  },
  invoiceWrap: {
    flex: 1,
    gap: 4,
  },
  invoiceLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#EA580C',
    letterSpacing: 0.2,
  },
  praktikumTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0F172A',
  },
  metaGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  metaItem: {
    flexGrow: 1,
    flexBasis: 140,
    gap: 2,
  },
  metaLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748B',
  },
  metaValue: {
    fontSize: 13,
    fontWeight: '600',
    color: '#1E293B',
  },
  amountText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#EA580C',
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  timestampText: {
    flex: 1,
    fontSize: 12,
    color: '#64748B',
  },
  footerAction: {
    fontSize: 12,
    fontWeight: '700',
    color: '#EA580C',
  },
  detailCta: {
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailCtaPrimary: {
    backgroundColor: '#EA580C',
  },
  detailCtaSecondary: {
    backgroundColor: '#F1F5F9',
  },
  detailCtaText: {
    fontSize: 13,
    fontWeight: '700',
  },
  detailCtaTextPrimary: {
    color: '#FFFFFF',
  },
  detailCtaTextSecondary: {
    color: '#334155',
  },
  pressed: {
    opacity: 0.85,
  },
});
