import { BarcodeScanningResult, CameraView, useCameraPermissions } from 'expo-camera';
import { router, useFocusEffect, useLocalSearchParams, type Href } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
// Mengimpor pemindai kamera QR, router, hook React, utilitas scroll header, dan komponen UI React Native

import { ConfirmationModal } from '@/components/confirmation-modal';
import { DeviceStatusBanner } from '@/components/device-status-banner';
import { EmptyState } from '@/components/empty-state';
import { LocationStatusCard } from '@/components/location-status-card';
import { StatusBadge } from '@/components/status-badge';
import { useAuth } from '@/context/auth-context';
import { useDeviceResilience } from '@/hooks/use-device-resilience';
import {
  normalizeClassCode,
  submitAttendance,
  subscribeStudentAttendances,
} from '@/services/attendance-service';
import {
  DEFAULT_LAB_RADIUS_METER,
  buildFallbackDefaultLabs,
  clampRadiusMeter,
  resolveLabForSession,
  subscribeLabs,
} from '@/services/lab-service';
import {
  LeaveRequestDocument,
  subscribeStudentLeaveRequests,
} from '@/services/leave-service';
import {
  formatDistanceMeters,
  openDeviceLocationSettings,
  verifyUserLocationForLab,
} from '@/services/location-service';
import { requestServerLatenessEvaluation } from '@/services/payment-service';
import { subscribeSessions } from '@/services/session-service';
import {
  AttendanceDocument,
  LabLocationDocument,
  LocationVerificationResult,
  SessionDocument,
} from '@/types/praktikum';
import { parseSessionQrPayload } from '@/utils/qr-payload';
// Mengimpor komponen modal/lokasi/status, konteks autentikasi, hook jaringan, layanan presensi/lab/GPS/pembayaran, tipe data, dan parser QR

type VerificationInputMode = 'code-location' | 'qr-location';
// Tipe mode verifikasi presensi: kode 4 digit atau pindai QR Code bersama validasi lokasi GPS

