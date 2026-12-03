import { router, type Href } from 'expo-router';
import React, { useEffect, useMemo, useRef, useState } from 'react';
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
// Mengimpor router Expo, hook React, dan komponen daftar serta indikator React Native.

import { EmptyState } from '@/components/empty-state';
import { MetricGridItem, MetricsGrid } from '@/components/metrics-grid';
import { PaginationControls } from '@/components/pagination-controls';
import { StatusBadge } from '@/components/status-badge';
import { useAuth } from '@/context/auth-context';
import { DEFAULT_PAGE_SIZE, usePagination } from '@/hooks/use-pagination';
import { subscribeStudentFines, subscribeStudentPayments } from '@/services/payment-service';
import { FineDocument, PaymentDocument, PaymentStatus } from '@/types/praktikum';
import { formatRupiah } from '@/utils/format';
import { formatWib } from '@/utils/wib';
// Mengimpor komponen UI, context auth, listener pembayaran praktikan, tipe dokumen, serta utilitas format rupiah dan WIB.

type PaymentFilter = 'semua' | PaymentStatus;
// Tipe filter status untuk menyaring daftar riwayat transaksi pembayaran.

export default function PraktikanRiwayatPembayaranScreen() {
  // Komponen layar riwayat pembayaran denda lengkap milik praktikan.
  const { user, userDoc } = useAuth();
  // Mengambil data akun autentikasi dan profil praktikan dari context auth.
  const studentUid = userDoc?.uid || user?.uid || '';
  // Menentukan UID praktikan aktif untuk kueri riwayat transaksi.

  const [payments, setPayments] = useState<PaymentDocument[]>([]);
  // State daftar seluruh transaksi pembayaran milik praktikan secara real-time.
  const [fines, setFines] = useState<FineDocument[]>([]);
  // State daftar tagihan denda milik praktikan untuk melengkapi tanggal tagihan pada tiap pembayaran.
  const [loading, setLoading] = useState(Boolean(studentUid));
  // State penanda proses pemuatan awal daftar transaksi pembayaran.
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  // State untuk menyimpan pesan galat jika listener Firestore gagal.
  const [filter, setFilter] = useState<PaymentFilter>('semua');
  // State filter status transaksi yang sedang aktif.

  useEffect(() => {
    // Efek untuk berlangganan koleksi riwayat pembayaran praktikan di Firestore secara real-time.
    if (!studentUid) return;
    // Menghentikan efek jika UID praktikan belum tersedia.

    const unsubPayments = subscribeStudentPayments(
      studentUid,
      (items) => {
        setPayments(items);
        // Menyimpan daftar transaksi pembayaran terbaru dari Firestore.
        setLoading(false);
        // Mematikan indikator pemuatan awal.
        setErrorMessage(null);
        // Menghapus pesan galat sebelumnya saat data berhasil dimuat.
      },
      (err) => {
        setLoading(false);
        // Mematikan indikator pemuatan saat terjadi kesalahan.
        setErrorMessage(err.message || 'Gagal memuat riwayat pembayaran.');
        // Menampilkan pesan galat pemuatan riwayat pembayaran.
      }
    );

    const unsubFines = subscribeStudentFines(studentUid, (items) => {
      setFines(items);
    });

    return () => {
      unsubPayments();
      unsubFines();
    };
    // Menghentikan listener Firestore saat komponen unmount atau studentUid berubah.
  }, [studentUid]);

  const fineById = useMemo(
    () => new Map(fines.map((fine) => [fine.id, fine])),
    [fines]
  );

  const metrics = useMemo(() => {
    // Menghitung ringkasan jumlah transaksi berhasil, menunggu, gagal, dan total nominal yang dibayarkan.
    const successItems = payments.filter((p) => p.status === 'success');
    const pendingItems = payments.filter((p) => p.status === 'pending');
    const failedItems = payments.filter((p) => p.status === 'failed');
    const totalPaid = successItems.reduce(
      (sum, item) => sum + (Number(item.amount) || 0),
      0
    );
    // Menjumlahkan total nominal dari seluruh transaksi yang berstatus berhasil.

    return {
      total: payments.length,
      success: successItems.length,
      pending: pendingItems.length,
      failed: failedItems.length,
      totalPaid,
    };
  }, [payments]);

  const metricItems = useMemo<MetricGridItem[]>(
    () => [
      {
        key: 'total',
        label: 'Total Transaksi',
        value: metrics.total,
        hint: `${metrics.failed} gagal / kedaluwarsa`,
      },
      {
        key: 'success',
        label: 'Success',
        value: metrics.success,
        tone: 'success',
        hint: 'Settlement terverifikasi',
      },
      {
        key: 'pending',
        label: 'Pending',
        value: metrics.pending,
        tone: 'warning',
        hint: 'Menunggu pembayaran',
      },
      {
        key: 'paidTotal',
        label: 'Total Dibayarkan',
        value: formatRupiah(metrics.totalPaid),
        tone: 'primary',
        hint: 'Akumulasi lunas',
      },
    ],
    [metrics]
  );
  // Menyusun konfigurasi kartu metrik untuk komponen MetricsGrid.

  const filteredPayments = useMemo(() => {
    // Menyaring daftar transaksi pembayaran berdasarkan chip filter status yang dipilih.
    if (filter === 'semua') return payments;
    return payments.filter((item) => item.status === filter);
  }, [payments, filter]);

  const listRef = useRef<FlatList<PaymentDocument>>(null);
  const pagination = usePagination(filteredPayments, DEFAULT_PAGE_SIZE, filter);

  const renderHeader = () => (
    // Fungsi render bagian header FlatList berisi banner judul, pesan galat, grid metrik, dan chip filter.
    <View style={styles.headerBlock}>
      {/* Kontainer header layar riwayat pembayaran denda. */}
      <View style={styles.bannerCard}>
        {/* Kartu banner judul halaman beserta tombol kembali ke daftar tagihan. */}
        <View style={styles.bannerLeft}>
          <Text style={styles.bannerEyebrow}>RIWAYAT TRANSAKSI</Text>
          <Text style={styles.bannerTitle}>Riwayat Pembayaran Denda</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          onPress={() => router.replace('/praktikan/tagihan' as Href)}
          style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}>
          <Text style={styles.backBtnText}>Daftar Tagihan</Text>
        </Pressable>
      </View>

      {errorMessage ? (
        <View style={styles.errorBox}>
          {/* Kotak pesan galat saat data riwayat pembayaran gagal dimuat. */}
          <Text style={styles.errorText}>{errorMessage}</Text>
        </View>
      ) : null}

      <MetricsGrid items={metricItems} accentColor="#EA580C" />

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.filterRow}>
        {/* Deretan chip filter status pembayaran yang dapat digulir secara horizontal. */}
        <FilterChip
          label="Semua"
          count={metrics.total}
          active={filter === 'semua'}
          onPress={() => setFilter('semua')}
        />
        <FilterChip
          label="Success"
          count={metrics.success}
          active={filter === 'success'}
          onPress={() => setFilter('success')}
        />
        <FilterChip
          label="Pending"
          count={metrics.pending}
          active={filter === 'pending'}
          onPress={() => setFilter('pending')}
        />
        <FilterChip
          label="Failed"
          count={metrics.failed}
          active={filter === 'failed'}
          onPress={() => setFilter('failed')}
        />
      </ScrollView>
    </View>
  );

  const renderPaymentItem = ({ item }: { item: PaymentDocument }) => {
    const relatedFine = fineById.get(item.fineId);
    const fineDateRaw = relatedFine?.createdAt || item.fineCreatedAt;
    const fineDateLabel = fineDateRaw
      ? formatWib(fineDateRaw)
      : relatedFine?.sessionDate || item.sessionDate || '-';

    return (
      // Fungsi render kartu untuk setiap item transaksi pembayaran pada FlatList.
      <Pressable
        accessibilityRole="button"
        onPress={() =>
          router.push(
            `/praktikan/pembayaran-hasil?fineId=${encodeURIComponent(
              item.fineId
            )}&paymentId=${encodeURIComponent(item.id)}` as Href
          )
        }
        style={({ pressed }) => [styles.itemCard, pressed && styles.pressed]}>
        {/* Kartu transaksi interaktif yang membuka layar hasil & verifikasi pembayaran saat ditekan. */}
        <View style={styles.itemHeader}>
          {/* Baris nomor invoice, percobaan bayar, nama praktikum, dan badge status transaksi. */}
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={styles.invoiceText}>
              {item.invoiceNumber} • Percobaan #{item.attempt}
            </Text>
            <Text style={styles.praktikumText}>{item.praktikum}</Text>
          </View>
          <StatusBadge status={item.status} />
        </View>

        <View style={styles.metaGrid}>
          {/* Grid informasi tanggal tagihan, nominal, metode pembayaran, dan waktu transaksi. */}
          <View style={styles.metaCell}>
            <Text style={styles.metaLabel}>Tanggal Tagihan</Text>
            <Text style={styles.metaValue}>{fineDateLabel}</Text>
          </View>
          <View style={styles.metaCell}>
            <Text style={styles.metaLabel}>Nominal</Text>
            <Text style={styles.amountText}>{formatRupiah(item.amount)}</Text>
          </View>
          <View style={styles.metaCell}>
            <Text style={styles.metaLabel}>Waktu Transaksi</Text>
            <Text style={styles.metaValue}>{formatWib(item.settledAt || item.createdAt)}</Text>
          </View>
          <View style={styles.metaCell}>
            <Text style={styles.metaLabel}>Metode Pembayaran</Text>
            <Text style={styles.metaValue}>
              {item.paymentType ? item.paymentType.toUpperCase() : 'Menunggu pilihan'}
            </Text>
          </View>
        </View>

        <View style={styles.itemFooter}>
          {/* Bagian bawah kartu menampilkan waktu pelunasan, alasan gagal, atau Order ID serta tautan cek status. */}
          <Text style={styles.footerInfo}>
            {item.settledAt
              ? `Lunas pada ${formatWib(item.settledAt)}`
              : item.failureReason
              ? item.failureReason
              : `Order ID: ${item.id}`}
          </Text>
          <Text style={styles.footerAction}>Cek Status</Text>
        </View>
      </Pressable>
    );
  };

  return (
    <View style={styles.page}>
      {/* Kontainer utama layar riwayat pembayaran denda. */}
      {loading ? (
        <View style={styles.loadingWrap}>
          {/* Tampilan indikator pemuatan saat daftar transaksi sedang diambil. */}
          <ActivityIndicator size="large" color="#EA580C" />
          <Text style={styles.loadingText}>Memuat riwayat pembayaran...</Text>
        </View>
      ) : (
        <Animated.View style={[{ flex: 1 }, pagination.transitionStyle]}>
          <FlatList
            ref={listRef}
            data={pagination.paginatedItems}
            extraData={`${filter}:${pagination.page}`}
            initialNumToRender={DEFAULT_PAGE_SIZE}
            maxToRenderPerBatch={DEFAULT_PAGE_SIZE}
            windowSize={5}
            keyExtractor={(item) => item.id}
            ListHeaderComponent={renderHeader()}
            ListFooterComponent={
              <PaginationControls
                page={pagination.page}
                totalPages={pagination.totalPages}
                totalItems={pagination.totalItems}
                startIndex={pagination.startIndex}
                endIndex={pagination.endIndex}
                accentColor="#EA580C"
                itemLabel="transaksi"
                onPageChange={(next) => pagination.setPageAndScrollTop(next, listRef)}
              />
            }
            renderItem={renderPaymentItem}
            contentContainerStyle={styles.listContent}
            ListEmptyComponent={
              <EmptyState
                title="Belum Ada Riwayat Pembayaran"
                message="Transaksi pembayaran Midtrans Anda akan tampil di sini secara permanen."
                actionText={filter !== 'semua' ? 'Tampilkan Semua' : 'Lihat Tagihan'}
                onAction={() =>
                  filter !== 'semua'
                    ? setFilter('semua')
                    : router.replace('/praktikan/tagihan' as Href)
                }
              />
            }
          />
        </Animated.View>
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
  // Komponen chip filter status pembayaran dengan jumlah transaksi.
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
  // Kumpulan gaya tata letak banner riwayat pembayaran, chip filter, dan kartu transaksi.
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
    gap: 10,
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
  bannerCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 18,
    gap: 12,
    flexDirection: Platform.OS === 'web' ? 'row' : 'column',
    alignItems: Platform.OS === 'web' ? 'center' : 'flex-start',
    justifyContent: 'space-between',
  },
  bannerLeft: {
    flex: 1,
    gap: 4,
  },
  bannerEyebrow: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.8,
    color: '#EA580C',
  },
  bannerTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: '#0F172A',
  },
  bannerSubtitle: {
    fontSize: 13,
    color: '#475569',
    lineHeight: 19,
  },
  backBtn: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  backBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#334155',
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
    fontWeight: '700',
    color: '#475569',
  },
  chipTextActive: {
    color: '#FFFFFF',
  },
  itemCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 16,
    gap: 12,
  },
  itemHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 12,
  },
  invoiceText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#EA580C',
  },
  praktikumText: {
    fontSize: 16,
    fontWeight: '800',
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
  metaCell: {
    flexGrow: 1,
    flexBasis: 140,
    gap: 2,
  },
  metaLabel: {
    fontSize: 11,
    color: '#64748B',
    fontWeight: '600',
  },
  metaValue: {
    fontSize: 13,
    color: '#1E293B',
    fontWeight: '700',
  },
  amountText: {
    fontSize: 15,
    fontWeight: '800',
    color: '#EA580C',
  },
  itemFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  footerInfo: {
    flex: 1,
    fontSize: 12,
    color: '#64748B',
  },
  footerAction: {
    fontSize: 13,
    fontWeight: '700',
    color: '#EA580C',
  },
  pressed: {
    opacity: 0.85,
  },
});
