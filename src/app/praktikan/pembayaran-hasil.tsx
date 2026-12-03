import * as WebBrowser from 'expo-web-browser';
import { router, useLocalSearchParams, type Href } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
// Mengimpor Expo WebBrowser, Expo Router, hook React, AppState, dan komponen UI React Native.

import { EmptyState } from '@/components/empty-state';
import { StatusBadge } from '@/components/status-badge';
import {
  createPaymentTransaction,
  reconcilePaymentStatus,
  subscribeFineById,
  subscribePaymentById,
} from '@/services/payment-service';
import { FineDocument, PaymentDocument } from '@/types/praktikum';
import { formatRupiah } from '@/utils/format';
import { formatWib } from '@/utils/wib';
// Mengimpor komponen status/empty state, layanan pembayaran & rekonsiliasi Midtrans, tipe dokumen, serta utilitas format.

export default function PraktikanPembayaranHasilScreen() {
  // Komponen layar pemantauan dan verifikasi hasil transaksi pembayaran Midtrans untuk praktikan.
  const params = useLocalSearchParams<{ fineId?: string; paymentId?: string }>();
  // Membaca parameter query fineId dan paymentId dari navigasi.
  const fineId = Array.isArray(params.fineId) ? params.fineId[0] : params.fineId || '';
  // Menormalkan parameter fineId menjadi string tunggal.
  const paymentId = Array.isArray(params.paymentId)
    ? params.paymentId[0]
    : params.paymentId || '';
  // Menormalkan parameter paymentId menjadi string tunggal.

  const [payment, setPayment] = useState<PaymentDocument | null>(null);
  // State untuk menyimpan dokumen transaksi pembayaran secara real-time.
  const [fine, setFine] = useState<FineDocument | null>(null);
  // State untuk menyimpan dokumen tagihan denda terkait secara real-time.
  const [loading, setLoading] = useState(Boolean(paymentId || fineId));
  // State penanda proses pemuatan awal status transaksi dari Firestore.
  const [checking, setChecking] = useState(false);
  // State penanda proses pengecekan/rekonsiliasi status transaksi ke server.
  const [retrying, setRetrying] = useState(false);
  // State penanda proses pembuatan ulang transaksi pembayaran sedang berlangsung.
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  // State untuk menyimpan pesan galat jika listener atau aksi pembayaran gagal.

  const effectiveFineId = fineId || payment?.fineId || '';
  // Menentukan ID tagihan aktif dari parameter URL atau fallback dari dokumen transaksi.

  const triggerReconcile = useCallback(async () => {
    // Fungsi ter-memoize untuk meminta server menyinkronkan status pembayaran terbaru dari Midtrans Status API.
    if (!paymentId) return;
    setChecking(true);
    // Menyalakan indikator loading pada tombol periksa status.
    try {
      await reconcilePaymentStatus(paymentId);
      // Memanggil endpoint rekonsiliasi status transaksi di backend.
    } finally {
      setChecking(false);
      // Mematikan indikator loading pengecekan status.
    }
  }, [paymentId]);

  useEffect(() => {
    // Efek untuk berlangganan dokumen transaksi pembayaran dan dokumen tagihan denda secara real-time.
    const unsubPayment = paymentId
      ? subscribePaymentById(
          paymentId,
          (doc) => {
            setPayment(doc);
            // Menyimpan pembaruan dokumen transaksi pembayaran.
            setLoading(false);
            // Mematikan indikator pemuatan awal.
          },
          (err) => {
            setLoading(false);
            setErrorMessage(err.message || 'Gagal memuat status pembayaran.');
            // Menampilkan pesan galat jika gagal membaca dokumen transaksi.
          }
        )
      : () => {};

    const unsubFine = effectiveFineId
      ? subscribeFineById(effectiveFineId, (doc) => {
          setFine(doc);
          // Menyimpan pembaruan dokumen tagihan denda terkait.
          if (!paymentId) setLoading(false);
          // Mematikan loading jika layar hanya dibuka menggunakan fineId tanpa paymentId.
        })
      : () => {};

    return () => {
      unsubPayment();
      unsubFine();
      // Menghentikan kedua listener Firestore saat komponen unmount atau ID berubah.
    };
  }, [paymentId, effectiveFineId]);

  useEffect(() => {
    // Efek untuk menjalankan rekonsiliasi awal dan memicu ulang saat aplikasi kembali aktif dari browser.
    if (!paymentId) return;
    void reconcilePaymentStatus(paymentId);

    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void triggerReconcile();
        // Memicu rekonsiliasi otomatis ketika pengguna kembali ke aplikasi.
      }
    });

    return () => subscription.remove();
    // Melepas listener AppState saat komponen dibersihkan.
  }, [paymentId, triggerReconcile]);

  const handleStartNewTransaction = async (forceNew = false) => {
    // Handler untuk membuat transaksi Midtrans baru (coba lagi atau ganti metode pembayaran).
    if (!effectiveFineId || retrying) return;
    setRetrying(true);
    setErrorMessage(null);
    try {
      const response = await createPaymentTransaction(effectiveFineId, { forceNew });
      if (Platform.OS === 'web') {
        await Linking.openURL(response.redirectUrl);
      } else {
        await WebBrowser.openBrowserAsync(response.redirectUrl);
      }
      router.replace(
        `/praktikan/pembayaran-hasil?fineId=${encodeURIComponent(
          effectiveFineId
        )}&paymentId=${encodeURIComponent(response.paymentId)}` as Href
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal membuat ulang transaksi pembayaran.'
      );
    } finally {
      setRetrying(false);
    }
  };

  if (loading) {
    return (
      <View style={styles.loadingWrap}>
        {/* Tampilan indikator pemuatan saat status transaksi sedang diperiksa di server. */}
        <ActivityIndicator size="large" color="#EA580C" />
        <Text style={styles.loadingText}>Memeriksa status transaksi di server...</Text>
      </View>
    );
  }

  if (!payment && !fine) {
    return (
      <View style={styles.page}>
        {/* Tampilan keadaan kosong jika dokumen transaksi maupun tagihan tidak ditemukan. */}
        <View style={styles.container}>
          <EmptyState
            title="Data Transaksi Tidak Ditemukan"
            message="ID transaksi atau tagihan tidak tersedia."
            actionText="Kembali ke Tagihan"
            onAction={() => router.replace('/praktikan/tagihan' as Href)}
          />
        </View>
      </View>
    );
  }

  const resolvedStatus =
    payment?.status === 'success' || fine?.status === 'paid'
      ? 'success'
      : payment?.status === 'failed'
      ? 'failed'
      : 'pending';
  // Menentukan status akhir tampilan berdasarkan status transaksi pembayaran dan status pelunasan tagihan.

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.container}>
      {/* Kontainer gulir utama layar verifikasi hasil pembayaran. */}
      <View style={styles.card}>
        {/* Kartu utama status pembayaran, detail transaksi, dan tombol tindakan lanjutan. */}
        <View style={styles.headerRow}>
          {/* Header kartu berisi nomor invoice, judul status pembayaran, dan badge status. */}
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={styles.eyebrow}>
              {payment?.invoiceNumber || fine?.invoiceNumber || 'VERIFIKASI PEMBAYARAN'}
            </Text>
            <Text style={styles.title}>
              {resolvedStatus === 'success'
                ? 'Pembayaran Berhasil'
                : resolvedStatus === 'failed'
                ? 'Pembayaran Gagal'
                : 'Pembayaran Pending'}
            </Text>
          </View>
          <StatusBadge status={resolvedStatus} />
        </View>

        <View
          style={[
            styles.statusBanner,
            resolvedStatus === 'success'
              ? styles.bannerSuccess
              : resolvedStatus === 'failed'
              ? styles.bannerFailed
              : styles.bannerPending,
          ]}>
          <Text style={styles.bannerTitle}>
            {resolvedStatus === 'success'
              ? 'Tagihan denda sudah lunas.'
              : resolvedStatus === 'failed'
              ? payment?.failureReason || 'Pembayaran gagal atau kedaluwarsa.'
              : 'Menunggu pembayaran diselesaikan.'}
          </Text>
          <Text style={styles.bannerDesc}>
            {resolvedStatus === 'success'
              ? 'Pembayaran berhasil dikonfirmasi.'
              : resolvedStatus === 'failed'
              ? 'Silakan buat transaksi baru untuk mencoba bayar ulang.'
              : 'Jika sudah membayar, tekan Periksa Status atau ganti metode pembayaran.'}
          </Text>
        </View>

        <View style={styles.detailGrid}>
          {/* Rincian informasi transaksi: praktikum, Order ID, nominal, metode, waktu lunas/batas Snap, dan status kehadiran. */}
          <Row
            label="Praktikum"
            value={payment?.praktikum || fine?.praktikum || '-'}
          />
          <Row
            label="Tanggal Tagihan"
            value={
              fine?.createdAt
                ? formatWib(fine.createdAt)
                : payment?.fineCreatedAt
                ? formatWib(payment.fineCreatedAt)
                : fine?.sessionDate || payment?.sessionDate || '-'
            }
          />
          <Row label="Order ID" value={payment?.id || '-'} />
          <Row
            label="Nominal"
            value={formatRupiah(payment?.amount ?? fine?.amount ?? 0)}
          />
          {payment?.paymentType ? (
            <Row label="Metode Bayar" value={payment.paymentType.toUpperCase()} />
          ) : null}
          {payment?.settledAt ? (
            <Row label="Waktu Lunas" value={formatWib(payment.settledAt)} />
          ) : null}
          {payment?.expiresAt && resolvedStatus === 'pending' ? (
            <Row label="Batas Waktu Snap" value={formatWib(payment.expiresAt)} />
          ) : null}
          <Row label="Status Kehadiran" value="Terlambat (tidak berubah)" />
        </View>

        {errorMessage ? (
          <View style={styles.errorBox}>
            {/* Kotak pesan galat jika rekonsiliasi atau pembuatan ulang transaksi gagal. */}
            <Text style={styles.errorText}>{errorMessage}</Text>
          </View>
        ) : null}

        <View style={styles.actionsCol}>
          {resolvedStatus === 'pending' ? (
            <>
              <Pressable
                accessibilityRole="button"
                disabled={checking || retrying}
                onPress={triggerReconcile}
                style={({ pressed }) => [
                  styles.primaryBtn,
                  (checking || retrying) && styles.disabledBtn,
                  pressed && styles.pressed,
                ]}>
                {checking ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.primaryBtnText}>Periksa Status</Text>
                )}
              </Pressable>

              <Pressable
                accessibilityRole="button"
                disabled={checking || retrying}
                onPress={() => handleStartNewTransaction(true)}
                style={({ pressed }) => [
                  styles.secondaryBtn,
                  (checking || retrying) && styles.disabledBtn,
                  pressed && styles.pressed,
                ]}>
                {retrying ? (
                  <ActivityIndicator size="small" color="#C2410C" />
                ) : (
                  <Text style={styles.secondaryBtnText}>Ganti Metode Pembayaran</Text>
                )}
              </Pressable>
            </>
          ) : null}

          {resolvedStatus === 'failed' ? (
            <Pressable
              accessibilityRole="button"
              disabled={retrying}
              onPress={() => handleStartNewTransaction(false)}
              style={({ pressed }) => [
                styles.primaryBtn,
                retrying && styles.disabledBtn,
                pressed && styles.pressed,
              ]}>
              {retrying ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.primaryBtnText}>Coba Bayar Lagi</Text>
              )}
            </Pressable>
          ) : null}

          <Pressable
            accessibilityRole="button"
            onPress={() =>
              router.replace(
                (effectiveFineId
                  ? `/praktikan/tagihan/${effectiveFineId}`
                  : '/praktikan/tagihan') as Href
              )
            }
            style={({ pressed }) => [
              resolvedStatus === 'success' ? styles.primaryBtn : styles.ghostBtn,
              pressed && styles.pressed,
            ]}>
            <Text
              style={
                resolvedStatus === 'success' ? styles.primaryBtnText : styles.ghostBtnText
              }>
              Kembali ke Tagihan
            </Text>
          </Pressable>

          {resolvedStatus === 'success' ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => router.replace('/praktikan/riwayat-pembayaran' as Href)}
              style={({ pressed }) => [styles.ghostBtn, pressed && styles.pressed]}>
              <Text style={styles.ghostBtnText}>Riwayat Pembayaran</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    </ScrollView>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  // Komponen baris pasangan label dan nilai pada ringkasan detail transaksi pembayaran.
  return (
    <View style={styles.detailRow}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text style={styles.detailValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  // Kumpulan gaya tata letak kartu hasil pembayaran, banner status, rincian transaksi, dan tombol aksi.
  page: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  container: {
    width: '100%',
    maxWidth: 960,
    alignSelf: 'center',
    paddingHorizontal: Platform.OS === 'web' ? 20 : 14,
    paddingTop: 20,
    paddingBottom: 36,
  },
  loadingWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F8FAFC',
    gap: 10,
  },
  loadingText: {
    fontSize: 13,
    color: '#64748B',
    fontWeight: '600',
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 18,
    gap: 16,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 12,
  },
  eyebrow: {
    fontSize: 12,
    fontWeight: '800',
    color: '#EA580C',
  },
  title: {
    fontSize: 22,
    fontWeight: '800',
    color: '#0F172A',
  },
  statusBanner: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 14,
    gap: 6,
  },
  bannerSuccess: {
    backgroundColor: '#DCFCE7',
    borderColor: '#86EFAC',
  },
  bannerPending: {
    backgroundColor: '#FEF3C7',
    borderColor: '#FCD34D',
  },
  bannerFailed: {
    backgroundColor: '#FEE2E2',
    borderColor: '#FCA5A5',
  },
  bannerTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#0F172A',
  },
  bannerDesc: {
    fontSize: 12,
    color: '#334155',
    lineHeight: 18,
  },
  detailGrid: {
    gap: 10,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: '#F1F5F9',
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
  },
  detailLabel: {
    flex: 1,
    fontSize: 13,
    color: '#64748B',
    fontWeight: '600',
  },
  detailValue: {
    flex: 1.3,
    fontSize: 13,
    color: '#0F172A',
    fontWeight: '700',
    textAlign: 'right',
  },
  errorBox: {
    backgroundColor: '#FEE2E2',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#FCA5A5',
    padding: 12,
  },
  errorText: {
    fontSize: 13,
    color: '#B91C1C',
    fontWeight: '600',
  },
  actionsCol: {
    gap: 10,
  },
  primaryBtn: {
    minHeight: 46,
    borderRadius: 10,
    backgroundColor: '#EA580C',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
  secondaryBtn: {
    minHeight: 44,
    borderRadius: 10,
    backgroundColor: '#FFF7ED',
    borderWidth: 1,
    borderColor: '#FDBA74',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  secondaryBtnText: {
    color: '#C2410C',
    fontSize: 14,
    fontWeight: '700',
  },
  ghostBtn: {
    minHeight: 44,
    borderRadius: 10,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  ghostBtnText: {
    color: '#334155',
    fontSize: 13,
    fontWeight: '700',
  },
  disabledBtn: {
    opacity: 0.65,
  },
  pressed: {
    opacity: 0.85,
  },
});
