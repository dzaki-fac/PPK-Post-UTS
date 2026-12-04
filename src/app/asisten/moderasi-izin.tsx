import React, { useEffect, useMemo, useRef, useState } from 'react';
import { notifyHeaderScroll } from '@/utils/header-scroll';
import {
  Animated,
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
// Mengimpor React, utilitas scroll header, dan komponen UI dasar React Native

import { AICategoryBadge } from '@/components/ai-category-badge';
import { ConfirmationModal } from '@/components/confirmation-modal';
import { EmptyState } from '@/components/empty-state';
import { LeaveAttachmentViewer } from '@/components/leave-attachment-viewer';
import { LeaveCard } from '@/components/leave-card';
import { PaginationControls } from '@/components/pagination-controls';
import { useAuth } from '@/context/auth-context';
import { usePraktikum } from '@/context/praktikum-context';
import { DEFAULT_PAGE_SIZE, usePagination } from '@/hooks/use-pagination';
import { normalizeClassCode } from '@/services/attendance-service';
import { buildFallbackDefaultLabs, subscribeLabs } from '@/services/lab-service';
import {
  LeaveRequestDocument,
  LeaveStatus,
  reviewLeaveRequest,
  subscribeLeaveRequests,
} from '@/services/leave-service';
import { subscribeSessionsByLabIds } from '@/services/session-service';
import type { LabLocationDocument, SessionDocument } from '@/types/praktikum';
// Mengimpor komponen modal/kartu izin, konteks, layanan moderasi izin/sesi/lab, dan tipe data

type FilterType = 'semua' | LeaveStatus;
// Tipe filter status permohonan izin yang tersedia di layar moderasi

export default function ModerasiIzinScreen() {
  // Layar moderasi pengajuan izin praktikum oleh asisten
  const { userDoc } = useAuth();
  // Mengambil data dokumen pengguna asisten yang sedang login
  const { currentAsisten } = usePraktikum();
  // Mengambil data profil asisten aktif dari konteks praktikum sebagai cadangan

  const reviewerUid = userDoc?.uid || currentAsisten?.id || 'asisten-lab';
  // Menentukan UID peninjau izin dari akun aktif atau nilai cadangan
  const reviewerName = userDoc?.nama || currentAsisten?.nama || 'Asisten Praktikum';
  // Menentukan nama peninjau izin yang akan dicatat pada keputusan

  const [requests, setRequests] = useState<LeaveRequestDocument[]>([]);
  // Menyimpan seluruh daftar permohonan izin dari Firestore
  const [sessions, setSessions] = useState<SessionDocument[]>([]);
  // Menyimpan daftar sesi praktikum milik laboratorium yang diampu
  const [labs, setLabs] = useState<LabLocationDocument[]>([]);
  // Menyimpan daftar laboratorium yang tersedia
  const [sessionsLoaded, setSessionsLoaded] = useState(false);
  // Menandai apakah data sesi awal sudah selesai dimuat
  const [activeFilter, setActiveFilter] = useState<FilterType>('semua');
  // Menyimpan tab filter status izin yang sedang aktif
  const [classFilter, setClassFilter] = useState<'semua' | 'A' | 'B'>('semua');
  // Menyimpan filter kelas praktikan yang sedang dipilih
  const [labFilter, setLabFilter] = useState<string>('semua');
  // Menyimpan filter laboratorium yang sedang dipilih
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  // Menandai proses penyimpanan persetujuan/penolakan izin sedang berjalan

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

  // State Modal Detail, Persetujuan & Error
  const [detailTarget, setDetailTarget] = useState<LeaveRequestDocument | null>(null);
  // Menyimpan permohonan izin yang sedang dibuka pada modal detail Asprak
  const [approveTarget, setApproveTarget] = useState<LeaveRequestDocument | null>(null);
  // Menyimpan permohonan izin yang sedang dikonfirmasi untuk disetujui
  const [actionError, setActionError] = useState<string | null>(null);
  // Menyimpan pesan galat umum saat memproses persetujuan izin

  // State Modal Konfirmasi Penolakan
  const [rejectTarget, setRejectTarget] = useState<LeaveRequestDocument | null>(null);
  // Menyimpan permohonan izin yang sedang dikonfirmasi untuk ditolak
  const [rejectNotes, setRejectNotes] = useState<string>('');
  // Menyimpan catatan alasan penolakan yang diisi oleh asisten
  const [rejectError, setRejectError] = useState<string | null>(null);
  // Menyimpan pesan galat validasi atau penyimpanan pada modal penolakan

  // Subscribe ke antrean Firestore /leave_requests dan sesi lab yang diampu Asprak secara real-time
  useEffect(() => {
    // Berlangganan pembaruan real-time permohonan izin, sesi, dan laboratorium
    const unsubscribe = subscribeLeaveRequests((data) => {
      setRequests(data);
    });
    // Listener real-time untuk seluruh antrean pengajuan izin

    const unsubSessions = subscribeSessionsByLabIds(
      assignedLabIds,
      (items) => {
        setSessions(items);
        setSessionsLoaded(true);
      },
      () => setSessionsLoaded(true)
    );
    // Listener real-time untuk sesi praktikum berdasarkan lab yang diampu

    const unsubLabs = subscribeLabs(
      (items) => setLabs(items.length > 0 ? items : buildFallbackDefaultLabs()),
      () => setLabs(buildFallbackDefaultLabs())
    );
    // Listener real-time untuk data lab dengan fallback default

    return () => {
      unsubscribe();
      unsubSessions();
      unsubLabs();
    };
    // Membersihkan semua listener Firestore saat komponen dilepas atau lab berubah
  }, [assignedLabIds]);

  const scopedLabs = useMemo(
    () => labs.filter((l) => assignedLabIds.includes(l.id)),
    [labs, assignedLabIds]
  );
  // Menyaring daftar lab agar hanya menampilkan lab yang diampu asisten

  const sessionById = useMemo(
    () => new Map(sessions.map((s) => [s.id, s])),
    [sessions]
  );
  // Membuat peta pencarian cepat sesi praktikum berdasarkan ID sesi

  const scopedRequests = useMemo(() => {
    // Menyaring permohonan izin agar hanya mencakup sesi pada lab yang diampu
    if (assignedLabIds.length === 0) return [];
    if (!sessionsLoaded) return [];
    return requests.filter((r) => sessionById.has(r.sessionId));
  }, [assignedLabIds.length, sessionsLoaded, sessionById, requests]);

  // Filter permohonan sesuai tab status, kelas, dan lab
  const filteredRequests = useMemo(() => {
    // Menerapkan filter status, laboratorium, dan kelas pada permohonan izin
    return scopedRequests.filter((r) => {
      if (activeFilter !== 'semua' && r.status !== activeFilter) return false;
      // Menyaring berdasarkan status permohonan izin
      const sess = sessionById.get(r.sessionId);
      if (labFilter !== 'semua' && sess?.labId !== labFilter) return false;
      // Menyaring berdasarkan laboratorium asal sesi
      if (classFilter !== 'semua') {
        const cls = normalizeClassCode(r.studentClass || sess?.kelas);
        if (cls !== classFilter) return false;
      }
      // Menyaring berdasarkan kelas mahasiswa atau kelas sesi
      return true;
    });
  }, [scopedRequests, activeFilter, labFilter, classFilter, sessionById]);

  const listRef = useRef<FlatList<LeaveRequestDocument>>(null);
  const pagination = usePagination(
    filteredRequests,
    DEFAULT_PAGE_SIZE,
    `${activeFilter}:${classFilter}:${labFilter}`
  );

  // Statistik Ringkasan Metrik
  const stats = useMemo(() => {
    // Menghitung jumlah total, menunggu, disetujui, dan ditolak untuk kartu metrik
    const total = scopedRequests.length;
    const menunggu = scopedRequests.filter((r) => r.status === 'menunggu').length;
    const disetujui = scopedRequests.filter((r) => r.status === 'disetujui').length;
    const ditolak = scopedRequests.filter((r) => r.status === 'ditolak').length;
    return { total, menunggu, disetujui, ditolak };
  }, [scopedRequests]);

  // Handler Persetujuan
  const handleConfirmApprove = async () => {
    // Memproses persetujuan permohonan izin ke Firestore
    if (!approveTarget) return;

    setIsProcessing(true);
    setActionError(null);
    // Mengaktifkan indikator proses dan mereset pesan galat sebelumnya
    try {
      await reviewLeaveRequest(
        approveTarget.id,
        'disetujui',
        'Izin telah disetujui oleh Asprak sebagai tidak hadir dengan izin.',
        reviewerUid,
        reviewerName
      );
      // Menyimpan keputusan persetujuan izin beserta identitas peninjau
      setApproveTarget(null);
      // Menutup modal konfirmasi setelah berhasil
    } catch (err) {
      setApproveTarget(null);
      setActionError(
        err instanceof Error ? err.message : 'Gagal menyetujui pengajuan izin.'
      );
      // Menampilkan pesan galat jika proses persetujuan gagal
    } finally {
      setIsProcessing(false);
      // Menghentikan indikator proses setelah selesai
    }
  };

  // Handler Penolakan
  const handleConfirmReject = async () => {
    // Memvalidasi alasan lalu menyimpan keputusan penolakan izin ke Firestore
    if (!rejectTarget) return;

    if (!rejectNotes.trim()) {
      setRejectError('Mohon isi catatan atau alasan penolakan izin.');
      return;
    }
    // Memastikan asisten mengisi catatan alasan penolakan sebelum mengirim

    setIsProcessing(true);
    setRejectError(null);
    // Mengaktifkan indikator proses dan menghapus pesan galat sebelumnya

    try {
      await reviewLeaveRequest(
        rejectTarget.id,
        'ditolak',
        rejectNotes.trim(),
        reviewerUid,
        reviewerName
      );
      // Menyimpan keputusan penolakan beserta catatan evaluasi ke Firestore
      setRejectTarget(null);
      setRejectNotes('');
      // Menutup modal dan mengosongkan input catatan setelah berhasil
    } catch (err) {
      setRejectError(
        err instanceof Error ? err.message : 'Gagal menyimpan keputusan penolakan izin.'
      );
      // Menampilkan pesan galat di dalam modal jika penyimpanan gagal
    } finally {
      setIsProcessing(false);
      // Menghentikan indikator proses setelah selesai
    }
  };

  const renderHeader = () => (
    <View style={styles.header}>
      {/* Bagian header layar moderasi berisi judul, info, metrik, dan filter */}
      <Text style={styles.headerTitle}>Moderasi Izin Praktikum</Text>

      {actionError ? (
        <View style={{ backgroundColor: '#FEE2E2', borderColor: '#FECACA', borderWidth: 1, borderRadius: 12, padding: 12 }}>
          {/* Banner pesan galat ketika aksi persetujuan izin gagal */}
          <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#B91C1C' }}>{actionError}</Text>
        </View>
      ) : null}

      <View style={styles.hitlBanner}>
        {/* Banner informasi kebijakan dampak izin yang disetujui pada rekap */}
        <View style={styles.hitlTextWrap}>
          <Text style={styles.hitlDesc}>
            Izin yang disetujui dicatat sebagai tidak hadir dengan izin dan bebas denda keterlambatan.
          </Text>
        </View>
      </View>

      {/* Grid Metrik Ringkasan */}
      <View style={styles.metricsGrid}>
        {/* Kartu ringkasan jumlah total, menunggu, disetujui, dan ditolak */}
        <View style={styles.metricCard}>
          <Text style={styles.metricVal}>{stats.total}</Text>
          <Text style={styles.metricLbl}>Total Permohonan</Text>
          <Text style={styles.metricDesc}>Semua Data Masuk</Text>
        </View>

        <View
          style={[
            styles.metricCard,
            stats.menunggu > 0 && styles.metricCardPending,
          ]}>
          <Text
            style={[
              styles.metricVal,
              { color: stats.menunggu > 0 ? '#D97706' : '#0F172A' },
            ]}>
            {stats.menunggu}
          </Text>
          <Text style={styles.metricLbl}>Menunggu Verifikasi</Text>
          <Text style={styles.metricDesc}>Perlu Tindakan</Text>
        </View>

        <View style={styles.metricCard}>
          <Text style={[styles.metricVal, { color: '#0D9488' }]}>{stats.disetujui}</Text>
          <Text style={styles.metricLbl}>Izin Disetujui</Text>
          <Text style={styles.metricDesc}>Tercatat Izin di Rekap</Text>
        </View>

        <View style={styles.metricCard}>
          <Text style={[styles.metricVal, { color: '#DC2626' }]}>{stats.ditolak}</Text>
          <Text style={styles.metricLbl}>Izin Ditolak</Text>
          <Text style={styles.metricDesc}>Disertai Evaluasi</Text>
        </View>
      </View>

      {/* Filter Chips */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.filterRow}>
        {/* Baris chip filter horizontal untuk status permohonan izin */}
        {(
          [
            { key: 'semua', label: `Semua (${stats.total})` },
            { key: 'menunggu', label: `Menunggu (${stats.menunggu})` },
            { key: 'disetujui', label: `Disetujui (${stats.disetujui})` },
            { key: 'ditolak', label: `Ditolak (${stats.ditolak})` },
          ] as const
        ).map((tab) => {
          const isActive = activeFilter === tab.key;
          return (
            <Pressable
              key={tab.key}
              accessibilityRole="button"
              onPress={() => setActiveFilter(tab.key)}
              style={[
                styles.filterChip,
                isActive && styles.filterChipActive,
              ]}>
              <Text
                style={[
                  styles.filterChipText,
                  isActive && styles.filterChipTextActive,
                ]}>
                {tab.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.filterRow}>
        {/* Baris chip filter horizontal untuk memilih kelas praktikan */}
        {(
          [
            { key: 'semua', label: 'Semua Kelas' },
            { key: 'A', label: 'Kelas A' },
            { key: 'B', label: 'Kelas B' },
          ] as const
        ).map((c) => {
          const isActive = classFilter === c.key;
          return (
            <Pressable
              key={c.key}
              accessibilityRole="button"
              onPress={() => setClassFilter(c.key)}
              style={[styles.filterChip, isActive && styles.filterChipActive]}>
              <Text style={[styles.filterChipText, isActive && styles.filterChipTextActive]}>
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
            accessibilityRole="button"
            onPress={() => setLabFilter('semua')}
            style={[styles.filterChip, labFilter === 'semua' && styles.filterChipActive]}>
            <Text
              style={[
                styles.filterChipText,
                labFilter === 'semua' && styles.filterChipTextActive,
              ]}>
              Semua Lab
            </Text>
          </Pressable>
          {scopedLabs.map((l) => {
            const isActive = labFilter === l.id;
            return (
              <Pressable
                key={l.id}
                accessibilityRole="button"
                onPress={() => setLabFilter(l.id)}
                style={[styles.filterChip, isActive && styles.filterChipActive]}>
                <Text
                  style={[
                    styles.filterChipText,
                    isActive && styles.filterChipTextActive,
                  ]}>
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
      {/* Kontainer utama layar moderasi izin */}
      <Animated.View style={[{ flex: 1 }, pagination.transitionStyle]}>
        <FlatList
          ref={listRef}
          data={pagination.paginatedItems}
          extraData={`${activeFilter}:${classFilter}:${labFilter}:${pagination.page}`}
          initialNumToRender={DEFAULT_PAGE_SIZE}
          maxToRenderPerBatch={DEFAULT_PAGE_SIZE}
          windowSize={5}
          keyExtractor={(item) => item.id}
          onScroll={(e) => notifyHeaderScroll(e.nativeEvent.contentOffset.y)}
          scrollEventThrottle={16}
          renderItem={({ item }) => (
            <LeaveCard
              request={item}
              isProcessing={isProcessing}
              onPressDetail={(target) => setDetailTarget(target)}
              onApprove={(target) => setApproveTarget(target)}
              onReject={(target) => {
                setRejectTarget(target);
                setRejectNotes('');
                setRejectError(null);
              }}
            />
          )}
          ListHeaderComponent={renderHeader()}
          ListFooterComponent={
            <PaginationControls
              page={pagination.page}
              totalPages={pagination.totalPages}
              totalItems={pagination.totalItems}
              startIndex={pagination.startIndex}
              endIndex={pagination.endIndex}
              accentColor="#0D9488"
              itemLabel="pengajuan"
              onPageChange={(next) => pagination.setPageAndScrollTop(next, listRef)}
            />
          }
          contentContainerStyle={styles.listContainer}
          showsVerticalScrollIndicator={false}
          ListEmptyComponent={
            <EmptyState
              title="Tidak Ada Permohonan Izin"
              message={
                activeFilter === 'menunggu'
                  ? 'Semua permohonan izin praktikan telah diverifikasi. Tidak ada antrean pending.'
                  : 'Belum ada data pengajuan izin pada kategori filter ini.'
              }
            />
          }
        />
      </Animated.View>
      {/* Daftar kartu permohonan izin beserta tombol aksi setujui atau tolak */}

      {/* Modal Dialog Konfirmasi Persetujuan */}
      <ConfirmationModal
        visible={Boolean(approveTarget)}
        title="Setujui Izin Praktikum?"
        description={`Anda akan menyetujui permohonan izin dari ${approveTarget?.studentName} (${approveTarget?.studentNim}) untuk sesi ${approveTarget?.sessionName}. Status kehadiran mahasiswa akan otomatis tercatat 'Izin' pada rekap kelas.`}
        confirmText="Ya, Setujui Izin"
        cancelText="Batal"
        confirmVariant="success"
        isLoading={isProcessing}
        onConfirm={handleConfirmApprove}
        onCancel={() => setApproveTarget(null)}
      />
      {/* Modal konfirmasi sebelum menyetujui permohonan izin praktikan */}

      {/* Modal Dialog Konfirmasi Penolakan dengan Input Catatan */}
      <ConfirmationModal
        visible={Boolean(rejectTarget)}
        title="Tolak Izin Praktikum?"
        description={`Berikan catatan evaluasi alasan penolakan izin kepada ${rejectTarget?.studentName}:`}
        confirmText="Tolak Permohonan"
        cancelText="Batal"
        confirmVariant="danger"
        isLoading={isProcessing}
        onConfirm={handleConfirmReject}
        onCancel={() => {
          setRejectTarget(null);
          setRejectError(null);
        }}>
        {/* Modal konfirmasi penolakan izin disertai kolom alasan */}
        <View style={styles.modalInputGroup}>
          {/* Grup input teks alasan penolakan dan pesan validasi */}
          <TextInput
            multiline
            numberOfLines={3}
            value={rejectNotes}
            onChangeText={(txt) => {
              setRejectNotes(txt);
              if (rejectError) setRejectError(null);
            }}
            placeholder="Contoh: Bukti surat keterangan dokter belum valid atau tanggal surat tidak sesuai."
            placeholderTextColor="#94A3B8"
            style={styles.modalTextInput}
          />
          {rejectError ? (
            <Text style={styles.modalErrorText}>{rejectError}</Text>
          ) : null}
        </View>
      </ConfirmationModal>

      {/* Modal Detail Permohonan Izin Asprak (termasuk pratinjau file/gambar lampiran) */}
      <Modal
        visible={Boolean(detailTarget)}
        transparent
        animationType="fade"
        onRequestClose={() => setDetailTarget(null)}>
        <View style={styles.detailModalOverlay}>
          <View style={styles.detailModalCard}>
            <View style={styles.detailModalHeader}>
              <View style={styles.detailModalHeaderLeft}>
                <View style={styles.detailModalBadge}>
                  <Text style={styles.detailModalBadgeText}>DETAIL PERMOHONAN IZIN</Text>
                </View>
                <Text style={styles.detailModalTitle} numberOfLines={2}>
                  {detailTarget?.studentName} ({detailTarget?.studentClass})
                </Text>
                <Text style={styles.detailModalSub}>
                  NIM: {detailTarget?.studentNim} • {detailTarget?.sessionName}
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Tutup detail izin"
                onPress={() => setDetailTarget(null)}
                style={styles.detailModalCloseBtn}
                hitSlop={8}>
                <Text style={styles.detailModalCloseText}>✕</Text>
              </Pressable>
            </View>

            <ScrollView style={styles.detailModalBody} showsVerticalScrollIndicator={false}>
              <View style={styles.detailInfoBox}>
                <Text style={styles.detailSectionLabel}>Status Pengajuan</Text>
                <Text
                  style={[
                    styles.detailStatusValue,
                    detailTarget?.status === 'disetujui'
                      ? { color: '#15803D' }
                      : detailTarget?.status === 'ditolak'
                      ? { color: '#B91C1C' }
                      : { color: '#B45309' },
                  ]}>
                  {detailTarget?.status === 'disetujui'
                    ? 'Izin Disetujui'
                    : detailTarget?.status === 'ditolak'
                    ? 'Izin Ditolak'
                    : 'Menunggu Verifikasi'}
                </Text>
              </View>

              <View style={styles.detailInfoBox}>
                <Text style={styles.detailSectionLabel}>Alasan Tertulis Praktikan</Text>
                <Text style={styles.detailReasonText}>{detailTarget?.alasan}</Text>
                {detailTarget?.lampiranUrl ? (
                  <LeaveAttachmentViewer
                    url={detailTarget.lampiranUrl}
                    fileName={detailTarget.lampiranName}
                    mimeType={detailTarget.lampiranMimeType}
                    sizeBytes={detailTarget.lampiranSizeBytes}
                    accentColor="#0D9488"
                  />
                ) : null}
              </View>

              {detailTarget?.aiClassification ? (
                <View style={styles.detailAiBox}>
                  <View style={styles.detailAiHeader}>
                    <Text style={styles.detailAiTitle}>Rekomendasi AI (Model EDOM)</Text>
                    <AICategoryBadge
                      category={detailTarget.aiClassification.category}
                      confidence={detailTarget.aiClassification.confidence}
                      size="small"
                    />
                  </View>
                  {detailTarget.aiClassification.rawSummary ? (
                    <Text style={styles.detailAiSummary}>
                      {detailTarget.aiClassification.rawSummary}
                    </Text>
                  ) : null}
                </View>
              ) : null}

              {detailTarget && detailTarget.status !== 'menunggu' ? (
                <View
                  style={[
                    styles.detailDecisionBox,
                    detailTarget.status === 'disetujui'
                      ? styles.detailDecisionApproved
                      : styles.detailDecisionRejected,
                  ]}>
                  <Text
                    style={[
                      styles.detailDecisionTitle,
                      detailTarget.status === 'disetujui'
                        ? { color: '#15803D' }
                        : { color: '#B91C1C' },
                    ]}>
                    Keputusan Asprak: {detailTarget.status === 'disetujui' ? 'DISETUJUI' : 'DITOLAK'}
                  </Text>
                  {detailTarget.reviewerName ? (
                    <Text style={styles.detailDecisionSub}>
                      Oleh: {detailTarget.reviewerName}
                    </Text>
                  ) : null}
                  {detailTarget.reviewNotes ? (
                    <Text style={styles.detailDecisionNotes}>
                      Catatan: {`"${detailTarget.reviewNotes}"`}
                    </Text>
                  ) : null}
                </View>
              ) : null}
            </ScrollView>

            <View style={styles.detailModalFooter}>
              {detailTarget?.status === 'menunggu' ? (
                <>
                  <Pressable
                    accessibilityRole="button"
                    disabled={isProcessing}
                    onPress={() => {
                      const target = detailTarget;
                      setDetailTarget(null);
                      setRejectTarget(target);
                      setRejectNotes('');
                      setRejectError(null);
                    }}
                    style={({ pressed }) => [
                      styles.detailRejectBtn,
                      pressed && styles.pressed,
                    ]}>
                    <Text style={styles.detailActionText}>Tolak</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    disabled={isProcessing}
                    onPress={() => {
                      const target = detailTarget;
                      setDetailTarget(null);
                      setApproveTarget(target);
                    }}
                    style={({ pressed }) => [
                      styles.detailApproveBtn,
                      pressed && styles.pressed,
                    ]}>
                    <Text style={styles.detailActionText}>Setujui</Text>
                  </Pressable>
                </>
              ) : null}
              <Pressable
                accessibilityRole="button"
                onPress={() => setDetailTarget(null)}
                style={({ pressed }) => [styles.detailCloseFooterBtn, pressed && styles.pressed]}>
                <Text style={styles.detailCloseFooterText}>Tutup</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  // Definisi gaya visual untuk layar moderasi izin praktikum
  container: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  listContainer: {
    width: '100%',
    maxWidth: 960,
    alignSelf: 'center',
    paddingHorizontal: Platform.OS === 'web' ? 20 : 14,
    paddingTop: 16,
    paddingBottom: 90,
    gap: 14,
  },
  header: {
    marginBottom: 8,
    gap: 14,
  },
  breadcrumbPill: {
    alignSelf: 'flex-start',
    backgroundColor: '#F0FDFA',
    borderWidth: 1,
    borderColor: '#99F6E4',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 20,
  },
  breadcrumbText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#0D9488',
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
    fontSize: 13,
    lineHeight: 20,
    color: '#64748B',
  },
  hitlBanner: {
    flexDirection: 'row',
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    padding: 14,
    gap: 12,
    alignItems: 'flex-start',
  },
  hitlIconCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#0D9488',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  hitlIconText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '900',
  },
  hitlTextWrap: {
    flex: 1,
    gap: 2,
  },
  hitlTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: '#0F172A',
  },
  hitlDesc: {
    fontSize: 12,
    lineHeight: 18,
    color: '#475569',
  },
  metricsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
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
  metricCardPending: {
    borderColor: '#FDE68A',
    backgroundColor: '#FFFBEB',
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
  filterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 4,
    paddingVertical: 2,
    paddingRight: 12,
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
    color: '#475569',
  },
  filterChipTextActive: {
    color: '#FFFFFF',
  },
  modalInputGroup: {
    gap: 6,
    marginVertical: 4,
  },
  modalTextInput: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    padding: 12,
    fontSize: 13,
    color: '#0F172A',
    minHeight: 70,
    textAlignVertical: 'top',
  },
  modalErrorText: {
    fontSize: 11,
    color: '#DC2626',
    fontWeight: '600',
  },
  detailModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  detailModalCard: {
    width: '100%',
    maxWidth: 500,
    maxHeight: '88%',
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 20,
  },
  detailModalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    paddingBottom: 12,
    marginBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    gap: 10,
  },
  detailModalHeaderLeft: {
    flex: 1,
    gap: 4,
  },
  detailModalBadge: {
    alignSelf: 'flex-start',
    backgroundColor: '#F0FDFA',
    borderWidth: 1,
    borderColor: '#99F6E4',
    borderRadius: 16,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  detailModalBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#0D9488',
    letterSpacing: 0.4,
  },
  detailModalTitle: {
    fontSize: 16.5,
    fontWeight: '800',
    color: '#0F172A',
  },
  detailModalSub: {
    fontSize: 12,
    color: '#64748B',
  },
  detailModalCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailModalCloseText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#64748B',
  },
  detailModalBody: {
    marginBottom: 14,
  },
  detailInfoBox: {
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 12,
    marginBottom: 10,
    gap: 4,
  },
  detailSectionLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#475569',
  },
  detailStatusValue: {
    fontSize: 13.5,
    fontWeight: '800',
  },
  detailReasonText: {
    fontSize: 13,
    color: '#0F172A',
    lineHeight: 20,
  },
  detailAiBox: {
    backgroundColor: '#F0FDFA',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#99F6E4',
    padding: 12,
    marginBottom: 10,
    gap: 6,
  },
  detailAiHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  detailAiTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: '#0F766E',
  },
  detailAiSummary: {
    fontSize: 12,
    color: '#134E4A',
    lineHeight: 18,
  },
  detailDecisionBox: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
    gap: 3,
  },
  detailDecisionApproved: {
    backgroundColor: '#F0FDF4',
    borderColor: '#BBF7D0',
  },
  detailDecisionRejected: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
  },
  detailDecisionTitle: {
    fontSize: 12,
    fontWeight: '800',
  },
  detailDecisionSub: {
    fontSize: 11.5,
    color: '#64748B',
  },
  detailDecisionNotes: {
    fontSize: 12,
    color: '#334155',
    fontStyle: 'italic',
    marginTop: 2,
  },
  detailModalFooter: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  detailRejectBtn: {
    backgroundColor: '#DC2626',
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 14,
    alignItems: 'center',
  },
  detailApproveBtn: {
    backgroundColor: '#0D9488',
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 14,
    alignItems: 'center',
  },
  detailActionText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  detailCloseFooterBtn: {
    backgroundColor: '#0F172A',
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 18,
    alignItems: 'center',
  },
  detailCloseFooterText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.85,
  },
});
