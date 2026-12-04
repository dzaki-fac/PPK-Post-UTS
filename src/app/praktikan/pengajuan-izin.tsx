import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { notifyHeaderScroll } from '@/utils/header-scroll';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
// Mengimpor navigasi Expo Router, hook React, utilitas scroll header, dan komponen UI React Native.

import { AICategoryBadge } from '@/components/ai-category-badge';
import { useAuth } from '@/context/auth-context';
import { usePraktikum } from '@/context/praktikum-context';
import { AIAnalysisResult, analyzeLeaveReason } from '@/services/ai-service';
import {
  PickedLeaveAttachment,
  formatAttachmentSize,
  getAttachmentTypeLabel,
  isImageAttachment,
  pickLeaveAttachmentFile,
  uploadLeaveAttachment,
} from '@/services/attachment-service';
import { checkStudentSessionAttendanceExists } from '@/services/attendance-service';
import {
  LeaveStatus,
  createLeaveRequest,
  getExistingLeaveRequestStatus,
} from '@/services/leave-service';
import { subscribeSessions } from '@/services/session-service';
import { SessionDocument } from '@/types/praktikum';
// Mengimpor komponen badge AI, context autentikasi & praktikum, layanan AI/presensi/izin/sesi, serta tipe sesi.

export default function PengajuanIzinScreen() {
  // Komponen layar formulir pengajuan izin ketidakhadiran praktikum untuk praktikan.
  const params = useLocalSearchParams<{ sessionId?: string }>();
  // Membaca parameter URL sessionId jika layar dibuka langsung dari detail sesi.
  const { user, userDoc } = useAuth();
  // Mengambil data akun autentikasi dan dokumen profil pengguna dari context auth.
  const { currentPraktikan, sesiList: dummySesiList } = usePraktikum();
  // Mengambil data praktikan fallback dan daftar sesi dummy dari context praktikum.
  const [firestoreSessions, setFirestoreSessions] = useState<SessionDocument[]>([]);
  // State untuk menyimpan daftar sesi praktikum real-time dari Firestore.
  const [sessionsLoaded, setSessionsLoaded] = useState(false);
  // State penanda apakah pemuatan awal sesi dari Firestore sudah selesai.

  useEffect(() => {
    // Efek untuk berlangganan pembaruan daftar sesi praktikum secara real-time.
    const unsub = subscribeSessions(
      (items) => {
        setFirestoreSessions(items);
        // Menyimpan daftar sesi terbaru yang diterima dari Firestore.
        setSessionsLoaded(true);
        // Menandai bahwa data sesi sudah berhasil dimuat.
      },
      () => {
        setSessionsLoaded(true);
        // Tetap menandai selesai muat meski terjadi kesalahan listener.
      }
    );
    // Membuka listener Firestore untuk koleksi sesi praktikum.
    return () => unsub();
    // Menghentikan listener sesi saat komponen dilepas (unmount).
  }, []);

  const sesiList = user || sessionsLoaded ? firestoreSessions : dummySesiList;
  // Memilih sumber data sesi dari Firestore jika sudah login/dimuat, atau fallback ke data dummy.
  const currentStudent = useMemo(() => {
    // Menghitung profil praktikan aktif secara ter-memoize dari userDoc, user auth, atau data fallback.
    if (userDoc) {
      return {
        id: userDoc.uid,
        nama: userDoc.nama,
        nim: userDoc.nim || '24060122130000',
        kelas: (userDoc.kelas || 'A') as 'A' | 'B',
      };
      // Mengembalikan identitas praktikan lengkap berdasarkan dokumen profil Firestore.
    }
    if (user) {
      return {
        id: user.uid,
        nama: user.displayName || user.email?.split('@')[0] || 'Mahasiswa',
        nim: '24060122130000',
        kelas: 'A' as const,
      };
      // Menggunakan data dasar dari objek Firebase Auth jika dokumen profil belum tersedia.
    }
    return currentPraktikan;
    // Fallback ke data praktikan default dari context lokal.
  }, [userDoc, user, currentPraktikan]);

  // State Form
  const [selectedSessionId, setSelectedSessionId] = useState<string>(
    params.sessionId || ''
  );
  // State untuk menyimpan ID sesi praktikum yang dipilih pada formulir.
  const [alasan, setAlasan] = useState<string>('');
  // State untuk menyimpan teks alasan ketidakhadiran yang diketik praktikan.
  const [pickedFile, setPickedFile] = useState<PickedLeaveAttachment | null>(null);
  // State untuk menyimpan berkas atau gambar lampiran yang dipilih dari perangkat.
  const [pickingFile, setPickingFile] = useState<boolean>(false);
  // State penanda pemilih file perangkat sedang dibuka.
  const [submitStatusLabel, setSubmitStatusLabel] = useState<string | null>(null);
  // State label progres saat mengunggah berkas dan mengirim pengajuan izin.

  // Sinkronkan parameter sesi jika diarahkan dari detail sesi praktikum tanpa cascading render
  const [prevParamSessionId, setPrevParamSessionId] = useState(params.sessionId);
  // State untuk melacak perubahan nilai params.sessionId sebelumnya.
  if (params.sessionId !== prevParamSessionId) {
    setPrevParamSessionId(params.sessionId);
    // Memperbarui nilai parameter sesi terakhir yang tercatat.
    if (params.sessionId) {
      setSelectedSessionId(params.sessionId);
      // Menyelaraskan sesi terpilih dengan parameter sessionId baru dari navigasi.
    }
  }

  // State Analisis AI Real-Time
  const [aiResult, setAiResult] = useState<AIAnalysisResult | null>(null);
  // State untuk menyimpan hasil klasifikasi, sentimen, dan ringkasan AI.
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  // State penanda proses analisis alasan oleh model AI sedang berjalan.

  // State Status Pengajuan & Validasi Kehadiran
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  // State penanda proses pengiriman pengajuan izin ke Firestore sedang berlangsung.
  const [isDuplicate, setIsDuplicate] = useState<boolean>(false);
  // State penanda apakah praktikan sudah pernah mengajukan izin untuk sesi terpilih.
  const [existingLeaveStatus, setExistingLeaveStatus] = useState<LeaveStatus | null>(null);
  // Status pengajuan izin yang sudah ada untuk menyesuaikan pesan informasi pada kartu peringatan.
  const [isAlreadyAttended, setIsAlreadyAttended] = useState<boolean>(false);
  // State penanda apakah praktikan sudah tercatat hadir pada sesi terpilih.
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  // State untuk menyimpan pesan galat jika pengiriman pengajuan gagal.

  // State Modal Sukses & Dropdown Sesi
  const [showSuccessModal, setShowSuccessModal] = useState<boolean>(false);
  // State untuk mengatur visibilitas modal konfirmasi keberhasilan pengiriman izin.
  const [sessionDropdownOpen, setSessionDropdownOpen] = useState<boolean>(false);
  // State untuk mengatur buka/tutup menu dropdown pilihan sesi praktikum.

  // Sesi yang relevan hanya untuk lab terdaftar dan kelas praktikan (tanpa fallback lintas lab)
  const studentLabId = userDoc?.labId?.trim() || '';
  // Mengambil ID laboratorium terdaftar milik praktikan dan menghapus spasi berlebih.
  const availableSessions = useMemo(() => {
    // Menyaring daftar sesi agar hanya menampilkan sesi sesuai lab dan kelas praktikan.
    if (!currentStudent) return [];
    // Mengembalikan array kosong jika data praktikan tidak tersedia.
    if (user && !studentLabId) return [];
    // Mencegah tampilan sesi lintas lab jika pengguna login belum memiliki labId.
    const kodeKelas = currentStudent.kelas.replace(/[^A-Za-z]/g, '').slice(-1).toUpperCase();
    // Mengekstrak huruf kode kelas praktikan (misalnya A atau B) untuk pencocokan.
    return sesiList.filter((s) => {
      const sessionLabId = 'labId' in s && s.labId ? String(s.labId).trim() : '';
      // Mengambil ID lab milik sesi praktikum saat ini.
      if (studentLabId && sessionLabId !== studentLabId) {
        return false;
        // Menyaring keluar sesi yang berasal dari laboratorium berbeda.
      }
      const sessionClass = s.kelas.replace(/[^A-Za-z]/g, '').slice(-1).toUpperCase();
      // Mengekstrak kode huruf kelas dari sesi praktikum.
      if (kodeKelas && sessionClass && sessionClass !== kodeKelas) {
        return false;
        // Menyaring keluar sesi yang bukan milik kelas praktikan.
      }
      return true;
      // Menyertakan sesi yang cocok dengan lab dan kelas praktikan.
    });
  }, [sesiList, currentStudent, studentLabId, user]);

  // ID sesi aktif (pastikan tetap berada di dalam daftar sesi lab & kelas praktikan)
  const validSelectedSessionId =
    selectedSessionId && availableSessions.some((s) => s.id === selectedSessionId)
      ? selectedSessionId
      : '';
  // Memvalidasi bahwa ID sesi terpilih benar-benar ada di dalam daftar sesi yang tersedia.
  const activeSessionId =
    validSelectedSessionId || (availableSessions.length > 0 ? availableSessions[0].id : '');
  // Menentukan ID sesi aktif, fallback ke sesi pertama yang tersedia jika belum ada pilihan valid.

  const checkKey =
    activeSessionId && currentStudent ? `${activeSessionId}:${currentStudent.id}` : '';
  const [prevCheckKey, setPrevCheckKey] = useState(checkKey);
  if (checkKey !== prevCheckKey) {
    setPrevCheckKey(checkKey);
    setIsDuplicate(false);
    setExistingLeaveStatus(null);
    setIsAlreadyAttended(false);
  }

  // Cek duplikasi izin dan riwayat presensi saat sesi berubah
  useEffect(() => {
    // Efek asinkron untuk memeriksa duplikasi izin dan status kehadiran pada sesi aktif.
    if (!activeSessionId || !currentStudent) return;
    // Menghentikan pengecekan jika sesi aktif atau profil praktikan belum tersedia.

    let isMounted = true;
    // Penanda siklus hidup komponen untuk mencegah pembaruan state setelah unmount.

    (async () => {
      try {
        const [leaveStatus, attended] = await Promise.all([
          getExistingLeaveRequestStatus(activeSessionId, currentStudent.id),
          checkStudentSessionAttendanceExists(activeSessionId, currentStudent.id),
        ]);
        // Memeriksa secara paralel apakah izin sudah pernah diajukan dan apakah presensi hadir/terlambat sudah tercatat.
        if (isMounted) {
          const hasLeave = leaveStatus !== null;
          setIsDuplicate(hasLeave);
          setExistingLeaveStatus(leaveStatus);
          // Izin yang disetujui tidak dianggap sebagai kehadiran presensi.
          setIsAlreadyAttended(!hasLeave && attended);
        }
      } catch {
        if (isMounted) {
          setIsDuplicate(false);
          setExistingLeaveStatus(null);
          setIsAlreadyAttended(false);
        }
      }
    })();

    return () => {
      isMounted = false;
      // Menonaktifkan pembaruan state saat efek dibersihkan.
    };
  }, [activeSessionId, currentStudent]);

  // Inferensi AI on-device saat teks alasan berubah
  useEffect(() => {
    // Efek dengan debounce untuk menganalisis teks alasan izin menggunakan AI secara real-time.
    const text = alasan.trim();
    // Menghapus spasi di awal dan akhir teks alasan sebelum dianalisis.
    let isMounted = true;
    // Penanda agar hasil analisis tidak diterapkan jika komponen sudah unmount.

    const timer = setTimeout(async () => {
      if (text.length >= 5) {
        setIsAnalyzing(true);
        // Mengaktifkan indikator proses analisis AI.
        try {
          const result = await analyzeLeaveReason(text);
          // Menjalankan inferensi klasifikasi kategori dan sentimen pada teks alasan.
          if (isMounted) {
            setAiResult(result);
            // Menyimpan hasil analisis AI untuk ditampilkan pada pratinjau.
            setIsAnalyzing(false);
            // Mematikan indikator proses analisis AI.
          }
        } catch {
          if (isMounted) {
            setIsAnalyzing(false);
            // Mematikan indikator analisis jika terjadi kegagalan inferensi.
          }
        }
      } else {
        if (isMounted) {
          setAiResult(null);
          // Menghapus hasil analisis jika panjang teks alasan kurang dari 5 karakter.
          setIsAnalyzing(false);
          // Memastikan indikator analisis dalam keadaan mati.
        }
      }
    }, 150); // Debounce halus, eksekusi < 20ms
    // Menunda eksekusi analisis selama 150 ms agar tidak berjalan di setiap ketukan tombol.

    return () => {
      isMounted = false;
      // Mencegah pembaruan state dari promise yang masih tertunda.
      clearTimeout(timer);
      // Membatalkan timer debounce sebelumnya saat teks alasan berubah.
    };
  }, [alasan]);

  const selectedSession = useMemo(
    () => availableSessions.find((s) => s.id === activeSessionId),
    [availableSessions, activeSessionId]
  );
  // Mencari objek detail sesi praktikum yang sesuai dengan activeSessionId.

  const isFormValid =
    alasan.trim().length >= 10 &&
    Boolean(selectedSession) &&
    !isDuplicate &&
    !isAlreadyAttended &&
    !isSubmitting;
  // Memvalidasi seluruh syarat formulir agar tombol kirim hanya aktif jika data valid dan tidak duplikat.

  const handlePickFile = async () => {
    if (pickingFile || isSubmitting) return;
    setErrorMessage(null);
    setPickingFile(true);
    try {
      const selected = await pickLeaveAttachmentFile();
      if (selected) {
        setPickedFile(selected);
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal memilih file dari perangkat.'
      );
    } finally {
      setPickingFile(false);
    }
  };

  const handleSubmit = async () => {
    // Handler asinkron untuk mengunggah berkas lampiran lalu menyimpan pengajuan izin ke Cloud Firestore.
    if (!isFormValid || !currentStudent || !selectedSession) return;
    // Mencegah pengiriman jika formulir belum valid atau data sesi/praktikan kosong.

    setErrorMessage(null);
    // Menghapus pesan galat sebelumnya sebelum memulai pengiriman.
    setIsSubmitting(true);
    // Mengaktifkan state loading pada tombol kirim.

    try {
      let uploadedAttachment: Awaited<ReturnType<typeof uploadLeaveAttachment>> | undefined;
      if (pickedFile) {
        setSubmitStatusLabel('Mengunggah berkas...');
        uploadedAttachment = await uploadLeaveAttachment(pickedFile);
      }

      setSubmitStatusLabel('Menyimpan pengajuan...');
      await createLeaveRequest({
        sessionId: selectedSession.id,
        sessionName: `${selectedSession.praktikum} - ${selectedSession.materi}`,
        studentId: currentStudent.id,
        studentName: currentStudent.nama,
        studentNim: currentStudent.nim,
        studentClass: currentStudent.kelas,
        studentLabId: studentLabId || undefined,
        alasan: alasan.trim(),
        lampiranId: uploadedAttachment?.attachmentId,
        lampiranUrl: uploadedAttachment?.url,
        lampiranName: uploadedAttachment?.fileName,
        lampiranMimeType: uploadedAttachment?.mimeType,
        lampiranSizeBytes: uploadedAttachment?.sizeBytes,
      });
      // Menyimpan pengajuan izin beserta metadata praktikan, sesi, alasan, dan berkas ke Firestore.

      setPickedFile(null);
      setAlasan('');
      setSubmitStatusLabel(null);
      setIsSubmitting(false);
      // Mematikan state loading setelah penyimpanan berhasil.
      setShowSuccessModal(true);
      // Menampilkan modal konfirmasi bahwa pengajuan izin berhasil dikirim.
    } catch (err: unknown) {
      setSubmitStatusLabel(null);
      setIsSubmitting(false);
      // Mematikan state loading saat terjadi kegagalan pengiriman.
      const msg = err instanceof Error ? err.message : 'Gagal mengirim pengajuan izin.';
      // Mengambil pesan galat dari objek Error atau menggunakan pesan default.
      setErrorMessage(msg);
      // Menampilkan pesan galat kepada pengguna di formulir.
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={styles.keyboardContainer}>
      {/* Pembungkus utama yang menghindari keyboard menutupi kolom input pada iOS. */}
      <ScrollView
        style={styles.screen}
        contentContainerStyle={styles.scrollContent}
        onScroll={(e) => notifyHeaderScroll(e.nativeEvent.contentOffset.y)}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}>
        {/* Kontainer gulir halaman yang sekaligus melaporkan posisi scroll ke header navigasi. */}
        <View style={styles.container}>
          {/* Kontainer responsif pemusat konten halaman pengajuan izin. */}
          {/* Header Layar */}
          <View style={styles.header}>
            {/* Bagian judul utama layar pengajuan izin. */}
            <Text style={styles.title}>Pengajuan Izin Praktikum</Text>
          </View>

          {/* 3. Kartu Identitas Praktikan */}
          <View style={styles.identityCard}>
            {/* Kartu ringkasan identitas praktikan (avatar inisial, nama, kelas, dan NIM). */}
            <View style={styles.avatarCircle}>
              <Text style={styles.avatarText}>
                {currentStudent?.nama?.charAt(0).toUpperCase() || 'M'}
              </Text>
            </View>
            <View style={styles.identityMeta}>
              <View style={styles.identityNameRow}>
                <Text style={styles.identityName}>{currentStudent?.nama || '-'}</Text>
                <View style={styles.classChip}>
                  <Text style={styles.classText}>Kelas {currentStudent?.kelas || '-'}</Text>
                </View>
              </View>
              <Text style={styles.identityNim}>NIM: {currentStudent?.nim || '-'}</Text>
            </View>
          </View>

          {/* 4. Formulir Masukan */}
          <View style={styles.formCard}>
            {/* Kartu utama formulir pengajuan izin meliputi pilihan sesi, alasan, pratinjau AI, lampiran, dan tombol kirim. */}
            {/* Pilihan Sesi Praktikum: Langsung ke sesi terkait jika dibuka dari detail sesi */}
            {params.sessionId && selectedSession ? (
              <View style={styles.inputGroup}>
                {/* Tampilan kartu sesi terkunci ketika pengguna datang langsung dari halaman detail sesi. */}
                <View style={styles.labelRow}>
                  <Text style={styles.inputLabel}>
                    Sesi Praktikum <Text style={styles.required}>*</Text>
                  </Text>
                  <View style={styles.directTargetBadge}>
                    <Text style={styles.directTargetBadgeText}>Sesi Terpilih</Text>
                  </View>
                </View>

                <View style={[styles.sessionOption, styles.sessionOptionSelected]}>
                  <View style={styles.sessionOptionHeader}>
                    <Text
                      style={[
                        styles.sessionOptionTitle,
                        styles.sessionOptionTitleSelected,
                      ]}>
                      {selectedSession.praktikum} ({selectedSession.kelas})
                    </Text>
                    <View style={[styles.radioDot, styles.radioDotSelected]} />
                  </View>
                  <Text style={styles.sessionOptionMateri}>
                    {selectedSession.materi}
                  </Text>
                  <Text style={styles.sessionOptionSchedule}>
                    {selectedSession.tanggal} • {selectedSession.waktuMulai} -{' '}
                    {selectedSession.waktuSelesai} WIB
                  </Text>
                  {selectedSession.ruang ? (
                    <Text style={styles.sessionOptionRoom}>
                      Ruang: {selectedSession.ruang}
                    </Text>
                  ) : null}
                </View>
              </View>
            ) : (
              <View style={styles.inputGroup}>
                {/* Dropdown interaktif untuk memilih sesi praktikum yang tersedia bagi praktikan. */}
                <View style={styles.labelRow}>
                  <Text style={styles.inputLabel}>
                    Pilih Sesi Praktikum <Text style={styles.required}>*</Text>
                  </Text>
                </View>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Pilih sesi praktikum"
                  onPress={() => setSessionDropdownOpen((prev) => !prev)}
                  style={({ pressed }) => [
                    styles.dropdownTrigger,
                    sessionDropdownOpen && styles.dropdownTriggerActive,
                    pressed && styles.pressed,
                  ]}>
                  <View style={styles.dropdownTriggerTextWrap}>
                    <Text style={styles.dropdownTriggerTitle}>
                      {selectedSession
                        ? selectedSession.praktikum
                        : availableSessions.length === 0
                        ? 'Belum ada sesi tersedia'
                        : 'Pilih sesi praktikum'}
                    </Text>
                    {selectedSession ? (
                      <Text style={styles.dropdownTriggerSub}>
                        {selectedSession.tanggal} • {selectedSession.waktuMulai} -{' '}
                        {selectedSession.waktuSelesai} WIB
                      </Text>
                    ) : null}
                  </View>
                  <View style={styles.dropdownTriggerRight}>
                    {selectedSession ? (
                      <View style={styles.sessionKelasChip}>
                        <Text style={styles.sessionKelasText}>{selectedSession.kelas}</Text>
                      </View>
                    ) : null}
                    <Text style={styles.dropdownChevron}>
                      {sessionDropdownOpen ? '▲' : '▼'}
                    </Text>
                  </View>
                </Pressable>

                {sessionDropdownOpen && availableSessions.length > 0 ? (
                  <View style={styles.dropdownMenu}>
                    {/* Daftar opsi sesi praktikum yang dapat digulir saat dropdown dibuka. */}
                    <ScrollView
                      nestedScrollEnabled
                      showsVerticalScrollIndicator
                      style={styles.dropdownScroll}>
                      {availableSessions.map((sesi, index) => {
                        const isSelected = sesi.id === activeSessionId;
                        // Menandai opsi sesi yang sedang terpilih.
                        return (
                          <Pressable
                            key={sesi.id}
                            accessibilityRole="button"
                            onPress={() => {
                              setSelectedSessionId(sesi.id);
                              setSessionDropdownOpen(false);
                            }}
                            style={({ pressed }) => [
                              styles.dropdownItem,
                              index > 0 && styles.dropdownItemBorder,
                              isSelected && styles.dropdownItemSelected,
                              pressed && styles.pressed,
                            ]}>
                            <View style={styles.dropdownItemTextWrap}>
                              <Text
                                style={[
                                  styles.dropdownItemTitle,
                                  isSelected && styles.dropdownItemTitleSelected,
                                ]}>
                                {sesi.praktikum}
                              </Text>
                              <Text style={styles.dropdownItemSub}>
                                {sesi.tanggal} • {sesi.waktuMulai} - {sesi.waktuSelesai} WIB
                              </Text>
                            </View>
                            <View style={styles.dropdownItemRight}>
                              <View style={styles.sessionKelasChip}>
                                <Text style={styles.sessionKelasText}>{sesi.kelas}</Text>
                              </View>
                              {isSelected ? (
                                <Text style={styles.dropdownCheck}>✓</Text>
                              ) : null}
                            </View>
                            {isSelected ? (
                              <Text style={styles.dropdownCheck}>✓</Text>
                            ) : null}
                          </Pressable>
                        );
                      })}
                    </ScrollView>
                  </View>
                ) : null}
              </View>
            )}

            {/* Peringatan jika sudah pernah mengajukan izin (atau sudah hadir/terlambat) */}
            {isDuplicate ? (
              <View style={styles.warningBox}>
                {/* Kotak peringatan bahwa izin untuk sesi ini sudah pernah diajukan. */}
                <Text style={styles.warningTitle}>Pengajuan Sudah Pernah Dilakukan</Text>
                <Text style={styles.warningText}>
                  {existingLeaveStatus === 'disetujui'
                    ? 'Izin Anda untuk sesi ini sudah disetujui. Detailnya bisa dilihat di tab Riwayat.'
                    : existingLeaveStatus === 'menunggu'
                    ? 'Izin untuk sesi ini sedang diperiksa asisten. Cek statusnya di tab Riwayat.'
                    : 'Anda sudah pernah mengajukan izin untuk sesi ini. Cek statusnya di tab Riwayat.'}
                </Text>
              </View>
            ) : isAlreadyAttended ? (
              <View style={[styles.warningBox, { backgroundColor: '#FEF2F2', borderColor: '#FCA5A5' }]}>
                {/* Kotak peringatan bahwa praktikan sudah tercatat hadir sehingga tidak bisa mengajukan izin. */}
                <Text style={[styles.warningTitle, { color: '#B91C1C' }]}>Sudah Tercatat Hadir</Text>
                <Text style={[styles.warningText, { color: '#991B1B' }]}>
                  Presensi Anda di sesi ini sudah tercatat hadir, jadi tidak perlu mengajukan izin lagi.
                </Text>
              </View>
            ) : null}

            {/* Input Alasan */}
            <View style={styles.inputGroup}>
              {/* Kolom input teks multiline untuk menuliskan alasan ketidakhadiran minimal 10 karakter. */}
              <View style={styles.labelRow}>
                <Text style={styles.inputLabel}>
                  Alasan Tidak Hadir <Text style={styles.required}>*</Text>
                </Text>
                <Text
                  style={[
                    styles.counterText,
                    alasan.trim().length >= 10 && styles.counterTextValid,
                  ]}>
                  {alasan.trim().length}/10 karakter min
                </Text>
              </View>
              <TextInput
                multiline
                numberOfLines={4}
                value={alasan}
                onChangeText={setAlasan}
                placeholder="Contoh: Tidak bisa ikut praktikum karena sakit demam dan perlu istirahat."
                placeholderTextColor="#94A3B8"
                style={styles.textArea}
              />
            </View>

            {/* Live Preview Analisis AI On-Device */}
            <View style={styles.aiPreviewBox}>
              {/* Kotak pratinjau hasil klasifikasi kategori, ringkasan, dan sentimen dari analisis AI. */}
              <View style={styles.aiPreviewHeader}>
                <Text style={styles.aiPreviewTitle}>Pratinjau Klasifikasi AI</Text>
                {isAnalyzing ? (
                  <View style={styles.analyzingRow}>
                    <ActivityIndicator size="small" color="#EA580C" />
                    <Text style={styles.analyzingText}>Menganalisis...</Text>
                  </View>
                ) : aiResult ? (
                  <AICategoryBadge
                    category={aiResult.kategori}
                    confidence={aiResult.confidence}
                    size="small"
                  />
                ) : (
                  <Text style={styles.aiPreviewHint}>Ketik minimal 5 karakter</Text>
                )}
              </View>

              {aiResult ? (
                <View style={styles.aiResultContent}>
                  <Text style={styles.aiSummaryText}>{aiResult.ringkasan}</Text>
                  <View style={styles.aiMetaInfo}>
                    <Text style={styles.aiMetaItem}>
                      Sentimen: <Text style={styles.bold}>{aiResult.sentimen}</Text>
                    </Text>
                  </View>
                </View>
              ) : null}
            </View>

            {/* Input Unggah Berkas / Gambar Bukti (Opsional) */}
            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>
                Lampiran Bukti <Text style={styles.optional}>(Opsional)</Text>
              </Text>

              {!pickedFile ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Pilih file atau gambar pendukung"
                  disabled={pickingFile || isSubmitting}
                  onPress={handlePickFile}
                  style={({ pressed }) => [
                    styles.uploadDropzone,
                    pressed && styles.pressed,
                  ]}>
                  {pickingFile ? (
                    <ActivityIndicator size="small" color="#EA580C" />
                  ) : (
                    <>
                      <Text style={styles.uploadDropzoneTitle}>
                        Pilih File atau Gambar
                      </Text>
                      <Text style={styles.uploadDropzoneSub}>
                        PDF, JPG, PNG, atau dokumen lain (maks. 2,5 MB)
                      </Text>
                    </>
                  )}
                </Pressable>
              ) : (
                <View style={styles.pickedFileCard}>
                  {isImageAttachment(pickedFile.mimeType, pickedFile.fileName) ? (
                    <Image
                      source={{ uri: pickedFile.uri }}
                      style={styles.pickedPreviewImage}
                      contentFit="cover"
                    />
                  ) : null}

                  <View style={styles.pickedFileMetaRow}>
                    <View style={styles.pickedTypeBadge}>
                      <Text style={styles.pickedTypeBadgeText}>
                        {getAttachmentTypeLabel(pickedFile.mimeType, pickedFile.fileName)}
                      </Text>
                    </View>
                    <View style={styles.pickedFileTextWrap}>
                      <Text style={styles.pickedFileName} numberOfLines={1}>
                        {pickedFile.fileName}
                      </Text>
                      {pickedFile.sizeBytes > 0 ? (
                        <Text style={styles.pickedFileSize}>
                          {formatAttachmentSize(pickedFile.sizeBytes)}
                        </Text>
                      ) : null}
                    </View>
                  </View>

                  <View style={styles.pickedActionsRow}>
                    <Pressable
                      accessibilityRole="button"
                      disabled={pickingFile || isSubmitting}
                      onPress={handlePickFile}
                      style={({ pressed }) => [
                        styles.pickedSecondaryBtn,
                        pressed && styles.pressed,
                      ]}>
                      <Text style={styles.pickedSecondaryBtnText}>Ganti File</Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      disabled={pickingFile || isSubmitting}
                      onPress={() => setPickedFile(null)}
                      style={({ pressed }) => [
                        styles.pickedRemoveBtn,
                        pressed && styles.pressed,
                      ]}>
                      <Text style={styles.pickedRemoveBtnText}>Hapus</Text>
                    </Pressable>
                  </View>
                </View>
              )}
            </View>

            {errorMessage ? (
              <View style={styles.errorBox}>
                {/* Kotak pesan galat saat proses pengiriman formulir gagal. */}
                <Text style={styles.errorText}>{errorMessage}</Text>
              </View>
            ) : null}

            {/* Tombol Kirim Pengajuan */}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Kirim Pengajuan Izin"
              disabled={!isFormValid}
              onPress={handleSubmit}
              style={({ pressed }) => [
                styles.submitButton,
                !isFormValid && styles.submitButtonDisabled,
                pressed && isFormValid && styles.pressed,
              ]}>
              {/* Tombol aksi utama untuk mengirimkan formulir pengajuan izin. */}
              {isSubmitting ? (
                <View style={styles.submitLoadingRow}>
                  <ActivityIndicator size="small" color="#FFFFFF" />
                  {submitStatusLabel ? (
                    <Text style={styles.submitButtonText}>{submitStatusLabel}</Text>
                  ) : null}
                </View>
              ) : (
                <Text style={styles.submitButtonText}>Kirim Pengajuan Izin</Text>
              )}
            </Pressable>
          </View>
        </View>
      </ScrollView>

      {/* Modal Dialog Konfirmasi Sukses */}
      <Modal visible={showSuccessModal} transparent animationType="fade">
        {/* Modal konfirmasi yang tampil setelah pengajuan izin berhasil disimpan ke Firestore. */}
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalIconCircle}>
              <Text style={styles.modalIconText}>✓</Text>
            </View>
            <Text style={styles.modalTitle}>Pengajuan Izin Terkirim</Text>
            <Text style={styles.modalMessage}>
              Pengajuan izin Anda sudah dikirim dan saat ini berstatus{' '}
              <Text style={styles.bold}>Menunggu Verifikasi</Text>.
            </Text>

            {aiResult ? (
              <View style={styles.modalBadgeRow}>
                <Text style={styles.modalBadgeLabel}>Kategori Alasan (AI):</Text>
                <AICategoryBadge
                  category={aiResult.kategori}
                  confidence={aiResult.confidence}
                  size="small"
                />
              </View>
            ) : null}

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Buka Riwayat Presensi & Izin"
              onPress={() => {
                setShowSuccessModal(false);
                router.replace('/praktikan/riwayat');
              }}
              style={styles.modalButton}>
              <Text style={styles.modalButtonText}>Lihat di Tab Riwayat</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  // Kumpulan gaya tata letak kartu identitas, formulir pengajuan izin, dropdown sesi, pratinjau AI, dan modal sukses.
  keyboardContainer: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  screen: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 90,
  },
  container: {
    width: '100%',
    maxWidth: 960,
    alignSelf: 'center',
    paddingHorizontal: Platform.OS === 'web' ? 20 : 14,
    paddingTop: 16,
    gap: 16,
  },
  header: {
    gap: 8,
  },
  breadcrumbPill: {
    alignSelf: 'flex-start',
    backgroundColor: '#FFF7ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 20,
  },
  breadcrumbText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#EA580C',
  },
  eyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flexWrap: 'wrap',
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
    fontWeight: '700',
    color: '#EA580C',
    letterSpacing: 0.5,
  },
  aiTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#F0FDFA',
    borderWidth: 1,
    borderColor: '#99F6E4',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 16,
  },
  aiTagText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#0F766E',
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
    color: '#0F172A',
    letterSpacing: -0.3,
  },
  subtitle: {
    fontSize: 14,
    lineHeight: 22,
    color: '#64748B',
  },
  identityCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 12,
  },
  avatarCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#EA580C',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontSize: 18,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  identityMeta: {
    flex: 1,
    gap: 3,
  },
  identityNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  identityName: {
    flex: 1,
    flexShrink: 1,
    fontSize: 15,
    fontWeight: '700',
    color: '#0F172A',
  },
  classChip: {
    flexShrink: 0,
    backgroundColor: '#FFF7ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  classText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#EA580C',
  },
  identityNim: {
    fontSize: 12,
    color: '#64748B',
  },
  formCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 18,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 18,
    shadowColor: '#0F172A',
    shadowOpacity: 0.04,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  inputGroup: {
    gap: 8,
  },
  labelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  inputLabel: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
    color: '#1E293B',
  },
  required: {
    color: '#DC2626',
  },
  optional: {
    fontSize: 11,
    fontWeight: '500',
    color: '#64748B',
  },
  counterText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#94A3B8',
  },
  counterTextValid: {
    color: '#16A34A',
  },
  dropdownTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    minHeight: 50,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  dropdownTriggerActive: {
    borderColor: '#EA580C',
    backgroundColor: '#FFFFFF',
  },
  dropdownTriggerTextWrap: {
    flex: 1,
    flexShrink: 1,
    gap: 2,
  },
  dropdownTriggerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 0,
  },
  dropdownItemRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
  sessionKelasChip: {
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  sessionKelasText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
  },
  dropdownTriggerTitle: {
    fontSize: 13.5,
    fontWeight: '600',
    color: '#0F172A',
    lineHeight: 19,
  },
  dropdownTriggerSub: {
    fontSize: 11.5,
    color: '#64748B',
  },
  dropdownChevron: {
    fontSize: 11,
    color: '#64748B',
    fontWeight: '700',
  },
  dropdownMenu: {
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
    overflow: 'hidden',
  },
  dropdownScroll: {
    maxHeight: 220,
  },
  dropdownItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    minHeight: 48,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: '#FFFFFF',
  },
  dropdownItemBorder: {
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  dropdownItemSelected: {
    backgroundColor: '#FFF7ED',
  },
  dropdownItemTextWrap: {
    flex: 1,
    gap: 2,
  },
  dropdownItemTitle: {
    fontSize: 13,
    fontWeight: '600',
    color: '#0F172A',
  },
  dropdownItemTitleSelected: {
    color: '#EA580C',
    fontWeight: '700',
  },
  dropdownItemSub: {
    fontSize: 11.5,
    color: '#64748B',
  },
  dropdownCheck: {
    fontSize: 13,
    fontWeight: '700',
    color: '#EA580C',
  },
  sessionOption: {
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 12,
    gap: 4,
  },
  sessionOptionSelected: {
    borderColor: '#EA580C',
    backgroundColor: '#FFF7ED',
  },
  sessionOptionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  sessionOptionTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0F172A',
  },
  sessionOptionTitleSelected: {
    color: '#C2410C',
  },
  radioDot: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: '#CBD5E1',
  },
  radioDotSelected: {
    borderColor: '#EA580C',
    backgroundColor: '#EA580C',
  },
  sessionOptionMateri: {
    fontSize: 12,
    color: '#475569',
    lineHeight: 16,
  },
  sessionOptionSchedule: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 2,
  },
  sessionOptionRoom: {
    fontSize: 11,
    fontWeight: '600',
    color: '#0F766E',
    marginTop: 2,
  },
  directTargetBadge: {
    backgroundColor: '#EA580C',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  directTargetBadgeText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: 0.5,
  },
  textArea: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    padding: 12,
    fontSize: 14,
    color: '#0F172A',
    minHeight: 90,
    textAlignVertical: 'top',
  },
  uploadDropzone: {
    backgroundColor: '#FFF7ED',
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: '#FDBA74',
    borderRadius: 12,
    paddingVertical: 18,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    minHeight: 76,
  },
  uploadDropzoneTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#C2410C',
    textAlign: 'center',
  },
  uploadDropzoneSub: {
    fontSize: 11.5,
    color: '#9A3412',
    textAlign: 'center',
  },
  pickedFileCard: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 12,
    overflow: 'hidden',
  },
  pickedPreviewImage: {
    width: '100%',
    height: 180,
    backgroundColor: '#E2E8F0',
  },
  pickedFileMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
  },
  pickedTypeBadge: {
    backgroundColor: '#FFEDD5',
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 6,
  },
  pickedTypeBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#C2410C',
  },
  pickedFileTextWrap: {
    flex: 1,
    gap: 2,
  },
  pickedFileName: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0F172A',
  },
  pickedFileSize: {
    fontSize: 11.5,
    color: '#64748B',
  },
  pickedActionsRow: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 12,
    paddingBottom: 12,
  },
  pickedSecondaryBtn: {
    flex: 1,
    minHeight: 38,
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pickedSecondaryBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#334155',
  },
  pickedRemoveBtn: {
    minHeight: 38,
    paddingHorizontal: 16,
    borderRadius: 8,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pickedRemoveBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#B91C1C',
  },
  submitLoadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  aiPreviewBox: {
    backgroundColor: '#F0FDFA',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#99F6E4',
    padding: 12,
    gap: 6,
  },
  aiPreviewHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  aiPreviewTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0F766E',
  },
  aiPreviewHint: {
    fontSize: 11,
    color: '#64748B',
  },
  analyzingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  analyzingText: {
    fontSize: 11,
    color: '#EA580C',
    fontWeight: '600',
  },
  aiResultContent: {
    gap: 4,
    marginTop: 4,
  },
  aiSummaryText: {
    fontSize: 12,
    lineHeight: 18,
    color: '#134E4A',
    fontWeight: '500',
  },
  aiMetaInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 4,
  },
  aiMetaItem: {
    fontSize: 11,
    color: '#0D9488',
    flexShrink: 1,
  },
  aiMetaSeparator: {
    fontSize: 11,
    color: '#99F6E4',
  },
  aiPlaceholderText: {
    fontSize: 12,
    color: '#64748B',
    lineHeight: 18,
  },
  infoBox: {
    backgroundColor: '#F1F5F9',
    padding: 10,
    borderRadius: 8,
  },
  infoText: {
    fontSize: 12,
    color: '#475569',
  },
  warningBox: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
    borderWidth: 1,
    padding: 12,
    borderRadius: 10,
    gap: 4,
  },
  warningTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#B91C1C',
  },
  warningText: {
    fontSize: 12,
    color: '#7F1D1D',
    lineHeight: 18,
  },
  errorBox: {
    backgroundColor: '#FEE2E2',
    borderColor: '#FCA5A5',
    borderWidth: 1,
    padding: 10,
    borderRadius: 8,
  },
  errorText: {
    fontSize: 12,
    color: '#B91C1C',
    fontWeight: '600',
  },
  submitButton: {
    backgroundColor: '#EA580C',
    borderRadius: 10,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    marginTop: 4,
  },
  submitButtonDisabled: {
    backgroundColor: '#CBD5E1',
  },
  submitButtonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 440,
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 24,
    alignItems: 'center',
    gap: 14,
  },
  modalIconCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#DCFCE7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalIconText: {
    fontSize: 22,
    fontWeight: '700',
    color: '#15803D',
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#0F172A',
    textAlign: 'center',
  },
  modalMessage: {
    fontSize: 13,
    lineHeight: 20,
    color: '#475569',
    textAlign: 'center',
  },
  modalBadgeRow: {
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#F8FAFC',
    padding: 10,
    borderRadius: 10,
    width: '100%',
  },
  modalBadgeLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748B',
  },
  modalButton: {
    width: '100%',
    backgroundColor: '#EA580C',
    borderRadius: 10,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
  },
  modalButtonText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  bold: {
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.85,
  },
});