export default function PraktikanPresensiScreen() {
  // Komponen layar presensi praktikum berbasis GPS geofencing, kode 4 digit, dan pemindai QR Code
  const params = useLocalSearchParams<{ sessionId?: string; ts?: string }>();
  // Mengambil parameter opsional sessionId dan timestamp navigasi dari rute
  const paramSessionId = Array.isArray(params.sessionId)
    ? params.sessionId[0]
    : params.sessionId;
  // Memastikan parameter sessionId bernilai string tunggal
  const paramTs = Array.isArray(params.ts) ? params.ts[0] : params.ts;
  // Memastikan parameter timestamp bernilai string tunggal
  const paramSyncKey = paramSessionId ? `${paramSessionId}:${paramTs ?? ''}` : '';
  // Kunci sinkronisasi unik untuk mendeteksi navigasi baru ke halaman presensi

  const { user, userDoc } = useAuth();
  // Mengambil data akun autentikasi dan dokumen profil praktikan
  const device = useDeviceResilience({ checkLocation: false });
  // Memantau status konektivitas internet perangkat secara real-time
  const studentUid = userDoc?.uid || user?.uid;
  // Menentukan UID praktikan dari profil Firestore atau akun Firebase Auth
  const studentClass = normalizeClassCode(userDoc?.kelas);
  // Menormalisasi kode kelas praktikan untuk validasi kecocokan kelas sesi

  const [sessions, setSessions] = useState<SessionDocument[]>([]);
  // State daftar seluruh sesi praktikum dari Firestore
  const [labs, setLabs] = useState<LabLocationDocument[]>([]);
  // State daftar data lokasi dan radius laboratorium
  const [myAttendances, setMyAttendances] = useState<AttendanceDocument[]>([]);
  // State daftar riwayat kehadiran milik praktikan
  const [myLeaves, setMyLeaves] = useState<LeaveRequestDocument[]>([]);
  // State daftar pengajuan izin milik praktikan
  const [loading, setLoading] = useState(true);
  // State indikator pemuatan awal data sesi praktikum

  const [selectedSessionId, setSelectedSessionId] = useState<string>(paramSessionId ?? '');
  // State ID sesi praktikum yang sedang dipilih pada layar presensi
  const [prevParamSyncKey, setPrevParamSyncKey] = useState(paramSyncKey);
  // State penyimpan kunci param sebelumnya untuk mendeteksi perubahan navigasi
  const [sessionDropdownOpen, setSessionDropdownOpen] = useState(false);
  // State buka/tutup menu dropdown pemilih sesi praktikum

  // Form & Geofencing State
  const [verificationMode, setVerificationMode] =
    useState<VerificationInputMode>('code-location');
  // State metode verifikasi yang dipilih (kode 4 digit atau pindai QR)
  const [kodeInput, setKodeInput] = useState('');
  // State input 4 digit kode sesi presensi dari pengguna
  const [qrPayloadInput, setQrPayloadInput] = useState('');
  // State string payload mentah hasil pemindaian QR Code sesi
  const [qrVerifiedCode, setQrVerifiedCode] = useState<string | null>(null);
  // State kode sesi yang berhasil diekstrak dan diverifikasi dari QR Code
  const [catatan, setCatatan] = useState('');
  // State catatan kehadiran opsional dari praktikan
  const [agreementChecked, setAgreementChecked] = useState(true);
  // State status centang pernyataan kehadiran fisik di ruang laboratorium

  const [resolvedLab, setResolvedLab] = useState<LabLocationDocument | null>(null);
  // State objek laboratorium acuan yang cocok dengan sesi aktif
  const [locationResult, setLocationResult] = useState<LocationVerificationResult | null>(null);
  // State hasil verifikasi jarak GPS terhadap radius geofencing laboratorium
  const [checkingLocation, setCheckingLocation] = useState(false);
  // State indikator proses pengecekan lokasi GPS sedang berlangsung
  const [focusNonce, setFocusNonce] = useState(0);
  // Counter yang bertambah setiap kali layar presensi difokuskan agar deteksi lokasi berjalan otomatis
  const locationCheckSeqRef = useRef(0);
  // Penanda urutan pengecekan lokasi agar hanya hasil pengecekan terbaru yang memperbarui state

  // QR Scanner Modal State
  const [qrModalVisible, setQrModalVisible] = useState(false);
  // State visibilitas modal kamera pemindai QR Code
  const [qrError, setQrError] = useState<string | null>(null);
  // State pesan kesalahan terkait izin kamera atau validasi QR Code
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  // Hook Expo Camera untuk memeriksa dan meminta izin akses kamera perangkat

  // Submission Modals
  const [confirmVisible, setConfirmVisible] = useState(false);
  // State visibilitas modal konfirmasi sebelum mengirim presensi
  const [submitting, setSubmitting] = useState(false);
  // State indikator proses pengiriman data presensi ke server
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  // State pesan kesalahan yang ditampilkan pada modal gagal presensi
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  // State pesan keberhasilan yang ditampilkan pada modal sukses presensi

  // Sinkronkan param route setiap kali pengguna membuka halaman presensi dari detail sesi / jadwal
  if (paramSyncKey !== prevParamSyncKey) {
    // Mereset state formulir dan memilih sesi baru ketika parameter navigasi berubah
    setPrevParamSyncKey(paramSyncKey);
    if (paramSessionId) {
      setSelectedSessionId(paramSessionId);
    }
    setKodeInput('');
    setQrPayloadInput('');
    setQrVerifiedCode(null);
    setQrError(null);
    setCatatan('');
    setLocationResult(null);
    setErrorMessage(null);
  }

  useEffect(() => {
    // Mendaftarkan listener real-time untuk sesi, laboratorium, presensi, dan izin praktikan
    const unsubSessions = subscribeSessions(
      (items) => {
        setSessions(items);
        // Memperbarui daftar sesi praktikum dari Firestore
        setLoading(false);
        // Menghentikan indikator pemuatan setelah data sesi diterima
      },
      () => {
        setLoading(false);
        // Menghentikan indikator pemuatan jika terjadi galat listener sesi
      }
    );

    const unsubLabs = subscribeLabs(
      (items) => {
        setLabs(items.length > 0 ? items : buildFallbackDefaultLabs());
        // Menyimpan daftar lab dari Firestore atau menggunakan data fallback default
      },
      () => {
        setLabs(buildFallbackDefaultLabs());
        // Menggunakan daftar lab default apabila gagal membaca data lab dari Firestore
      }
    );

    let unsubAtt: (() => void) | null = null;
    // Menyimpan fungsi berhenti berlangganan listener presensi praktikan
    let unsubLeaves: (() => void) | null = null;
    // Menyimpan fungsi berhenti berlangganan listener izin praktikan

    if (studentUid) {
      // Mendaftarkan listener presensi dan izin hanya jika UID praktikan tersedia
      unsubAtt = subscribeStudentAttendances(studentUid, (items) => {
        setMyAttendances(items);
        // Memperbarui daftar catatan kehadiran praktikan
      });
      unsubLeaves = subscribeStudentLeaveRequests(
        studentUid,
        (items) => {
          setMyLeaves(items);
          // Memperbarui daftar pengajuan izin praktikan
        },
        userDoc?.nim
      );
    }

    return () => {
      // Membersihkan seluruh listener Firestore saat layar tidak lagi aktif
      unsubSessions();
      unsubLabs();
      if (unsubAtt) unsubAtt();
      if (unsubLeaves) unsubLeaves();
    };
  }, [studentUid, userDoc?.nim]);

  const studentLabId = userDoc?.labId?.trim() || '';
  // Mengambil ID laboratorium penempatan praktikan
  const studentLabName = useMemo(() => {
    // Mencari nama lengkap laboratorium penempatan praktikan dari daftar lab
    if (!studentLabId) return '';
    return labs.find((l) => l.id === studentLabId)?.nama ?? studentLabId;
  }, [labs, studentLabId]);

  // Filter sesi sesuai laboratorium dan kelas terdaftar praktikan (jangan izinkan sesi lab/kelas lain kecuali param eksplisit)
  const orderedSessions = useMemo(() => {
    // Menyaring sesi yang relevan dengan lab/kelas praktikan lalu mengurutkannya berdasarkan prioritas
    const relevant = sessions.filter((s) => {
      if (paramSessionId && s.id === paramSessionId) return true;
      if (userDoc && !studentLabId) return false;
      if (studentLabId && s.labId?.trim() !== studentLabId) return false;
      if (studentClass) {
        const sClass = normalizeClassCode(s.kelas);
        if (sClass && sClass !== studentClass) return false;
      }
      return true;
    });
    const baseList = userDoc || studentLabId || studentClass ? relevant : sessions;
    // Menggunakan daftar terfilter jika profil tersedia, atau seluruh sesi sebagai fallback

    const statusRank = (status: SessionDocument['status']) =>
      status === 'dibuka' ? 0 : status === 'belum-dibuka' ? 1 : 2;
    // Memberi urutan prioritas status: sesi dibuka paling atas

    return [...baseList].sort((a, b) => {
      const rankDiff = statusRank(a.status) - statusRank(b.status);
      if (rankDiff !== 0) return rankDiff;

      const aClassMatch = studentClass && normalizeClassCode(a.kelas) === studentClass ? 0 : 1;
      const bClassMatch = studentClass && normalizeClassCode(b.kelas) === studentClass ? 0 : 1;
      if (aClassMatch !== bClassMatch) return aClassMatch - bClassMatch;

      if (studentLabId) {
        const aLabMatch = a.labId === studentLabId ? 0 : 1;
        const bLabMatch = b.labId === studentLabId ? 0 : 1;
        if (aLabMatch !== bLabMatch) return aLabMatch - bLabMatch;
      }

      const aTime = a.openedAt || a.updatedAt || a.createdAt;
      const bTime = b.openedAt || b.updatedAt || b.createdAt;
      return bTime.localeCompare(aTime);
    });
  }, [sessions, studentClass, studentLabId, paramSessionId, userDoc]);

  const activeSession = useMemo(() => {
    // Menentukan sesi aktif berdasarkan pilihan pengguna atau sesi teratas dalam daftar terurut
    if (selectedSessionId) {
      const found = orderedSessions.find((s) => s.id === selectedSessionId);
      if (found) return found;
    }
    return orderedSessions[0] ?? null;
  }, [orderedSessions, selectedSessionId]);

  const activeSessionId = activeSession?.id ?? '';
  // Mengambil ID sesi yang sedang aktif dipilih

  // Reset input lokal ketika pengguna mengganti sesi di pemilih sesi
  const [prevActiveSessionId, setPrevActiveSessionId] = useState(activeSessionId);
  // Menyimpan ID sesi aktif sebelumnya untuk mendeteksi perpindahan sesi
  if (activeSessionId !== prevActiveSessionId) {
    // Mereset input kode, QR, catatan, dan status lokasi saat sesi aktif berganti
    setPrevActiveSessionId(activeSessionId);
    setKodeInput('');
    setQrPayloadInput('');
    setQrVerifiedCode(null);
    setQrError(null);
    setCatatan('');
    setResolvedLab(null);
    setLocationResult(null);
  }

  const allowedRadiusMeters =
    activeSession?.radiusOverride !== undefined
      ? clampRadiusMeter(activeSession.radiusOverride)
      : resolvedLab
      ? clampRadiusMeter(resolvedLab.radiusMeter)
      : DEFAULT_LAB_RADIUS_METER;
  // Menentukan batas radius geofencing efektif dalam meter (override sesi, radius lab, atau default)

  const runLocationCheck = useCallback(
    async (targetLab: LabLocationDocument, radiusOverride?: number) => {
      // Menjalankan pengecekan lokasi GPS pengguna terhadap koordinat dan radius laboratorium target
      const seq = ++locationCheckSeqRef.current;
      // Menyimpan nomor urut permintaan lokasi saat ini untuk mencegah race condition
      setCheckingLocation(true);
      try {
        const res = await verifyUserLocationForLab(targetLab, {
          radiusOverride,
          requestPermission: true,
        });
        // Memverifikasi posisi GPS perangkat dengan meminta izin lokasi jika diperlukan
        if (seq !== locationCheckSeqRef.current) return;
        setLocationResult(res);
        // Menyimpan hasil verifikasi jarak dan status radius ke state
      } finally {
        if (seq === locationCheckSeqRef.current) {
          setCheckingLocation(false);
          // Menghentikan indikator proses pengecekan lokasi untuk permintaan terbaru
        }
      }
    },
    []
  );

  // Picu pemeriksaan lokasi otomatis setiap kali pengguna kembali/membuka tab Presensi
  useFocusEffect(
    useCallback(() => {
      setFocusNonce((prev) => prev + 1);
      // Menaikkan counter fokus agar efek geofencing selalu mendeteksi ulang GPS saat layar dibuka
    }, [])
  );

  // Selesaikan lab acuan dan lakukan pemeriksaan lokasi otomatis setiap kali layar difokuskan, param berubah, atau sesi aktif berubah
  useEffect(() => {
    // Mencocokkan laboratorium acuan sesi dan otomatis mengecek GPS jika sesi sedang dibuka
    if (!activeSession) {
      return;
    }

    let cancelled = false;
    // Flag pembatalan untuk mencegah pembaruan state setelah efek dibersihkan
    (async () => {
      const lab = await resolveLabForSession(activeSession, labs);
      // Menentukan dokumen laboratorium acuan berdasarkan data sesi dan daftar lab
      if (cancelled) return;
      setResolvedLab(lab);
      // Menyimpan laboratorium acuan yang ditemukan
      if (lab && activeSession.status === 'dibuka') {
        await runLocationCheck(lab, activeSession.radiusOverride);
        // Menjalankan verifikasi lokasi otomatis saat sesi berstatus dibuka
      }
    })();

    return () => {
      cancelled = true;
      // Menandai proses asinkron dibatalkan saat sesi berubah atau komponen dilepas
    };
  }, [activeSession, labs, paramSyncKey, focusNonce, runLocationCheck]);

  const activeAttendanceRecord = activeSessionId
    ? myAttendances.find((a) => a.sessionId === activeSessionId) ?? null
    : null;
  // Mencari catatan kehadiran praktikan untuk sesi yang sedang aktif
  const activeAttendanceId = activeAttendanceRecord?.id ?? '';
  // Mengambil ID dokumen presensi aktif untuk keperluan sinkronisasi evaluasi server
  const activeAttendanceEvaluatedBy = activeAttendanceRecord?.lateness?.evaluatedBy;
  // Mengambil sumber evaluasi keterlambatan (client atau server)
  const activeAttendanceStatus = activeAttendanceRecord?.attendanceStatus;
  // Mengambil status kehadiran praktikan pada sesi aktif

  // Pemulihan otomatis: jika presensi masih dievaluasi client, picu ulang verifikasi server
  useEffect(() => {
    // Memicu evaluasi ulang keterlambatan di sisi server apabila masih berstatus evaluasi client
    if (
      activeAttendanceId &&
      activeAttendanceEvaluatedBy === 'client' &&
      activeAttendanceStatus !== 'izin'
    ) {
      void requestServerLatenessEvaluation(activeAttendanceId);
    }
  }, [activeAttendanceId, activeAttendanceEvaluatedBy, activeAttendanceStatus]);

  const handleRefreshLocation = async () => {
    // Memperbarui pengecekan lokasi GPS secara manual ketika pengguna menekan tombol muat ulang
    if (!activeSession) return;
    const lab = resolvedLab ?? (await resolveLabForSession(activeSession, labs));
    // Memastikan data koordinat laboratorium acuan tersedia sebelum mengecek GPS
    if (!lab) {
      setErrorMessage('Data koordinat laboratorium untuk sesi ini belum tersedia.');
      return;
    }
    setResolvedLab(lab);
    await runLocationCheck(lab, activeSession.radiusOverride);
    // Menjalankan ulang verifikasi geofencing terhadap lab terkait
  };

  const handleOpenQrScanner = async () => {
    // Memeriksa platform dan izin kamera sebelum membuka modal pemindai QR Code
    setQrError(null);
    if (Platform.OS === 'web') {
      // Menolak pemindaian kamera pada web dan mengarahkan ke metode kode 4 digit
      setQrError(
        'Pemindai kamera QR Code tersedia pada aplikasi Android/iOS. Pada browser web, gunakan metode Input Kode 4 Digit.'
      );
      return;
    }
    if (!cameraPermission?.granted) {
      // Meminta izin kamera kepada pengguna jika belum diberikan
      const grantedRes = await requestCameraPermission();
      if (!grantedRes.granted) {
        setQrError(
          'Izin kamera ditolak. Aktifkan izin kamera pada Pengaturan perangkat atau gunakan Input Kode 4 Digit.'
        );
        return;
      }
    }
    setQrModalVisible(true);
    // Membuka modal kamera pemindai QR Code setelah izin terpenuhi
  };

  const handleBarcodeScanned = (scan: BarcodeScanningResult) => {
    // Memvalidasi hasil pindaian QR Code sesi terhadap format resmi, sesi aktif, dan lab praktikan
    const parsed = parseSessionQrPayload(scan.data);
    // Mengurai payload QR Code untuk mengekstrak sessionId dan kode sesi 4 digit
    if (!parsed) {
      setQrError('QR Code tidak dikenali sebagai QR resmi presensi PPK LabPortal.');
      setQrModalVisible(false);
      return;
    }

    if (activeSession && parsed.sessionId !== activeSession.id) {
      // Menolak QR Code apabila berasal dari sesi praktikum yang berbeda dengan sesi terpilih
      const matchedSession =
        orderedSessions.find((s) => s.id === parsed.sessionId) ??
        sessions.find((s) => s.id === parsed.sessionId);
      setQrError(
        matchedSession
          ? `QR Code ini milik sesi "${matchedSession.praktikum}" (${matchedSession.kelas}), bukan sesi "${activeSession.praktikum}" yang sedang dipilih. Pilih sesi yang sesuai terlebih dahulu.`
          : `QR Code yang dipindai bukan milik sesi "${activeSession.praktikum}" yang sedang dipilih.`
      );
      setQrModalVisible(false);
      return;
    }

    if (
      activeSession?.labId &&
      studentLabId &&
      activeSession.labId.trim() !== studentLabId
    ) {
      // Menolak QR Code jika laboratorium sesi tidak sesuai dengan lab penempatan praktikan
      setQrError(
        `QR Code ditolak. Sesi ini berlangsung di ${resolvedLab?.nama || activeSession.ruang || activeSession.labId}, sedangkan Anda terdaftar di ${studentLabName || studentLabId}.`
      );
      setQrModalVisible(false);
      return;
    }

    setQrPayloadInput(scan.data);
    // Menyimpan payload QR mentah untuk dikirim saat submit presensi
    setQrVerifiedCode(parsed.kodeSesi);
    // Menyimpan kode sesi hasil ekstraksi QR yang telah terverifikasi
    setKodeInput(parsed.kodeSesi);
    // Mengisi kode input agar tersinkronisasi dengan hasil QR
    setVerificationMode('qr-location');
    // Memastikan mode verifikasi menggunakan metode QR + GPS
    setQrError(null);
    setQrModalVisible(false);
    // Menutup modal kamera setelah QR berhasil dipindai dan divalidasi
  };

  if (loading) {
    // Menampilkan indikator pemuatan selama data sesi awal belum selesai disinkronkan
    return (
      <View style={styles.loadingScreen}>
        {/* Wadah tampilan loading halaman presensi */}
        <ActivityIndicator size="large" color="#EA580C" />
        <Text style={styles.loadingText}>Memuat halaman presensi berbasis lokasi...</Text>
      </View>
    );
  }

  if (!activeSession) {
    // Menampilkan status kosong jika belum ada sesi praktikum yang tersedia
    return (
      <View style={styles.container}>
        {/* Wadah tampilan kosong ketika tidak ada sesi praktikum */}
        <EmptyState
          title="Belum Ada Sesi Praktikum"
          message="Jadwal sesi praktikum belum tersedia di Firestore. Silakan periksa kembali nanti."
          actionText="Kembali ke Jadwal"
          onAction={() => router.replace('/praktikan/jadwal')}
        />
      </View>
    );
  }

  const attendanceRecord = myAttendances.find((a) => a.sessionId === activeSession.id) ?? null;
  // Mengambil catatan presensi praktikan pada sesi aktif
  const leaveRecord = myLeaves.find((l) => l.sessionId === activeSession.id) ?? null;
  // Mengambil catatan permohonan izin praktikan pada sesi aktif
  const isExcusedAbsence = Boolean(
    attendanceRecord?.attendanceStatus === 'izin' || leaveRecord?.status === 'disetujui'
  );
  // Menandakan praktikan dicatat tidak hadir dengan izin yang disetujui (excused absence, bukan hadir)
  const alreadyPresensi = Boolean(
    attendanceRecord && attendanceRecord.attendanceStatus !== 'izin'
  );
  // Menandakan apakah praktikan sudah melakukan presensi kehadiran (hadir/terlambat) pada sesi ini
  const hasActiveLeave = Boolean(
    leaveRecord && (leaveRecord.status === 'disetujui' || leaveRecord.status === 'menunggu')
  );
  // Menandakan apakah terdapat izin aktif yang menghalangi pengisian presensi

  const sessionClass = normalizeClassCode(activeSession.kelas);
  // Menormalisasi kode kelas milik sesi aktif
  const isClassMismatch = Boolean(
    studentClass && sessionClass && studentClass !== sessionClass
  );
  // Mengecek ketidaksesuaian antara kelas praktikan dan kelas sesi
  const sessionLabId = activeSession.labId?.trim() || '';
  // Mengambil ID laboratorium milik sesi aktif
  const isLabMismatch = Boolean(
    studentLabId && sessionLabId !== studentLabId
  );
  // Mengecek ketidaksesuaian antara lab penempatan praktikan dan lab sesi
  const isFormLocked = isClassMismatch || isLabMismatch;
  // Mengunci seluruh input formulir apabila kelas atau laboratorium tidak cocok

  const isLocationValid = Boolean(
    locationResult?.isWithinRadius && locationResult.status === 'within_radius'
  );
  // Menandakan apakah posisi GPS praktikan sah berada di dalam radius geofencing laboratorium

  const isCodeReady =
    verificationMode === 'qr-location'
      ? Boolean(qrPayloadInput && qrVerifiedCode)
      : !activeSession.kodeSesi || kodeInput.trim().length === 4;
  // Memastikan kode 4 digit atau hasil pindaian QR Code sudah siap dikirim

  const isSubmitDisabled =
    submitting ||
    checkingLocation ||
    !device.isOnline ||
    !userDoc ||
    !agreementChecked ||
    isClassMismatch ||
    isLabMismatch ||
    isExcusedAbsence ||
    hasActiveLeave ||
    alreadyPresensi ||
    activeSession.status !== 'dibuka' ||
    !isLocationValid ||
    !isCodeReady;
  // Menentukan apakah tombol kirim presensi harus dinonaktifkan berdasarkan seluruh syarat validasi

  const handleConfirmPresensi = async () => {
    // Mengirim data presensi lengkap beserta bukti lokasi GPS dan metode verifikasi ke Firestore
    if (!userDoc || !activeSession) return;
    if (!device.isOnline) {
      // Membatalkan pengiriman jika koneksi internet perangkat sedang terputus
      setConfirmVisible(false);
      setErrorMessage(
        'Koneksi internet terputus. Presensi membutuhkan koneksi internet agar dapat tercatat di server.'
      );
      return;
    }
    setSubmitting(true);
    try {
      const response = await submitAttendance({
        session: activeSession,
        student: userDoc,
        kodeInput: kodeInput.trim(),
        catatan,
        verificationMethod: verificationMode,
        qrPayloadInput: verificationMode === 'qr-location' ? qrPayloadInput : undefined,
        lab: resolvedLab,
        locationResult,
      });
      // Memanggil layanan pencatatan kehadiran ke server/Firestore

      if (response.locationResult) {
        setLocationResult(response.locationResult);
        // Memperbarui status lokasi jika layanan mengembalikan hasil verifikasi terbaru
      }

      setConfirmVisible(false);
      if (response.success) {
        setSuccessMessage(response.message);
        // Menampilkan modal sukses jika presensi berhasil dicatat
      } else {
        setErrorMessage(response.message);
        // Menampilkan modal kesalahan jika validasi presensi ditolak
      }
    } catch (err) {
      setConfirmVisible(false);
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Gagal mencatat presensi ke Cloud Firestore. Periksa koneksi internet Anda.'
      );
      // Menampilkan pesan galat tak terduga apabila permintaan jaringan gagal
    } finally {
      setSubmitting(false);
      // Menghentikan indikator proses pengiriman presensi
    }
  };

  const submitButtonLabel = (() => {
    // Menentukan teks label tombol kirim yang informatif sesuai kondisi validasi saat ini
    if (!device.isOnline) return 'Koneksi Terputus - Cek Jaringan';
    if (isClassMismatch) return 'Beda Kelas - Tidak Dapat Presensi';
    if (isLabMismatch) return 'Beda Lab - Tidak Dapat Presensi';
    if (checkingLocation) return 'Memeriksa Lokasi GPS...';
    if (!isLocationValid) {
      if (locationResult?.status === 'outside_radius') {
        return 'Di Luar Radius Laboratorium';
      }
      return 'Lokasi Belum Terverifikasi';
    }
    if (!isCodeReady) {
      return verificationMode === 'qr-location'
        ? 'Pindai QR Code Terlebih Dahulu'
        : 'Masukkan 4 Digit Kode Sesi';
    }
    return 'Kirim Presensi Kehadiran';
  })();

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      {/* Wadah utama yang menyesuaikan tampilan agar input tidak tertutup keyboard */}
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        onScroll={(e) => notifyHeaderScroll(e.nativeEvent.contentOffset.y)}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}>
        {/* Area gulir utama konten presensi praktikum */}
        <View style={styles.contentWrap}>
          {/* Header */}
          <View style={styles.pageHeader}>
            {/* Bagian judul halaman presensi praktikum */}
            <Text style={styles.pageTitle}>Halaman Presensi Praktikum</Text>
          </View>

          {!device.isOnline ? (
            <DeviceStatusBanner type="offline" onRetry={device.refresh} />
          ) : null}

          {/* Session Picker Dropdown (ketika tersedia lebih dari 1 sesi) */}
          {orderedSessions.length > 1 ? (
            <View style={styles.selectorCard}>
              {/* Kartu pemilih sesi dropdown saat terdapat lebih dari satu sesi tersedia */}
              <View style={styles.selectorHeaderRow}>
                <Text style={styles.selectorTitle}>Pilih Sesi Praktikum</Text>
                <Text style={styles.selectorCount}>{orderedSessions.length} Sesi</Text>
              </View>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Pilih sesi praktikum"
                onPress={() => setSessionDropdownOpen((prev) => !prev)}
                style={({ pressed }) => [
                  styles.dropdownTrigger,
                  sessionDropdownOpen && styles.dropdownTriggerActive,
                  pressed && styles.btnPressed,
                ]}>
                <View style={styles.dropdownTriggerTextWrap}>
                  <Text style={styles.dropdownTriggerTitle}>{activeSession.praktikum}</Text>
                </View>
                <View style={styles.dropdownTriggerRight}>
                  <View style={styles.kelasChip}>
                    <Text style={styles.kelasChipText}>{activeSession.kelas}</Text>
                  </View>
                  <Text style={styles.dropdownChevron}>
                    {sessionDropdownOpen ? '▲' : '▼'}
                  </Text>
                </View>
              </Pressable>

              {sessionDropdownOpen ? (
                <View style={styles.dropdownMenu}>
                  {/* Daftar pilihan sesi praktikum yang dapat dipilih oleh praktikan */}
                  <ScrollView
                    nestedScrollEnabled
                    showsVerticalScrollIndicator
                    style={styles.dropdownScroll}>
                    {orderedSessions.map((item, index) => {
                      const selected = item.id === activeSession.id;
                      const itemAttendance = myAttendances.find((a) => a.sessionId === item.id);
                      const itemExcused =
                        itemAttendance?.attendanceStatus === 'izin' ||
                        myLeaves.some((l) => l.sessionId === item.id && l.status === 'disetujui');
                      const itemAttended = Boolean(
                        itemAttendance && itemAttendance.attendanceStatus !== 'izin'
                      );
                      return (
                        <Pressable
                          key={item.id}
                          accessibilityRole="button"
                          onPress={() => {
                            setSelectedSessionId(item.id);
                            setSessionDropdownOpen(false);
                          }}
                          style={({ pressed }) => [
                            styles.dropdownItem,
                            index > 0 && styles.dropdownItemBorder,
                            selected && styles.dropdownItemSelected,
                            pressed && styles.btnPressed,
                          ]}>
                          <View style={styles.dropdownItemTextWrap}>
                            <Text
                              style={[
                                styles.dropdownItemTitle,
                                selected && styles.dropdownItemTitleSelected,
                              ]}>
                              {item.praktikum}
                            </Text>
                            <Text style={styles.dropdownItemSub}>
                              {item.tanggal} • {item.ruang}
                            </Text>
                          </View>
                          <View style={styles.dropdownItemBadges}>
                            <View
                              style={[
                                styles.sessionStatusPill,
                                itemExcused
                                  ? styles.pillExcused
                                  : itemAttended || item.status === 'dibuka'
                                  ? styles.pillOpen
                                  : item.status === 'ditutup'
                                  ? styles.pillClosed
                                  : styles.pillWait,
                              ]}>
                              <Text
                                style={[
                                  styles.sessionStatusPillText,
                                  itemExcused
                                    ? { color: '#1D4ED8' }
                                    : itemAttended || item.status === 'dibuka'
                                    ? { color: '#15803D' }
                                    : item.status === 'ditutup'
                                    ? { color: '#B91C1C' }
                                    : { color: '#B45309' },
                                ]}>
                                {itemExcused
                                  ? 'Izin'
                                  : itemAttended
                                  ? 'Hadir'
                                  : item.status === 'dibuka'
                                  ? 'Dibuka'
                                  : item.status === 'ditutup'
                                  ? 'Ditutup'
                                  : 'Menunggu'}
                              </Text>
                            </View>
                            <View style={styles.kelasChip}>
                              <Text style={styles.kelasChipText}>{item.kelas}</Text>
                            </View>
                          </View>
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                </View>
              ) : null}
            </View>
          ) : null}

          {/* Session Detail Summary Card */}
          <View style={styles.card}>
            {/* Kartu ringkasan informasi sesi aktif: judul praktikum, kelas, status, materi, dan jadwal */}
            <View style={styles.sessionHeaderRow}>
              <Text style={styles.praktikumName}>{activeSession.praktikum}</Text>
              <View style={styles.headerBadges}>
                <View>
                  <StatusBadge status={activeSession.status} size="small" />
                </View>
                <View style={styles.kelasChip}>
                  <Text style={styles.kelasChipText}>{activeSession.kelas}</Text>
                </View>
              </View>
            </View>

            {activeSession.materi ? (
              <View style={styles.materiBox}>
                <Text style={styles.materiLabel}>Materi Modul:</Text>
                <Text style={styles.materiContent}>{activeSession.materi}</Text>
              </View>
            ) : null}

            <View style={styles.metaGrid}>
              <View style={styles.metaCell}>
                <Text style={styles.metaLabel}>Tanggal & Waktu</Text>
                <Text style={styles.metaValue}>
                  {activeSession.tanggal} • {activeSession.waktuMulai} - {activeSession.waktuSelesai} WIB
                </Text>
              </View>
              {alreadyPresensi || hasActiveLeave || activeSession.status !== 'dibuka' ? (
                <View style={styles.metaCell}>
                  <Text style={styles.metaLabel}>Ruang Laboratorium</Text>
                  <Text style={styles.metaValue}>
                    {resolvedLab ? `${resolvedLab.nama} (${resolvedLab.kode})` : activeSession.ruang}
                  </Text>
                </View>
              ) : null}
            </View>
          </View>

          {/* Status & Attendance Flow */}
          {isExcusedAbsence ? (
            <View style={styles.excusedCard}>
              {/* Tampilan status tidak hadir dengan izin disetujui berwarna biru */}
              <View style={styles.excusedBadge}>
                <Text style={styles.excusedBadgeText}>Izin Disetujui</Text>
              </View>
              <Text style={styles.excusedTitle}>Tidak Perlu Presensi</Text>
              <Text style={styles.excusedDesc}>
                Anda tercatat izin pada sesi ini.
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => router.push('/praktikan/riwayat')}
                style={styles.secondaryActionBtn}>
                <Text style={styles.secondaryActionBtnText}>Lihat Riwayat & Izin</Text>
              </Pressable>
            </View>
          ) : alreadyPresensi ? (
            <View style={styles.verifiedCard}>
              {/* Kartu bukti kehadiran lengkap beserta snapshot GPS, status keterlambatan, dan tautan denda */}
              <View style={styles.verifiedBadge}>
                <Text style={styles.verifiedBadgeText}>
                  {attendanceRecord?.attendanceStatus === 'terlambat'
                    ? 'TERCATAT TERLAMBAT'
                    : 'HADIR TEPAT WAKTU'}
                </Text>
              </View>
              <Text style={styles.verifiedTitle}>
                {attendanceRecord?.attendanceStatus === 'terlambat'
                  ? `Terlambat ${attendanceRecord.lateness?.minutesAfterStart ?? 0} Menit`
                  : 'Anda Sudah Melakukan Presensi'}
              </Text>
              <Text style={styles.verifiedSub}>
                Kehadiran tercatat pada {attendanceRecord?.waktuKehadiran ?? '-'} •{' '}
                {attendanceRecord?.lateness?.evaluatedBy === 'server'
                  ? 'Terverifikasi Server'
                  : 'Memverifikasi status di server...'}
              </Text>

              {attendanceRecord?.locationSnapshot ? (
                <View style={styles.snapshotBox}>
                  <Text style={styles.snapshotTitle}>Bukti Validasi Lokasi Geofencing</Text>
                  <Text style={styles.snapshotRow}>
                    Laboratorium: {attendanceRecord.locationSnapshot.labName}
                  </Text>
                  <Text style={styles.snapshotRow}>
                    Jarak Terukur:{' '}
                    {formatDistanceMeters(attendanceRecord.locationSnapshot.distanceMeters)} (Batas:{' '}
                    {attendanceRecord.locationSnapshot.allowedRadiusMeters} meter)
                  </Text>
                  <Text style={styles.snapshotRow}>
                    Metode:{' '}
                    {attendanceRecord.verificationMethod === 'qr-location'
                      ? 'QR Code + GPS Geofencing'
                      : 'Kode 4 Digit + GPS Geofencing'}
                  </Text>
                </View>
              ) : null}

              {attendanceRecord?.attendanceStatus === 'terlambat' ||
              attendanceRecord?.fineId ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() =>
                    router.push(
                      (attendanceRecord?.fineId
                        ? `/praktikan/tagihan/${attendanceRecord.fineId}`
                        : '/praktikan/tagihan') as Href
                    )
                  }
                  style={({ pressed }) => [
                    styles.secondaryActionBtn,
                    pressed && styles.btnPressed,
                  ]}>
                  <Text style={styles.secondaryActionBtnText}>Lihat Tagihan Denda</Text>
                </Pressable>
              ) : null}

              <Pressable
                accessibilityRole="button"
                onPress={() => router.push('/praktikan/riwayat')}
                style={({ pressed }) => [
                  styles.secondaryActionBtn,
                  pressed && styles.btnPressed,
                ]}>
                <Text style={styles.secondaryActionBtnText}>Lihat Riwayat Kehadiran</Text>
              </Pressable>
            </View>
          ) : hasActiveLeave ? (
            <View style={styles.leaveBlockedCard}>
              {/* Tampilan pemblokiran presensi saat praktikan memiliki pengajuan izin aktif */}
              <Text style={styles.leaveBlockedTitle}>Pengajuan Izin Aktif pada Sesi Ini</Text>
              <Text style={styles.leaveBlockedDesc}>
                Status izin:{' '}
                {leaveRecord?.status === 'disetujui' ? 'Disetujui Asprak' : 'Menunggu Verifikasi'}.
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => router.push('/praktikan/riwayat')}
                style={styles.secondaryActionBtn}>
                <Text style={styles.secondaryActionBtnText}>Cek Status Izin di Riwayat</Text>
              </Pressable>
            </View>
          ) : activeSession.status === 'belum-dibuka' ? (
            <View style={styles.warningCard}>
              {/* Tampilan peringatan sesi belum dibuka beserta pintasan pengajuan izin */}
              <Text style={styles.warningTitle}>Sesi Belum Dibuka</Text>
              <Text style={styles.warningDesc}>
                Menunggu Asprak membuka sesi praktikum.
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={() =>
                  router.push({
                    pathname: '/praktikan/pengajuan-izin',
                    params: { sessionId: activeSession.id },
                  })
                }
                style={styles.leaveShortcutBtn}>
                <Text style={styles.leaveShortcutText}>Berhalangan Hadir? Ajukan Izin</Text>
              </Pressable>
            </View>
          ) : activeSession.status === 'ditutup' ? (
            <View style={styles.dangerCard}>
              {/* Tampilan peringatan sesi praktikum sudah ditutup */}
              <Text style={styles.dangerTitle}>Sesi Praktikum Telah Ditutup</Text>
              <Text style={styles.dangerDesc}>
                Waktu presensi untuk sesi ini sudah berakhir.
              </Text>
            </View>
          ) : (
            <>
              {/* Class & Lab Mismatch Guards */}
              {isClassMismatch ? (
                <View style={styles.dangerCard}>
                  <Text style={styles.dangerTitle}>Perhatian: Kelas Tidak Sesuai</Text>
                  <Text style={styles.dangerDesc}>
                    Anda terdaftar di Kelas {studentClass}, sedangkan sesi ini khusus untuk Kelas{' '}
                    {sessionClass}. Presensi hanya diizinkan untuk kelas sesuai jadwal Anda.
                  </Text>
                </View>
              ) : null}

              {isLabMismatch ? (
                <View style={styles.dangerCard}>
                  <Text style={styles.dangerTitle}>Perhatian: Laboratorium Tidak Sesuai</Text>
                  <Text style={styles.dangerDesc}>
                    Anda terdaftar di {studentLabName || studentLabId}, sedangkan sesi ini berlangsung di{' '}
                    {resolvedLab?.nama || activeSession.ruang || sessionLabId}. Presensi hanya diizinkan di laboratorium tempat Anda terdaftar.
                  </Text>
                </View>
              ) : null}

              {/* Location Geofencing Status Card */}
              <LocationStatusCard
                lab={resolvedLab}
                allowedRadiusMeters={allowedRadiusMeters}
                result={locationResult}
                checking={checkingLocation}
                onRefresh={handleRefreshLocation}
                accentColor="#EA580C"
              />

              {/* Verification Form Card */}
              <View style={styles.card}>
                {/* Kartu formulir verifikasi kehadiran (kode 4 digit atau QR Code, catatan, dan tombol kirim) */}
                <Text style={styles.sectionTitle}>Verifikasi Kehadiran Sesi</Text>

                {/* Method Switcher: Kode 4 Digit vs Pindai QR Code */}
                <View style={styles.modeSwitchRow}>
                  {/* Tombol pemilih metode verifikasi antara input kode 4 digit dan pemindai QR */}
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      setVerificationMode('code-location');
                      setQrError(null);
                    }}
                    style={[
                      styles.modeBtn,
                      verificationMode === 'code-location' && styles.modeBtnActive,
                    ]}>
                    <Text
                      style={[
                        styles.modeBtnText,
                        verificationMode === 'code-location' && styles.modeBtnTextActive,
                      ]}>
                      Kode 4 Digit
                    </Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      setVerificationMode('qr-location');
                      setQrError(null);
                    }}
                    style={[
                      styles.modeBtn,
                      verificationMode === 'qr-location' && styles.modeBtnActive,
                    ]}>
                    <Text
                      style={[
                        styles.modeBtnText,
                        verificationMode === 'qr-location' && styles.modeBtnTextActive,
                      ]}>
                      Pindai QR Code
                    </Text>
                  </Pressable>
                </View>

                {verificationMode === 'code-location' ? (
                  <View style={styles.inputGroup}>
                    {/* Input kode sesi numerik 4 digit */}
                    <View style={styles.labelRow}>
                      <Text style={styles.inputLabel}>Kode Sesi Presensi (4 Digit)</Text>
                      <View style={styles.requiredTag}>
                        <Text style={styles.requiredTagText}>Wajib</Text>
                      </View>
                    </View>
                    <TextInput
                      style={[
                        styles.codeInput,
                        kodeInput.length === 0 && styles.codeInputEmpty,
                      ]}
                      placeholder="Contoh: 2401"
                      placeholderTextColor="#94A3B8"
                      value={kodeInput}
                      onChangeText={(t) => setKodeInput(t.replace(/[^0-9]/g, '').slice(0, 4))}
                      keyboardType="number-pad"
                      maxLength={4}
                      editable={!isFormLocked}
                    />
                  </View>
                ) : (
                  <View style={styles.qrSection}>
                    {/* Bagian pemindai QR Code beserta indikator keberhasilan atau pesan kesalahan */}
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Buka Pemindai QR Code"
                      onPress={handleOpenQrScanner}
                      disabled={isFormLocked}
                      style={({ pressed }) => [
                        styles.qrScanBtn,
                        pressed && !isFormLocked && styles.btnPressed,
                        isFormLocked && styles.btnDisabled,
                      ]}>
                      <Text style={styles.qrScanBtnText}>
                        {qrVerifiedCode
                          ? 'Pindai Ulang QR Code Sesi'
                          : 'Buka Pemindai QR Code'}
                      </Text>
                    </Pressable>

                    {qrVerifiedCode ? (
                      <View style={styles.qrVerifiedBox}>
                        <Text style={styles.qrVerifiedTitle}>QR Code Terbaca ({qrVerifiedCode})</Text>
                      </View>
                    ) : null}

                    {qrError ? (
                      <View style={styles.qrErrorBox}>
                        <Text style={styles.qrErrorText}>{qrError}</Text>
                        {Platform.OS !== 'web' && cameraPermission?.granted === false ? (
                          <Pressable
                            onPress={() => {
                              openDeviceLocationSettings();
                            }}>
                            <Text style={styles.qrErrorLink}>Buka Pengaturan Kamera</Text>
                          </Pressable>
                        ) : null}
                      </View>
                    ) : null}
                  </View>
                )}

                <View style={styles.inputGroup}>
                  {/* Input opsional catatan kehadiran praktikan */}
                  <Text style={styles.inputLabel}>Catatan Kehadiran (Opsional)</Text>
                  <TextInput
                    style={styles.textInput}
                    placeholder="Mis. Meja Lab 05, perangkat siap praktikum"
                    placeholderTextColor="#94A3B8"
                    value={catatan}
                    onChangeText={setCatatan}
                    editable={!isFormLocked}
                  />
                </View>

                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: agreementChecked }}
                  onPress={() => !isFormLocked && setAgreementChecked((v) => !v)}
                  style={styles.checkboxRow}>
                  {/* Kotak centang pernyataan kehadiran fisik di ruang laboratorium */}
                  <View
                    style={[
                      styles.checkboxBox,
                      agreementChecked && styles.checkboxBoxChecked,
                    ]}>
                    {agreementChecked ? <View style={styles.checkboxInner} /> : null}
                  </View>
                  <Text style={styles.checkboxText}>
                    Saya hadir di ruang laboratorium.
                  </Text>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Kirim Presensi Kehadiran"
                  onPress={() => setConfirmVisible(true)}
                  disabled={isSubmitDisabled}
                  style={({ pressed }) => [
                    styles.submitBtn,
                    isSubmitDisabled && styles.submitBtnDisabled,
                    pressed && !isSubmitDisabled && styles.btnPressed,
                  ]}>
                  {/* Tombol utama untuk membuka modal konfirmasi pengiriman presensi */}
                  <Text
                    style={[
                      styles.submitBtnText,
                      isSubmitDisabled && styles.submitBtnTextDisabled,
                    ]}>
                    {submitButtonLabel}
                  </Text>
                </Pressable>
              </View>
            </>
          )}
        </View>
      </ScrollView>

      {/* Modal Pemindai Kamera QR Code */}
      <Modal
        visible={qrModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setQrModalVisible(false)}>
        {/* Modal kamera belakang untuk memindai QR Code sesi aktif milik Asprak */}
        <View style={styles.qrModalBackdrop}>
          <View style={styles.qrModalCard}>
            <View style={styles.qrModalHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.qrModalTitle}>Pindai QR Code Presensi</Text>
                <Text style={styles.qrModalSub}>
                  Arahkan kotak bidik ke QR Code aktif milik Asprak
                </Text>
              </View>
              <Pressable
                onPress={() => setQrModalVisible(false)}
                style={styles.qrModalCloseBtn}>
                <Text style={styles.qrModalCloseText}>✕</Text>
              </Pressable>
            </View>

            <View style={styles.cameraContainer}>
              <CameraView
                style={styles.cameraView}
                facing="back"
                barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                onBarcodeScanned={handleBarcodeScanned}
              />
              <View style={styles.scannerOverlayFrame} pointerEvents="none" />
            </View>

            <Pressable
              onPress={() => setQrModalVisible(false)}
              style={styles.qrModalCancelBtn}>
              <Text style={styles.qrModalCancelText}>Batal & Kembali</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* Modal Konfirmasi Presensi */}
      <ConfirmationModal
        visible={confirmVisible}
        title="Konfirmasi Presensi"
        confirmText="Ya, Catat Kehadiran"
        cancelText="Batal"
        confirmVariant="primary"
        isLoading={submitting}
        onConfirm={handleConfirmPresensi}
        onCancel={() => !submitting && setConfirmVisible(false)}>
        {/* Ringkasan data praktikan, sesi, lokasi lab, dan metode verifikasi sebelum dikirim */}
        <View style={styles.summaryBox}>
          <View style={styles.summaryRow}>
            <Text style={styles.summaryLabel}>Praktikan:</Text>
            <Text style={styles.summaryVal}>
              {userDoc?.nama} ({userDoc?.nim ?? '-'})
            </Text>
          </View>
          <View style={styles.summaryRow}>
            <Text style={styles.summaryLabel}>Sesi:</Text>
            <Text style={styles.summaryVal}>
              {activeSession.praktikum} ({activeSession.kelas})
            </Text>
          </View>
          <View style={styles.summaryRow}>
            <Text style={styles.summaryLabel}>Lokasi Lab:</Text>
            <Text style={styles.summaryVal}>
              {resolvedLab?.nama ?? activeSession.ruang}
              {locationResult?.distanceMeters !== undefined
                ? ` (${formatDistanceMeters(locationResult.distanceMeters)})`
                : ''}
            </Text>
          </View>
          <View style={styles.summaryRow}>
            <Text style={styles.summaryLabel}>Metode:</Text>
            <Text style={styles.summaryVal}>
              {verificationMode === 'qr-location'
                ? 'QR Code + GPS Geofencing'
                : `Kode ${kodeInput.trim()} + GPS Geofencing`}
            </Text>
          </View>
        </View>
      </ConfirmationModal>

      {/* Error Feedback Modal */}
      <ConfirmationModal
        visible={errorMessage !== null}
        title="Presensi Tidak Berhasil"
        description={errorMessage ?? ''}
        confirmText="Mengerti"
        cancelText="Tutup"
        confirmVariant="danger"
        onConfirm={() => setErrorMessage(null)}
        onCancel={() => setErrorMessage(null)}
      />

      {/* Success Modal */}
      <ConfirmationModal
        visible={successMessage !== null}
        title="Presensi Berhasil Tercatat"
        description={successMessage ?? ''}
        confirmText="Lihat Riwayat Presensi"
        cancelText="Tetap di Sini"
        confirmVariant="primary"
        onConfirm={() => {
          setSuccessMessage(null);
          router.push('/praktikan/riwayat');
        }}
        onCancel={() => setSuccessMessage(null)}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  // Kumpulan gaya tata letak untuk layar presensi, pemilih sesi, kartu verifikasi, modal QR, dan konfirmasi
  container: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  loadingScreen: {
    flex: 1,
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    padding: 20,
  },
  loadingText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#64748B',
  },
  scrollContent: {
    paddingHorizontal: Platform.OS === 'web' ? 20 : 14,
    paddingTop: 18,
    paddingBottom: Platform.OS === 'web' ? 104 : 36,
  },
  contentWrap: {
    width: '100%',
    maxWidth: 960,
    alignSelf: 'center',
    gap: 14,
  },
  pageHeader: {
    gap: 6,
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
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
  },
  eyebrowBadge: {
    backgroundColor: '#FFF7ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 20,
  },
  eyebrowText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#EA580C',
    letterSpacing: 0.7,
  },
  liveTag: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 20,
  },
  liveTagText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#C2410C',
  },
  pageTitle: {
    fontSize: 22,
    fontWeight: '700',
    color: '#0F172A',
    lineHeight: 28,
  },
  pageSubtitle: {
    fontSize: 13,
    color: '#64748B',
    lineHeight: 19,
  },
  selectorCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 10,
  },
  selectorHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  selectorTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0F172A',
  },
  selectorCount: {
    fontSize: 12,
    fontWeight: '600',
    color: '#64748B',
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
  dropdownItemBadges: {
    flexDirection: 'column',
    alignItems: 'flex-end',
    gap: 4,
    flexShrink: 0,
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
  sessionStatusPill: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 8,
  },
  pillOpen: {
    backgroundColor: '#DCFCE7',
  },
  pillWait: {
    backgroundColor: '#FEF3C7',
  },
  pillExcused: {
    backgroundColor: '#DBEAFE',
  },
  pillClosed: {
    backgroundColor: '#FEE2E2',
  },
  sessionStatusPillText: {
    fontSize: 9.5,
    fontWeight: '700',
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 12,
  },
  sessionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 10,
  },
  headerBadges: {
    flexDirection: 'column',
    alignItems: 'flex-end',
    gap: 5,
    flexShrink: 0,
  },
  praktikumName: {
    flex: 1,
    flexShrink: 1,
    fontSize: 16.5,
    fontWeight: '700',
    color: '#0F172A',
    lineHeight: 22,
  },
  kelasChip: {
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  kelasChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
  },
  materiBox: {
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 2,
  },
  materiLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#64748B',
  },
  materiContent: {
    fontSize: 13,
    fontWeight: '600',
    color: '#1E293B',
    lineHeight: 18,
  },
  metaGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  metaCell: {
    flexBasis: '47%',
    flexGrow: 1,
    flexShrink: 0,
    minWidth: 140,
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 2,
  },
  metaLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748B',
  },
  metaValue: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#0F172A',
  },
  verifiedCard: {
    backgroundColor: '#F0FDF4',
    borderRadius: 14,
    padding: 18,
    borderWidth: 1,
    borderColor: '#BBF7D0',
    gap: 10,
  },
  verifiedBadge: {
    alignSelf: 'flex-start',
    backgroundColor: '#16A34A',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 20,
  },
  verifiedBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: 0.5,
  },
  verifiedTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: '#14532D',
  },
  verifiedSub: {
    fontSize: 13,
    fontWeight: '600',
    color: '#166534',
  },
  snapshotBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: '#BBF7D0',
    gap: 4,
  },
  snapshotTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#15803D',
    marginBottom: 2,
  },
  snapshotRow: {
    fontSize: 12,
    fontWeight: '600',
    color: '#334155',
  },
  excusedCard: {
    backgroundColor: '#EFF6FF',
    borderRadius: 14,
    padding: 18,
    borderWidth: 1,
    borderColor: '#BFDBFE',
    gap: 10,
  },
  excusedBadge: {
    alignSelf: 'flex-start',
    backgroundColor: '#1D4ED8',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 20,
  },
  excusedBadgeText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 0.4,
  },
  excusedTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#1E3A8A',
  },
  excusedDesc: {
    fontSize: 13,
    color: '#1E40AF',
    lineHeight: 19,
  },
  leaveBlockedCard: {
    backgroundColor: '#FFFBEB',
    borderRadius: 14,
    padding: 18,
    borderWidth: 1,
    borderColor: '#FDE68A',
    gap: 10,
  },
  leaveBlockedTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#92400E',
  },
  leaveBlockedDesc: {
    fontSize: 13,
    color: '#78350F',
    lineHeight: 19,
  },
  warningCard: {
    backgroundColor: '#FFFBEB',
    borderRadius: 14,
    padding: 18,
    borderWidth: 1,
    borderColor: '#FDE68A',
    gap: 10,
  },
  warningTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#B45309',
  },
  warningDesc: {
    fontSize: 13,
    color: '#78350F',
    lineHeight: 19,
  },
  leaveShortcutBtn: {
    minHeight: 44,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: '#EA580C',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  leaveShortcutText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#EA580C',
  },
  dangerCard: {
    backgroundColor: '#FEF2F2',
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: '#FECACA',
    gap: 6,
  },
  dangerTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#B91C1C',
  },
  dangerDesc: {
    fontSize: 13,
    color: '#991B1B',
    lineHeight: 19,
  },
  secondaryActionBtn: {
    minHeight: 44,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  secondaryActionBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0F172A',
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0F172A',
  },
  modeSwitchRow: {
    flexDirection: 'row',
    backgroundColor: '#F1F5F9',
    borderRadius: 10,
    padding: 4,
    gap: 4,
  },
  modeBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  modeBtnActive: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  modeBtnText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: '#64748B',
  },
  modeBtnTextActive: {
    color: '#EA580C',
    fontWeight: '700',
  },
  inputGroup: {
    gap: 6,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  inputLabel: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
    color: '#1E293B',
  },
  requiredTag: {
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  requiredTagText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#475569',
  },
  codeInput: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 18,
    fontWeight: '700',
    color: '#0F172A',
    letterSpacing: 4,
    minHeight: 48,
  },
  codeInputEmpty: {
    fontSize: 14,
    fontWeight: '500',
    letterSpacing: 0,
  },
  textInput: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13.5,
    color: '#0F172A',
    minHeight: 44,
  },
  helperText: {
    fontSize: 12,
    color: '#64748B',
    lineHeight: 17,
  },
  qrSection: {
    gap: 10,
  },
  qrScanBtn: {
    minHeight: 46,
    borderRadius: 10,
    backgroundColor: '#0F172A',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  qrScanBtnText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  qrVerifiedBox: {
    backgroundColor: '#F0FDF4',
    borderWidth: 1,
    borderColor: '#BBF7D0',
    borderRadius: 10,
    padding: 12,
    gap: 3,
  },
  qrVerifiedTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#15803D',
  },
  qrVerifiedMeta: {
    fontSize: 12,
    color: '#166534',
    lineHeight: 17,
  },
  qrErrorBox: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 10,
    padding: 10,
    gap: 6,
  },
  qrErrorText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#B91C1C',
    lineHeight: 17,
  },
  qrErrorLink: {
    fontSize: 12,
    fontWeight: '700',
    color: '#DC2626',
  },
  checkboxRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingVertical: 4,
  },
  checkboxBox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.8,
    borderColor: '#CBD5E1',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  checkboxBoxChecked: {
    borderColor: '#EA580C',
    backgroundColor: '#FFF7ED',
  },
  checkboxInner: {
    width: 11,
    height: 11,
    borderRadius: 3,
    backgroundColor: '#EA580C',
  },
  checkboxText: {
    flex: 1,
    fontSize: 12.5,
    color: '#334155',
    lineHeight: 18,
  },
  submitBtn: {
    minHeight: 48,
    borderRadius: 10,
    backgroundColor: '#EA580C',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  submitBtnDisabled: {
    backgroundColor: '#E2E8F0',
  },
  submitBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  submitBtnTextDisabled: {
    color: '#64748B',
  },
  btnPressed: {
    opacity: 0.85,
  },
  btnDisabled: {
    opacity: 0.55,
  },
  qrModalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.78)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  qrModalCard: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  qrModalHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    gap: 10,
  },
  qrModalTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0F172A',
  },
  qrModalSub: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 2,
  },
  qrModalCloseBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  qrModalCloseText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#475569',
  },
  cameraContainer: {
    width: '100%',
    height: 300,
    backgroundColor: '#0F172A',
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cameraView: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  scannerOverlayFrame: {
    width: 200,
    height: 200,
    borderRadius: 16,
    borderWidth: 2.5,
    borderColor: '#EA580C',
    backgroundColor: 'transparent',
  },
  qrModalCancelBtn: {
    minHeight: 46,
    margin: 14,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  qrModalCancelText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#334155',
  },
  summaryBox: {
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 6,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 10,
  },
  summaryLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#64748B',
  },
  summaryVal: {
    flex: 1,
    textAlign: 'right',
    fontSize: 12,
    fontWeight: '700',
    color: '#0F172A',
  },
});
