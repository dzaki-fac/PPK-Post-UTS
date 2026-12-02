import * as WebBrowser from 'expo-web-browser';
import { router, useLocalSearchParams, type Href } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
// Mengimpor Expo WebBrowser, Expo Router, hook React, dan komponen antarmuka React Native.

import { EmptyState } from '@/components/empty-state';
import { StatusBadge } from '@/components/status-badge';
import { subscribeLabs } from '@/services/lab-service';
import {
  createPaymentTransaction,
  requestServerLatenessEvaluation,
  subscribeFineById,
  subscribePaymentsByFineId,
} from '@/services/payment-service';
import { subscribeSessions } from '@/services/session-service';
import { db } from '@/lib/firebase';
import {
  FineDocument,
  LabLocationDocument,
  PaymentDocument,
  SessionDocument,
} from '@/types/praktikum';
import { formatRupiah } from '@/utils/format';
import { formatWib } from '@/utils/wib';
import { doc, onSnapshot } from 'firebase/firestore';
// Mengimpor komponen status/empty state, layanan lab/pembayaran/sesi, instance Firestore, tipe dokumen, dan utilitas format.

export default function PraktikanTagihanDetailScreen() {
  // Komponen layar rincian satu tagihan denda beserta tombol pembayaran Midtrans dan riwayat percobaan bayar.
  const params = useLocalSearchParams<{ id?: string }>();
  // Membaca parameter rute dinamis id tagihan denda.
  const fineId = Array.isArray(params.id) ? params.id[0] : params.id || '';
  // Menormalkan nilai fineId menjadi string tunggal.

  const [fine, setFine] = useState<FineDocument | null>(null);
  // State untuk menyimpan dokumen detail tagihan denda dari Firestore.
  const [payments, setPayments] = useState<PaymentDocument[]>([]);
  // State untuk menyimpan daftar percobaan transaksi pembayaran milik tagihan ini.
  const [sessions, setSessions] = useState<SessionDocument[]>([]);
  // State daftar sesi praktikum untuk melengkapi informasi jadwal dan materi.
  const [labs, setLabs] = useState<LabLocationDocument[]>([]);
  // State daftar lokasi laboratorium untuk menampilkan nama lab dan gedung.
  const [checkedInWaktu, setCheckedInWaktu] = useState<string>('');
  // State waktu kehadiran presensi praktikan yang diambil dari dokumen attendances.
  const [loading, setLoading] = useState(Boolean(fineId));
  // State penanda proses pemuatan awal detail tagihan.
  const [syncingFine, setSyncingFine] = useState(false);
  // State penanda proses sinkronisasi evaluasi keterlambatan ke server jika denda belum terbentuk.
  const [submitting, setSubmitting] = useState(false);
  // State penanda proses pembuatan transaksi pembayaran Midtrans sedang berlangsung.
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  // State untuk menyimpan pesan galat saat memuat tagihan atau memulai pembayaran.

  useEffect(() => {
    // Efek untuk berlangganan dokumen tagihan, daftar pembayaran, sesi, dan laboratorium secara real-time.
    if (!fineId) return;
    // Menghentikan efek jika fineId kosong.

    let isMounted = true;
    // Penanda siklus hidup komponen untuk mencegah pembaruan state setelah unmount.
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    // Referensi timer jeda untuk mematikan status sinkronisasi setelah evaluasi server selesai.
    let triggeredSync = false;
    // Penanda agar permintaan evaluasi keterlambatan server hanya dipicu satu kali.

    const triggerLatenessSyncIfMissing = () => {
      // Helper untuk meminta server mengevaluasi keterlambatan jika dokumen denda belum ditemukan.
      if (triggeredSync || !isMounted) return;
      triggeredSync = true;
      setSyncingFine(true);
      // Menyalakan indikator sinkronisasi tagihan dari server.
      void requestServerLatenessEvaluation(fineId).finally(() => {
        retryTimer = setTimeout(() => {
          if (isMounted) setSyncingFine(false);
          // Mematikan status sinkronisasi setelah jeda singkat menunggu snapshot Firestore.
        }, 1800);
      });
    };

    const unsubFine = subscribeFineById(
      fineId,
      (item) => {
        if (!isMounted) return;
        setFine(item);
        // Menyimpan data detail tagihan denda terbaru.
        setLoading(false);
        // Mematikan indikator pemuatan awal.
        if (item) {
          setSyncingFine(false);
          setErrorMessage(null);
          // Menghapus status sinkronisasi dan galat begitu dokumen tagihan diterima.
        } else {
          triggerLatenessSyncIfMissing();
          // Memicu sinkronisasi server jika dokumen tagihan belum ada.
        }
      },
      (err) => {
        if (!isMounted) return;
        setLoading(false);
        if (err.message?.includes('permission-denied')) {
          triggerLatenessSyncIfMissing();
          // Mencoba evaluasi server jika akses ditolak karena dokumen belum dibuat.
          return;
        }
        setErrorMessage(err.message || 'Gagal memuat detail tagihan.');
        // Menampilkan pesan galat kegagalan memuat detail tagihan.
      }
    );

    const unsubPayments = subscribePaymentsByFineId(fineId, (items) => {
      if (isMounted) setPayments(items);
      // Memperbarui daftar riwayat percobaan pembayaran untuk tagihan ini.
    });

    const unsubSessions = subscribeSessions((items) => {
      if (isMounted) setSessions(items);
      // Memperbarui daftar sesi praktikum referensi.
    });

    const unsubLabs = subscribeLabs((items) => {
      if (isMounted) setLabs(items);
      // Memperbarui daftar laboratorium referensi.
    });

    return () => {
      isMounted = false;
      if (retryTimer) clearTimeout(retryTimer);
      unsubFine();
      unsubPayments();
      unsubSessions();
      unsubLabs();
      // Membersihkan timer dan seluruh listener Firestore saat komponen dilepas.
    };
  }, [fineId]);

  const attendanceId = fine?.attendanceId || fineId;
  // Menentukan ID dokumen presensi terkait untuk mengambil waktu check-in.
  useEffect(() => {
    // Efek untuk berlangganan dokumen presensi agar waktu kehadiran tampil akurat.
    if (!attendanceId) return;
    return onSnapshot(
      doc(db, 'attendances', attendanceId),
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data() as Record<string, unknown>;
        if (typeof data.waktuKehadiran === 'string') {
          setCheckedInWaktu(data.waktuKehadiran);
          // Menyimpan teks waktu presensi yang tercatat di dokumen attendances.
        }
      },
      () => {}
    );
  }, [attendanceId]);

  const finePayments = useMemo(
    () => payments.filter((p) => p.fineId === fineId),
    [payments, fineId]
  );
  // Memastikan hanya percobaan pembayaran milik fineId aktif yang ditampilkan.

  const activeFine = fine?.id === fineId ? fine : null;
  // Memvalidasi bahwa dokumen denda yang dimuat cocok dengan parameter fineId.
  const fineSessionId = activeFine?.sessionId;
  // Mengambil ID sesi praktikum dari dokumen denda aktif.
  const relatedSession = useMemo(() => {
    // Mencari detail sesi praktikum terkait berdasarkan fineSessionId.
    if (!fineSessionId) return undefined;
    return sessions.find((s) => s.id === fineSessionId);
  }, [sessions, fineSessionId]);

  const fineLabId = activeFine?.labId || relatedSession?.labId;
  // Menentukan ID laboratorium dari dokumen denda atau sesi terkait.
  const relatedLab = useMemo(() => {
    // Mencari informasi nama dan gedung laboratorium terkait.
    if (!fineLabId) return undefined;
    return labs.find((l) => l.id === fineLabId);
  }, [labs, fineLabId]);

  const handlePayNow = async (forceNew = false) => {
    // Handler asinkron untuk membuat transaksi Midtrans Snap, membuka halaman bayar, dan menuju layar verifikasi hasil.
    if (!fine || fine.status === 'paid' || submitting) return;
    // Mencegah pemanggilan ganda atau pembayaran pada tagihan yang sudah lunas.

    setSubmitting(true);
    // Mengaktifkan state loading tombol pembayaran.
    setErrorMessage(null);
    // Menghapus pesan galat sebelumnya.
    try {
      const response = await createPaymentTransaction(fine.id, { forceNew });
      // Meminta backend membuat transaksi Midtrans dan mengembalikan redirectUrl serta paymentId.

      if (Platform.OS === 'web') {
        await Linking.openURL(response.redirectUrl);
        // Membuka halaman pembayaran Midtrans Snap di tab browser pada platform web.
      } else {
        await WebBrowser.openBrowserAsync(response.redirectUrl);
        // Membuka halaman pembayaran Midtrans Snap melalui in-app browser pada perangkat mobile.
      }

      router.push(
        `/praktikan/pembayaran-hasil?fineId=${encodeURIComponent(
          fine.id
        )}&paymentId=${encodeURIComponent(response.paymentId)}` as Href
      );
      // Mengarahkan praktikan ke layar pemantauan hasil dan rekonsiliasi status pembayaran.
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Gagal memulai pembayaran melalui Midtrans.'
      );
      // Menampilkan pesan galat jika pembuatan transaksi pembayaran gagal.
    } finally {
      setSubmitting(false);
      // Mematikan indikator loading setelah proses selesai.
    }
  };

  if (loading || (syncingFine && !fine)) {
    return (
      <View style={styles.loadingWrap}>
        {/* Tampilan indikator pemuatan saat rincian tagihan sedang dimuat atau disinkronkan. */}
        <ActivityIndicator size="large" color="#EA580C" />
        <Text style={styles.loadingText}>
          {syncingFine
            ? 'Menyinkronkan tagihan denda dari server...'
            : 'Memuat rincian tagihan...'}
        </Text>
      </View>
    );
  }

  if (!fine) {
    return (
      <View style={styles.page}>
        {/* Tampilan keadaan kosong jika dokumen tagihan denda tidak ditemukan. */}
        <View style={styles.container}>
          <EmptyState
            title="Tagihan Tidak Ditemukan"
            message="Data tagihan denda tidak ditemukan atau bukan milik akun Anda."
            actionText="Kembali ke Daftar Tagihan"
            onAction={() => router.replace('/praktikan/tagihan' as Href)}
          />
        </View>
      </View>
    );
  }

  const isPaid = fine.status === 'paid';
  // Penanda apakah tagihan denda sudah berstatus lunas.
  const isPending = fine.status === 'pending';
  // Penanda apakah tagihan sedang dalam proses pembayaran menunggu konfirmasi.

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.container}>
      {/* Kontainer gulir utama layar rincian tagihan denda. */}
      <View style={styles.topActionsRow}>
        {/* Baris tombol navigasi cepat kembali ke daftar tagihan dan riwayat pembayaran. */}
        <Pressable
          accessibilityRole="button"
          onPress={() => router.replace('/praktikan/tagihan' as Href)}
          style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}>
          <Text style={styles.backBtnText}>Semua Tagihan</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push('/praktikan/riwayat-pembayaran' as Href)}
          style={({ pressed }) => [styles.linkBtn, pressed && styles.pressed]}>
          <Text style={styles.linkBtnText}>Riwayat Pembayaran</Text>
        </Pressable>
      </View>

      <View style={styles.card}>
        {/* Kartu utama informasi invoice, nominal denda, rincian sesi/presensi, dan tombol bayar. */}
        <View style={styles.cardHeader}>
          {/* Header kartu berisi nomor invoice, judul praktikum, kelas/materi, dan badge status. */}
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={styles.eyebrow}>{fine.invoiceNumber}</Text>
            <Text style={styles.title}>{fine.praktikum}</Text>
            <Text style={styles.subtitle}>
              {relatedSession
                ? `${relatedSession.kelas} • ${relatedSession.materi}`
                : `Sesi tanggal ${fine.sessionDate || '-'}`}
            </Text>
          </View>
          <StatusBadge status={fine.status} />
        </View>

        <View style={styles.amountBanner}>
          {/* Banner sorotan nominal total denda yang harus dibayarkan. */}
          <Text style={styles.amountLabel}>Nominal Tagihan Denda</Text>
          <Text style={styles.amountValue}>{formatRupiah(fine.amount)}</Text>
        </View>

        <View style={styles.detailGrid}>
          {/* Daftar baris rincian identitas praktikan, laboratorium, jadwal, keterlambatan, dan waktu tagihan. */}
          <DetailRow label="Nama Praktikan" value={fine.studentName} />
          <DetailRow label="NIM" value={fine.studentNim || '-'} />
          <DetailRow
            label="Laboratorium"
            value={
              relatedLab
                ? `${relatedLab.nama} (${relatedLab.gedung})`
                : relatedSession?.ruang || fine.labId || '-'
            }
          />
          <DetailRow label="Tanggal Sesi" value={fine.sessionDate || '-'} />
          <DetailRow
            label="Jam Jadwal"
            value={
              relatedSession
                ? `${relatedSession.waktuMulai} - ${relatedSession.waktuSelesai} WIB`
                : '-'
            }
          />
          <DetailRow label="Waktu Presensi" value={checkedInWaktu || '-'} />
          <DetailRow label="Keterlambatan" value={`${fine.lateMinutes} menit`} />
          <DetailRow label="Toleransi Terlambat" value={`${fine.graceMinutes} menit`} />
          <DetailRow label="Percobaan Bayar" value={`${fine.paymentAttempts} kali`} />
          <DetailRow label="Diterbitkan Pada" value={formatWib(fine.createdAt)} />
          {fine.paidAt ? (
            <DetailRow label="Dilunasi Pada" value={formatWib(fine.paidAt)} />
          ) : null}
        </View>

        <View style={styles.infoNote}>
          {/* Catatan kebijakan bahwa pelunasan denda tidak mengubah status kehadiran Terlambat. */}
          <Text style={styles.infoNoteTitle}>Catatan Status Kehadiran</Text>
          <Text style={styles.infoNoteText}>
            Pelunasan denda hanya menyelesaikan kewajiban administrasi keterlambatan dan
            tidak mengubah status kehadiran Anda (tetap tercatat sebagai Terlambat).
          </Text>
        </View>

        {errorMessage ? (
          <View style={styles.errorBox}>
            {/* Kotak pesan galat jika terjadi kesalahan saat memulai pembayaran. */}
            <Text style={styles.errorText}>{errorMessage}</Text>
          </View>
        ) : null}

        {!isPaid ? (
          <View style={styles.payActionsCol}>
            <Pressable
              accessibilityRole="button"
              disabled={submitting}
              onPress={() => handlePayNow(false)}
              style={({ pressed }) => [
                styles.payButton,
                submitting && styles.disabledBtn,
                pressed && styles.pressed,
              ]}>
              {submitting ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.payButtonText}>
                  {isPending ? 'Lanjutkan Pembayaran' : 'Bayar Sekarang'}
                </Text>
              )}
            </Pressable>

            {isPending ? (
              <Pressable
                accessibilityRole="button"
                disabled={submitting}
                onPress={() => handlePayNow(true)}
                style={({ pressed }) => [
                  styles.switchMethodBtn,
                  submitting && styles.disabledBtn,
                  pressed && styles.pressed,
                ]}>
                <Text style={styles.switchMethodBtnText}>
                  Ganti Metode Pembayaran
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : (
          <View style={styles.paidBanner}>
            {/* Banner konfirmasi bahwa tagihan denda telah lunas terverifikasi. */}
            <Text style={styles.paidBannerTitle}>Tagihan Telah Lunas</Text>
            <Text style={styles.paidBannerText}>
              Pembayaran denda ini telah diverifikasi oleh server dan Midtrans.
            </Text>
          </View>
        )}
      </View>

      <View style={styles.card}>
        {/* Kartu riwayat seluruh percobaan transaksi pembayaran untuk tagihan ini. */}
        <Text style={styles.sectionTitle}>Riwayat Percobaan Pembayaran</Text>
        {finePayments.length === 0 ? (
          <Text style={styles.emptyAttemptText}>
            Belum ada transaksi pembayaran yang dibuat untuk tagihan ini.
          </Text>
        ) : (
          <View style={styles.attemptsList}>
            {/* Daftar kartu tiap percobaan pembayaran yang dapat diklik untuk memantau status transaksi. */}
            {finePayments.map((payment) => (
              <Pressable
                key={payment.id}
                accessibilityRole="button"
                onPress={() =>
                  router.push(
                    `/praktikan/pembayaran-hasil?fineId=${encodeURIComponent(
                      fine.id
                    )}&paymentId=${encodeURIComponent(payment.id)}` as Href
                  )
                }
                style={({ pressed }) => [styles.attemptItem, pressed && styles.pressed]}>
                <View style={styles.attemptTop}>
                  <Text style={styles.attemptTitle}>
                    Percobaan #{payment.attempt} • {payment.id}
                  </Text>
                  <StatusBadge status={payment.status} size="small" />
                </View>
                <Text style={styles.attemptMeta}>
                  Nominal: {formatRupiah(payment.amount)} • Dibuat:{' '}
                  {formatWib(payment.createdAt)}
                </Text>
                {payment.paymentType ? (
                  <Text style={styles.attemptMeta}>
                    Metode: {payment.paymentType.toUpperCase()}
                  </Text>
                ) : null}
                {payment.failureReason ? (
                  <Text style={styles.attemptError}>
                    Alasan: {payment.failureReason}
                  </Text>
                ) : null}
                <Text style={styles.attemptLink}>Pantau Status Transaksi</Text>
              </Pressable>
            ))}
          </View>
        )}
      </View>
    </ScrollView>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  // Komponen baris pasangan label dan nilai untuk rincian tagihan denda.
  return (
    <View style={styles.detailRow}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text style={styles.detailValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  // Kumpulan gaya tata letak layar rincian tagihan, banner nominal, tombol bayar, dan daftar percobaan transaksi.
  page: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  container: {
    width: '100%',
    maxWidth: 960,
    alignSelf: 'center',
    paddingHorizontal: Platform.OS === 'web' ? 20 : 14,
    paddingTop: 16,
    paddingBottom: 36,
    gap: 14,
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
  topActionsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
  },
  backBtn: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 20,
    backgroundColor: '#FFF7ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    justifyContent: 'center',
  },
  backBtnText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#EA580C',
  },
  linkBtn: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: '#FFF7ED',
    borderWidth: 1,
    borderColor: '#FDBA74',
    justifyContent: 'center',
  },
  linkBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#C2410C',
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 18,
    gap: 16,
  },
  cardHeader: {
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
    fontSize: 20,
    fontWeight: '800',
    color: '#0F172A',
  },
  subtitle: {
    fontSize: 13,
    color: '#475569',
  },
  amountBanner: {
    backgroundColor: '#FFF7ED',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#FED7AA',
    padding: 16,
    gap: 4,
  },
  amountLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#9A3412',
  },
  amountValue: {
    fontSize: 26,
    fontWeight: '800',
    color: '#EA580C',
  },
  detailGrid: {
    gap: 10,
    paddingVertical: 6,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: '#F1F5F9',
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 4,
  },
  detailLabel: {
    fontSize: 13,
    color: '#64748B',
    fontWeight: '600',
    flex: 1,
  },
  detailValue: {
    fontSize: 13,
    color: '#0F172A',
    fontWeight: '700',
    flex: 1.2,
    textAlign: 'right',
  },
  infoNote: {
    backgroundColor: '#F1F5F9',
    borderRadius: 10,
    padding: 12,
    gap: 4,
  },
  infoNoteTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: '#334155',
  },
  infoNoteText: {
    fontSize: 12,
    color: '#475569',
    lineHeight: 18,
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
  payActionsCol: {
    gap: 10,
  },
  payButton: {
    minHeight: 48,
    borderRadius: 10,
    backgroundColor: '#EA580C',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
  },
  switchMethodBtn: {
    minHeight: 44,
    borderRadius: 10,
    backgroundColor: '#FFF7ED',
    borderWidth: 1,
    borderColor: '#FDBA74',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  switchMethodBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#C2410C',
  },
  disabledBtn: {
    opacity: 0.65,
  },
  payButtonText: {
    fontSize: 15,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  paidBanner: {
    backgroundColor: '#DCFCE7',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#86EFAC',
    padding: 14,
    gap: 4,
  },
  paidBannerTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#15803D',
  },
  paidBannerText: {
    fontSize: 12,
    color: '#166534',
    lineHeight: 18,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0F172A',
  },
  emptyAttemptText: {
    fontSize: 13,
    color: '#64748B',
  },
  attemptsList: {
    gap: 10,
  },
  attemptItem: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
    padding: 14,
    gap: 5,
  },
  attemptTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
  },
  attemptTitle: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
    color: '#0F172A',
  },
  attemptMeta: {
    fontSize: 12,
    color: '#475569',
  },
  attemptError: {
    fontSize: 12,
    color: '#B91C1C',
    fontWeight: '600',
  },
  attemptLink: {
    fontSize: 12,
    fontWeight: '700',
    color: '#EA580C',
    marginTop: 4,
  },
  pressed: {
    opacity: 0.85,
  },
});
