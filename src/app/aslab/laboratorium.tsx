import { router, type Href } from 'expo-router';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { notifyHeaderScroll } from '@/utils/header-scroll';
import {
  ActivityIndicator,
  Animated,
  FlatList,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';

import { ConfirmationModal } from '@/components/confirmation-modal';
import { CreateCourseModal } from '@/components/create-course-modal';
import { EmptyState } from '@/components/empty-state';
import { MetricsGrid, type MetricGridItem } from '@/components/metrics-grid';
import { PaginationControls } from '@/components/pagination-controls';
import {
  DEFAULT_COURSE_SEMESTER,
  DEFAULT_FINE_AMOUNT,
  DEFAULT_GRACE_MINUTES,
  DEFAULT_RADIUS_METER,
} from '@/constants/praktikum-config';
import { Colors } from '@/constants/theme';
import { useAuth } from '@/context/auth-context';
import { DEFAULT_PAGE_SIZE, usePagination } from '@/hooks/use-pagination';
import {
  createCourse,
  ensureDefaultCourse,
  subscribeManagedCourses,
} from '@/services/course-service';
import { subscribeAllActiveMembers } from '@/services/lab-member-service';
import { createLab, deleteLab, subscribeLabs, updateLab } from '@/services/lab-service';
import {
  getCurrentDeviceLocation,
  openDeviceLocationSettings,
} from '@/services/location-service';
import type { CourseDocument, LabLocationDocument, LabMemberDocument } from '@/types/praktikum';
import { formatRupiah } from '@/utils/format';

export default function AslabLaboratoriumScreen() {
  const { userDoc } = useAuth();
  const [courses, setCourses] = useState<CourseDocument[]>([]);
  const [selectedCourseId, setSelectedCourseId] = useState<string>('ALL');
  const [selectedLabId, setSelectedLabId] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [labs, setLabs] = useState<LabLocationDocument[]>([]);
  const [members, setMembers] = useState<LabMemberDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [bannerMsg, setBannerMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  // Modal Tambah/Edit
  const [formVisible, setFormVisible] = useState(false);
  const [editingLab, setEditingLab] = useState<LabLocationDocument | null>(null);
  const [courseIdInput, setCourseIdInput] = useState('');
  const [nama, setNama] = useState('');
  const [kode, setKode] = useState('');
  const [gedung, setGedung] = useState('');
  const [kapasitasText, setKapasitasText] = useState('');
  const [kelasText, setKelasText] = useState('');
  const [latText, setLatText] = useState('-7.048036');
  const [lngText, setLngText] = useState('110.440912');
  const [radiusText, setRadiusText] = useState(String(DEFAULT_RADIUS_METER));
  const [graceText, setGraceText] = useState(String(DEFAULT_GRACE_MINUTES));
  const [fineText, setFineText] = useState(String(DEFAULT_FINE_AMOUNT));
  const [deskripsi, setDeskripsi] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // GPS
  const [capturingGps, setCapturingGps] = useState(false);
  const [gpsNotice, setGpsNotice] = useState<string | null>(null);
  const [gpsNeedsSettings, setGpsNeedsSettings] = useState(false);

  // Delete / Nonaktifkan modal
  const [deleteTarget, setDeleteTarget] = useState<LabLocationDocument | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deactivateOffer, setDeactivateOffer] = useState<string | null>(null);

  // Modal Tambah Mata Kuliah & tambah MK inline di form lab
  const [courseModalVisible, setCourseModalVisible] = useState(false);
  const [inlineCourseVisible, setInlineCourseVisible] = useState(false);
  const [inlineCourseKode, setInlineCourseKode] = useState('');
  const [inlineCourseNama, setInlineCourseNama] = useState('');
  const [inlineCourseSemester, setInlineCourseSemester] = useState(DEFAULT_COURSE_SEMESTER);
  const [savingInlineCourse, setSavingInlineCourse] = useState(false);
  const [inlineCourseError, setInlineCourseError] = useState<string | null>(null);

  useEffect(() => {
    if (!userDoc?.uid) return;
    void ensureDefaultCourse(userDoc.uid).catch(() => {});

    const unsubCourses = subscribeManagedCourses(
      userDoc.uid,
      userDoc.managedCourseIds,
      (list) => setCourses(list)
    );
    const unsubLabs = subscribeLabs(
      (list) => {
        setLabs(list);
        setLoading(false);
      },
      () => setLoading(false)
    );
    const unsubMembers = subscribeAllActiveMembers((list) => setMembers(list));

    return () => {
      unsubCourses();
      unsubLabs();
      unsubMembers();
    };
  }, [userDoc?.uid, userDoc?.managedCourseIds]);

  const effectiveManagedCourseIds = useMemo(() => {
    const base = userDoc?.managedCourseIds ?? [];
    if (base.length === 0) return [];
    const merged = new Set(base);
    courses.forEach((c) => merged.add(c.id));
    return Array.from(merged);
  }, [userDoc?.managedCourseIds, courses]);

  const courseScopedLabs = useMemo(() => {
    const managedSet = new Set(effectiveManagedCourseIds);
    return labs.filter((lab) => {
      if (selectedCourseId === 'ALL') {
        if (managedSet.size > 0 && lab.courseId && !managedSet.has(lab.courseId)) {
          return false;
        }
        return true;
      }
      return lab.courseId === selectedCourseId;
    });
  }, [labs, selectedCourseId, effectiveManagedCourseIds]);

  const effectiveSelectedLabId = useMemo(
    () =>
      selectedLabId !== 'ALL' && courseScopedLabs.some((l) => l.id === selectedLabId)
        ? selectedLabId
        : 'ALL',
    [courseScopedLabs, selectedLabId]
  );

  const filteredLabs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return courseScopedLabs.filter((lab) => {
      if (effectiveSelectedLabId !== 'ALL' && lab.id !== effectiveSelectedLabId) return false;
      if (statusFilter === 'active' && !lab.isActive) return false;
      if (statusFilter === 'inactive' && lab.isActive) return false;
      if (!q) return true;
      return (
        lab.nama.toLowerCase().includes(q) ||
        lab.kode.toLowerCase().includes(q) ||
        lab.gedung.toLowerCase().includes(q) ||
        (lab.courseNama ?? '').toLowerCase().includes(q)
      );
    });
  }, [courseScopedLabs, effectiveSelectedLabId, statusFilter, searchQuery]);

  const listRef = useRef<FlatList<LabLocationDocument>>(null);
  const pagination = usePagination(
    filteredLabs,
    DEFAULT_PAGE_SIZE,
    `${selectedCourseId}:${effectiveSelectedLabId}:${statusFilter}:${searchQuery}`
  );

  const metrics: MetricGridItem[] = useMemo(() => {
    const labIdSet = new Set(filteredLabs.map((l) => l.id));
    const scopedMembers = members.filter((m) => labIdSet.has(m.labId));
    const totalPraktikan = scopedMembers.filter((m) => m.role === 'praktikan').length;
    const totalAsprak = scopedMembers.filter((m) => m.role === 'asprak').length;
    const activeLabs = filteredLabs.filter((l) => l.isActive).length;

    return [
      { key: 'total', label: 'Total Lab', value: filteredLabs.length, tone: 'primary' },
      { key: 'praktikan', label: 'Total Praktikan', value: totalPraktikan, tone: 'warning' },
      { key: 'asprak', label: 'Total Asprak', value: totalAsprak, tone: 'info' },
      { key: 'active', label: 'Lab Aktif', value: activeLabs, tone: 'success' },
    ];
  }, [filteredLabs, members]);

  const openCreateModal = () => {
    const defaultCourse =
      (selectedCourseId !== 'ALL'
        ? courses.find((c) => c.id === selectedCourseId)
        : courses[0]) ?? null;
    setEditingLab(null);
    setCourseIdInput(defaultCourse?.id ?? '');
    setNama('');
    setKode('');
    setGedung('Gedung E FSM UNDIP');
    setKapasitasText('');
    setKelasText('');
    setLatText('-7.049120');
    setLngText('110.440820');
    setRadiusText(String(DEFAULT_RADIUS_METER));
    setGraceText(String(DEFAULT_GRACE_MINUTES));
    setFineText(String(DEFAULT_FINE_AMOUNT));
    setDeskripsi('');
    setIsActive(true);
    setFormError(null);
    setGpsNotice(null);
    setGpsNeedsSettings(false);
    setInlineCourseVisible(false);
    setInlineCourseKode('');
    setInlineCourseNama('');
    setInlineCourseSemester(DEFAULT_COURSE_SEMESTER);
    setInlineCourseError(null);
    setFormVisible(true);
  };

  const openEditModal = (lab: LabLocationDocument) => {
    setEditingLab(lab);
    setCourseIdInput(lab.courseId ?? courses[0]?.id ?? '');
    setNama(lab.nama);
    setKode(lab.kode);
    setGedung(lab.gedung);
    setKapasitasText(lab.kapasitas ? String(lab.kapasitas) : '');
    setKelasText(lab.kelas ?? '');
    setLatText(String(lab.latitude));
    setLngText(String(lab.longitude));
    setRadiusText(String(lab.radiusMeter));
    setGraceText(String(lab.graceMinutes ?? DEFAULT_GRACE_MINUTES));
    setFineText(String(lab.fineAmount ?? DEFAULT_FINE_AMOUNT));
    setDeskripsi(lab.deskripsi ?? '');
    setIsActive(lab.isActive);
    setFormError(null);
    setGpsNotice(null);
    setGpsNeedsSettings(false);
    setInlineCourseVisible(false);
    setInlineCourseError(null);
    setFormVisible(true);
  };

  const handleSaveInlineCourse = async () => {
    if (!userDoc?.uid) return;
    setInlineCourseError(null);
    setSavingInlineCourse(true);
    try {
      const created = await createCourse({
        kode: inlineCourseKode,
        nama: inlineCourseNama,
        semester: inlineCourseSemester,
        aslabUid: userDoc.uid,
      });
      setCourseIdInput(created.id);
      setInlineCourseVisible(false);
      setInlineCourseKode('');
      setInlineCourseNama('');
      setInlineCourseSemester(DEFAULT_COURSE_SEMESTER);
    } catch (err) {
      setInlineCourseError(
        err instanceof Error ? err.message : 'Gagal menambahkan mata kuliah baru.'
      );
    } finally {
      setSavingInlineCourse(false);
    }
  };

  const handleCaptureLocation = async () => {
    setCapturingGps(true);
    setGpsNotice(null);
    setGpsNeedsSettings(false);
    setFormError(null);
    const loc = await getCurrentDeviceLocation({ requestPermission: true });
    setCapturingGps(false);

    if (loc.status === 'ready' && loc.latitude !== undefined && loc.longitude !== undefined) {
      setLatText(loc.latitude.toFixed(6));
      setLngText(loc.longitude.toFixed(6));
      setGpsNotice(
        `Koordinat GPS terambil${
          loc.accuracy !== undefined ? ` (akurasi +/- ${Math.round(loc.accuracy)} m)` : ''
        }.`
      );
    } else {
      setGpsNotice(loc.message);
      setGpsNeedsSettings(
        Platform.OS !== 'web' &&
          (loc.status === 'permission_denied' || loc.status === 'services_disabled')
      );
    }
  };

  const handleSave = async () => {
    if (!userDoc?.uid) return;
    setFormError(null);

    const lat = Number(latText.replace(',', '.').trim());
    const lng = Number(lngText.replace(',', '.').trim());
    const radiusMeter = Number(radiusText.trim());
    const graceMinutes = Number(graceText.trim());
    const fineAmount = Number(fineText.replace(/[.\s]/g, '').trim());
    const kapasitas = kapasitasText.trim() ? Number(kapasitasText.trim()) : undefined;
    const chosenCourse = courses.find((c) => c.id === courseIdInput);

    setSaving(true);
    try {
      const payload = {
        courseId: chosenCourse?.id ?? (courseIdInput || undefined),
        courseNama: chosenCourse?.nama,
        nama,
        kode,
        gedung,
        latitude: lat,
        longitude: lng,
        radiusMeter,
        graceMinutes,
        fineAmount,
        kapasitas,
        kelas: kelasText.trim() || undefined,
        deskripsi,
        isActive,
      };

      if (editingLab) {
        await updateLab(editingLab.id, payload, userDoc.uid);
        setBannerMsg({ type: 'success', text: `Laboratorium "${nama.trim()}" berhasil diperbarui.` });
      } else {
        await createLab(payload, userDoc.uid);
        setBannerMsg({ type: 'success', text: `Laboratorium "${nama.trim()}" berhasil ditambahkan.` });
      }
      setFormVisible(false);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Gagal menyimpan data laboratorium.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDeleteOrDeactivate = async () => {
    if (!deleteTarget || !userDoc?.uid) return;
    setDeleting(true);
    try {
      if (deactivateOffer) {
        await updateLab(deleteTarget.id, { isActive: false }, userDoc.uid);
        setBannerMsg({
          type: 'success',
          text: `Laboratorium "${deleteTarget.nama}" dinonaktifkan agar histori tetap aman.`,
        });
        setDeleteTarget(null);
        setDeactivateOffer(null);
      } else {
        await deleteLab(deleteTarget.id);
        setBannerMsg({
          type: 'success',
          text: `Laboratorium "${deleteTarget.nama}" berhasil dihapus.`,
        });
        setDeleteTarget(null);
      }
    } catch (error) {
      setDeactivateOffer(error instanceof Error ? error.message : 'Gagal menghapus lab.');
    } finally {
      setDeleting(false);
    }
  };

  const renderLabCard = ({ item }: { item: LabLocationDocument }) => (
    <View style={styles.labCard}>
      <View style={styles.labTitleWrap}>
        <View style={styles.kodeRow}>
          <View style={styles.kodeChip}>
            <Text style={styles.kodeChipText}>{item.kode}</Text>
          </View>
          <View
            style={[
              styles.statusBadge,
              item.isActive ? styles.statusActive : styles.statusInactive,
            ]}>
            <Text
              style={[
                styles.statusText,
                item.isActive ? styles.statusActiveText : styles.statusInactiveText,
              ]}>
              {item.isActive ? 'Aktif' : 'Nonaktif'}
            </Text>
          </View>
          {item.courseNama ? (
            <Text style={styles.courseTag} numberOfLines={1}>
              {item.courseNama}
            </Text>
          ) : null}
        </View>
        <Text style={styles.labName}>{item.nama}</Text>
        <Text style={styles.labBuilding}>{item.gedung}</Text>
      </View>

      <View style={styles.specGrid}>
        <View style={styles.specBox}>
          <Text style={styles.specLabel}>Radius Presensi</Text>
          <Text style={styles.specValue}>{item.radiusMeter} m</Text>
        </View>
        <View style={styles.specBox}>
          <Text style={styles.specLabel}>Toleransi Telat</Text>
          <Text style={styles.specValue}>{item.graceMinutes ?? DEFAULT_GRACE_MINUTES} mnt</Text>
        </View>
        <View style={styles.specBox}>
          <Text style={styles.specLabel}>Denda Tetap</Text>
          <Text style={[styles.specValue, { color: '#B45309' }]}>
            {formatRupiah(item.fineAmount ?? DEFAULT_FINE_AMOUNT)}
          </Text>
        </View>
        <View style={styles.specBox}>
          <Text style={styles.specLabel}>Kapasitas / Kelas</Text>
          <Text style={styles.specValue}>
            {item.kapasitas ? `${item.kapasitas} mhs` : '-'}
            {item.kelas ? ` (${item.kelas})` : ''}
          </Text>
        </View>
      </View>

      <Text style={styles.coordText}>
        Koordinat: {item.latitude.toFixed(6)}, {item.longitude.toFixed(6)}
      </Text>

      <View style={styles.actionRow}>
        <Pressable
          style={({ pressed }) => [styles.btnSecondary, pressed && styles.pressed]}
          onPress={() => openEditModal(item)}>
          <Text style={styles.btnSecondaryText}>Edit Konfigurasi</Text>
        </Pressable>
        <Pressable
          style={({ pressed }) => [styles.btnDangerOutline, pressed && styles.pressed]}
          onPress={() => {
            setDeactivateOffer(null);
            setDeleteTarget(item);
          }}>
          <Text style={styles.btnDangerOutlineText}>Hapus / Nonaktifkan</Text>
        </Pressable>
      </View>
    </View>
  );

  return (
    <View style={styles.root}>
      <View style={styles.stickySearchWrap}>
        <TextInput
          style={styles.searchInput}
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder="Cari nama lab, kode lab, atau gedung..."
          placeholderTextColor="#94A3B8"
        />
      </View>
      <Animated.View style={[{ flex: 1 }, pagination.transitionStyle]}>
        <FlatList
          ref={listRef}
          data={pagination.paginatedItems}
          extraData={`${selectedCourseId}:${effectiveSelectedLabId}:${statusFilter}:${searchQuery}:${pagination.page}:${courses.length}:${courseScopedLabs.length}`}
          initialNumToRender={DEFAULT_PAGE_SIZE}
          maxToRenderPerBatch={DEFAULT_PAGE_SIZE}
          windowSize={5}
          keyboardShouldPersistTaps="handled"
          removeClippedSubviews={false}
          keyExtractor={(item) => item.id}
          renderItem={renderLabCard}
          ListFooterComponent={
            <PaginationControls
              page={pagination.page}
              totalPages={pagination.totalPages}
              totalItems={pagination.totalItems}
              startIndex={pagination.startIndex}
              endIndex={pagination.endIndex}
              accentColor={Colors.aslabAccent}
              itemLabel="laboratorium"
              onPageChange={(next) => pagination.setPageAndScrollTop(next, listRef)}
            />
          }
        contentContainerStyle={styles.listContent}
        onScroll={(e) => notifyHeaderScroll(e.nativeEvent.contentOffset.y)}
        scrollEventThrottle={16}
        ListHeaderComponent={
          <View style={styles.headerBlock}>
            <Text style={styles.screenTitle}>Manajemen Laboratorium</Text>

            <View style={styles.topButtonRow}>
              <Pressable
                style={({ pressed }) => [styles.btnPrimary, pressed && styles.pressed]}
                onPress={openCreateModal}>
                <Text style={styles.btnPrimaryText}>+ Tambah Lab</Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [styles.btnOutlineIndigo, pressed && styles.pressed]}
                onPress={() => setCourseModalVisible(true)}>
                <Text style={styles.btnOutlineIndigoText}>+ Mata Kuliah</Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [styles.btnOutlineIndigo, pressed && styles.pressed]}
                onPress={() => router.push('/aslab/impor-lab' as Href)}>
                <Text style={styles.btnOutlineIndigoText}>Impor Lab</Text>
              </Pressable>
            </View>

            {bannerMsg ? (
              <View
                style={[
                  styles.bannerBox,
                  bannerMsg.type === 'success' ? styles.bannerSuccess : styles.bannerError,
                ]}>
                <Text
                  style={[
                    styles.bannerText,
                    bannerMsg.type === 'success'
                      ? styles.bannerSuccessText
                      : styles.bannerErrorText,
                  ]}>
                  {bannerMsg.text}
                </Text>
              </View>
            ) : null}

            <MetricsGrid items={metrics} accentColor={Colors.aslabAccent} />

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.filterChipRow}>
              <Pressable
                style={[styles.filterChip, selectedCourseId === 'ALL' && styles.filterChipActive]}
                onPress={() => setSelectedCourseId('ALL')}>
                <Text
                  style={[
                    styles.filterChipText,
                    selectedCourseId === 'ALL' && styles.filterChipTextActive,
                  ]}>
                  Semua Mata Kuliah
                </Text>
              </Pressable>
              {courses.map((c) => {
                const active = selectedCourseId === c.id;
                return (
                  <Pressable
                    key={c.id}
                    style={[styles.filterChip, active && styles.filterChipActive]}
                    onPress={() => setSelectedCourseId(c.id)}>
                    <Text
                      style={[
                        styles.filterChipText,
                        active && styles.filterChipTextActive,
                      ]}>
                      {c.kode} - {c.nama}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.filterChipRow}>
              <Pressable
                style={[styles.filterChip, effectiveSelectedLabId === 'ALL' && styles.filterChipActive]}
                onPress={() => setSelectedLabId('ALL')}>
                <Text
                  style={[
                    styles.filterChipText,
                    effectiveSelectedLabId === 'ALL' && styles.filterChipTextActive,
                  ]}>
                  Semua Lab ({courseScopedLabs.length})
                </Text>
              </Pressable>
              {courseScopedLabs.map((lab) => {
                const active = effectiveSelectedLabId === lab.id;
                return (
                  <Pressable
                    key={lab.id}
                    style={[styles.filterChip, active && styles.filterChipActive]}
                    onPress={() => setSelectedLabId(lab.id)}>
                    <Text
                      style={[
                        styles.filterChipText,
                        active && styles.filterChipTextActive,
                      ]}>
                      {lab.nama}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.filterChipRow}>
              {(
                [
                  { key: 'all', label: 'Semua Status' },
                  { key: 'active', label: 'Lab Aktif' },
                  { key: 'inactive', label: 'Nonaktif' },
                ] as const
              ).map((st) => {
                const active = statusFilter === st.key;
                return (
                  <Pressable
                    key={st.key}
                    style={[styles.filterChip, active && styles.filterChipActive]}
                    onPress={() => setStatusFilter(st.key)}>
                    <Text
                      style={[
                        styles.filterChipText,
                        active && styles.filterChipTextActive,
                      ]}>
                      {st.label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        }
        ListEmptyComponent={
          loading ? (
            <View style={styles.loadingBox}>
              <ActivityIndicator size="large" color={Colors.aslabAccent} />
              <Text style={styles.loadingLabel}>Memuat daftar laboratorium...</Text>
            </View>
          ) : (
            <EmptyState
              title="Belum Ada Laboratorium"
              message="Tambahkan laboratorium pertama atau gunakan Impor Lab untuk membuat beberapa lab sekaligus."
              actionText="Tambah Lab Sekarang"
              onAction={openCreateModal}
            />
          )
        }
        />
      </Animated.View>

      <Modal
        visible={formVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setFormVisible(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {editingLab ? 'Edit Konfigurasi Lab' : 'Tambah Laboratorium Baru'}
              </Text>
              <Pressable onPress={() => setFormVisible(false)} style={styles.closeBtn}>
                <Text style={styles.closeBtnText}>Tutup</Text>
              </Pressable>
            </View>

            <ScrollView style={styles.modalScroll} contentContainerStyle={styles.modalBody}>
              {formError ? (
                <View style={[styles.bannerBox, styles.bannerError]}>
                  <Text style={[styles.bannerText, styles.bannerErrorText]}>{formError}</Text>
                </View>
              ) : null}

              <View style={styles.fieldGroup}>
                <Text style={styles.label}>Mata Kuliah</Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.filterChipRow}>
                  {courses.map((c) => {
                    const active = courseIdInput === c.id;
                    return (
                      <Pressable
                        key={c.id}
                        style={[styles.filterChip, active && styles.filterChipActive]}
                        onPress={() => setCourseIdInput(c.id)}>
                        <Text
                          style={[
                            styles.filterChipText,
                            active && styles.filterChipTextActive,
                          ]}>
                          {c.kode} - {c.nama}
                        </Text>
                      </Pressable>
                    );
                  })}
                  <Pressable
                    style={[
                      styles.filterChip,
                      {
                        borderStyle: 'dashed',
                        borderColor: Colors.aslabAccent,
                        backgroundColor: Colors.aslabTint,
                      },
                    ]}
                    onPress={() => {
                      setInlineCourseError(null);
                      setInlineCourseVisible((prev) => !prev);
                    }}>
                    <Text style={[styles.filterChipText, { color: Colors.aslabAccent }]}>
                      {inlineCourseVisible ? 'Tutup Form MK' : '+ Tambah Mata Kuliah'}
                    </Text>
                  </Pressable>
                </ScrollView>

                {inlineCourseVisible ? (
                  <View style={styles.inlineCoursePanel}>
                    <Text style={styles.inlineCourseTitle}>
                      Buat Mata Kuliah Baru (Selain PPK)
                    </Text>
                    {inlineCourseError ? (
                      <Text style={styles.inlineCourseErrorText}>{inlineCourseError}</Text>
                    ) : null}
                    <View style={styles.rowTwo}>
                      <View style={styles.flexOne}>
                        <Text style={styles.label}>Kode MK *</Text>
                        <TextInput
                          style={styles.input}
                          value={inlineCourseKode}
                          onChangeText={(val) => setInlineCourseKode(val.toUpperCase())}
                          autoCapitalize="characters"
                          placeholder="PAIK6020 / JARKOM"
                          placeholderTextColor="#94A3B8"
                        />
                      </View>
                      <View style={styles.flexOne}>
                        <Text style={styles.label}>Semester</Text>
                        <TextInput
                          style={styles.input}
                          value={inlineCourseSemester}
                          onChangeText={setInlineCourseSemester}
                          placeholder={DEFAULT_COURSE_SEMESTER}
                          placeholderTextColor="#94A3B8"
                        />
                      </View>
                    </View>
                    <View style={styles.fieldGroup}>
                      <Text style={styles.label}>Nama Mata Kuliah *</Text>
                      <TextInput
                        style={styles.input}
                        value={inlineCourseNama}
                        onChangeText={setInlineCourseNama}
                        placeholder="Contoh: Praktikum Jaringan Komputer"
                        placeholderTextColor="#94A3B8"
                      />
                    </View>
                    <View style={styles.rowTwo}>
                      <Pressable
                        style={({ pressed }) => [
                          styles.btnSecondary,
                          styles.flexOne,
                          pressed && styles.pressed,
                        ]}
                        disabled={savingInlineCourse}
                        onPress={() => setInlineCourseVisible(false)}>
                        <Text style={styles.btnSecondaryText}>Batal</Text>
                      </Pressable>
                      <Pressable
                        style={({ pressed }) => [
                          styles.btnPrimary,
                          styles.flexOne,
                          pressed && styles.pressed,
                        ]}
                        disabled={savingInlineCourse}
                        onPress={() => void handleSaveInlineCourse()}>
                        {savingInlineCourse ? (
                          <ActivityIndicator size="small" color="#FFFFFF" />
                        ) : (
                          <Text style={styles.btnPrimaryText}>Simpan & Pilih MK</Text>
                        )}
                      </Pressable>
                    </View>
                  </View>
                ) : null}
              </View>

              <View style={styles.fieldGroup}>
                <Text style={styles.label}>Nama Laboratorium *</Text>
                <TextInput
                  style={styles.input}
                  value={nama}
                  onChangeText={setNama}
                  placeholder={
                    courses.find((c) => c.id === courseIdInput)
                      ? `Contoh: Lab ${courses.find((c) => c.id === courseIdInput)?.kode}`
                      : 'Contoh: Lab Komputasi 1'
                  }
                  placeholderTextColor="#94A3B8"
                />
              </View>

              <View style={styles.rowTwo}>
                <View style={[styles.fieldGroup, styles.flexOne]}>
                  <Text style={styles.label}>Kode Lab *</Text>
                  <TextInput
                    style={styles.input}
                    value={kode}
                    onChangeText={setKode}
                    autoCapitalize="characters"
                    placeholder={
                      courses.find((c) => c.id === courseIdInput)
                        ? `${courses.find((c) => c.id === courseIdInput)?.kode}-LAB-1`
                        : 'LAB-1'
                    }
                    placeholderTextColor="#94A3B8"
                  />
                </View>
                <View style={[styles.fieldGroup, styles.flexOne]}>
                  <Text style={styles.label}>Kelas (Opsional)</Text>
                  <TextInput
                    style={styles.input}
                    value={kelasText}
                    onChangeText={setKelasText}
                    placeholder="A"
                    placeholderTextColor="#94A3B8"
                  />
                </View>
              </View>

              <View style={styles.rowTwo}>
                <View style={[styles.fieldGroup, styles.flexOne]}>
                  <Text style={styles.label}>Gedung / Lokasi *</Text>
                  <TextInput
                    style={styles.input}
                    value={gedung}
                    onChangeText={setGedung}
                    placeholder="Gedung E Lt. 2 FSM UNDIP"
                    placeholderTextColor="#94A3B8"
                  />
                </View>
                <View style={[styles.fieldGroup, { width: 110 }]}>
                  <Text style={styles.label}>Kapasitas</Text>
                  <TextInput
                    style={styles.input}
                    value={kapasitasText}
                    onChangeText={setKapasitasText}
                    keyboardType="numeric"
                    placeholder="36"
                    placeholderTextColor="#94A3B8"
                  />
                </View>
              </View>

              <View style={styles.gpsPanel}>
                <View style={styles.gpsHeader}>
                  <Text style={styles.gpsTitle}>Koordinat GPS Laboratorium</Text>
                  <Pressable
                    style={({ pressed }) => [styles.btnGps, pressed && styles.pressed]}
                    onPress={handleCaptureLocation}
                    disabled={capturingGps}>
                    {capturingGps ? (
                      <ActivityIndicator size="small" color={Colors.aslabAccent} />
                    ) : (
                      <Text style={styles.btnGpsText}>Gunakan Lokasi Saya Saat Ini</Text>
                    )}
                  </Pressable>
                </View>
                {gpsNotice ? <Text style={styles.gpsNoticeText}>{gpsNotice}</Text> : null}
                {gpsNeedsSettings ? (
                  <Pressable onPress={() => void openDeviceLocationSettings()}>
                    <Text style={styles.gpsSettingsLink}>Buka Pengaturan Lokasi</Text>
                  </Pressable>
                ) : null}

                <View style={styles.rowTwo}>
                  <View style={[styles.fieldGroup, styles.flexOne]}>
                    <Text style={styles.label}>Latitude *</Text>
                    <TextInput
                      style={styles.input}
                      value={latText}
                      onChangeText={setLatText}
                      keyboardType="numbers-and-punctuation"
                    />
                  </View>
                  <View style={[styles.fieldGroup, styles.flexOne]}>
                    <Text style={styles.label}>Longitude *</Text>
                    <TextInput
                      style={styles.input}
                      value={lngText}
                      onChangeText={setLngText}
                      keyboardType="numbers-and-punctuation"
                    />
                  </View>
                </View>
              </View>

              <View style={styles.rowThree}>
                <View style={[styles.fieldGroup, styles.flexOne]}>
                  <Text style={styles.label}>Radius (15-500m) *</Text>
                  <TextInput
                    style={styles.input}
                    value={radiusText}
                    onChangeText={setRadiusText}
                    keyboardType="numeric"
                  />
                </View>
                <View style={[styles.fieldGroup, styles.flexOne]}>
                  <Text style={styles.label}>Toleransi (0-120m) *</Text>
                  <TextInput
                    style={styles.input}
                    value={graceText}
                    onChangeText={setGraceText}
                    keyboardType="numeric"
                  />
                </View>
                <View style={[styles.fieldGroup, styles.flexOne]}>
                  <Text style={styles.label}>Denda (Rp) *</Text>
                  <TextInput
                    style={styles.input}
                    value={fineText}
                    onChangeText={setFineText}
                    keyboardType="numeric"
                  />
                </View>
              </View>

              <View style={styles.fieldGroup}>
                <Text style={styles.label}>Catatan / Deskripsi</Text>
                <TextInput
                  style={[styles.input, { minHeight: 68, textAlignVertical: 'top' }]}
                  value={deskripsi}
                  onChangeText={setDeskripsi}
                  multiline
                  placeholder="Keterangan ruang, fasilitas, atau catatan khusus."
                  placeholderTextColor="#94A3B8"
                />
              </View>

              <View style={styles.switchRow}>
                <View style={styles.flexOne}>
                  <Text style={styles.label}>Status Laboratorium Aktif</Text>
                  <Text style={styles.switchHint}>
                    Lab nonaktif tidak ditampilkan pada pilihan pembuatan sesi baru.
                  </Text>
                </View>
                <Switch
                  value={isActive}
                  onValueChange={setIsActive}
                  trackColor={{ false: '#CBD5E1', true: Colors.aslabAccent }}
                />
              </View>
            </ScrollView>

            <View style={styles.modalFooter}>
              <Pressable
                style={({ pressed }) => [styles.btnSecondary, styles.flexOne, pressed && styles.pressed]}
                onPress={() => setFormVisible(false)}
                disabled={saving}>
                <Text style={styles.btnSecondaryText}>Batal</Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [styles.btnPrimary, styles.flexOne, pressed && styles.pressed]}
                onPress={handleSave}
                disabled={saving}>
                {saving ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.btnPrimaryText}>
                    {editingLab ? 'Simpan Perubahan' : 'Simpan Lab'}
                  </Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      <ConfirmationModal
        visible={Boolean(deleteTarget)}
        title={
          deactivateOffer
            ? `Nonaktifkan ${deleteTarget?.nama ?? 'Lab'}?`
            : `Hapus ${deleteTarget?.nama ?? 'Lab'}?`
        }
        description={
          deactivateOffer ??
          'Laboratorium ini akan dihapus permanen bila tidak memiliki anggota aktif maupun sesi terkait.'
        }
        confirmText={deactivateOffer ? 'Nonaktifkan Lab' : 'Ya, Hapus'}
        cancelText="Batal"
        confirmVariant="danger"
        isLoading={deleting}
        onConfirm={handleConfirmDeleteOrDeactivate}
        onCancel={() => {
          setDeleteTarget(null);
          setDeactivateOffer(null);
        }}
      />

      <CreateCourseModal
        visible={courseModalVisible}
        aslabUid={userDoc?.uid ?? ''}
        onClose={() => setCourseModalVisible(false)}
        onCreated={(created) => {
          setSelectedCourseId(created.id);
          setBannerMsg({
            type: 'success',
            text: `Mata kuliah "${created.kode} - ${created.nama}" ditambahkan. Sekarang Anda dapat menambahkan lab untuk mata kuliah ini.`,
          });
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#F8FAFC' },
  stickySearchWrap: {
    maxWidth: 960,
    width: '100%',
    alignSelf: 'center',
    paddingHorizontal: Platform.OS === 'web' ? 20 : 14,
    paddingTop: 12,
    paddingBottom: 4,
  },
  listContent: {
    maxWidth: 960,
    width: '100%',
    alignSelf: 'center',
    paddingHorizontal: Platform.OS === 'web' ? 20 : 14,
    paddingTop: 14,
    paddingBottom: Platform.OS === 'web' ? 96 : 32,
  },
  headerBlock: { gap: 10, marginBottom: 12 },
  screenTitle: { fontSize: 22, fontWeight: '700', color: '#0F172A', letterSpacing: -0.3 },
  screenSubtitle: { fontSize: 13.5, color: '#64748B', lineHeight: 20 },
  topButtonRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  btnPrimary: {
    backgroundColor: Colors.aslabAccent,
    borderRadius: 10,
    paddingHorizontal: 16,
    paddingVertical: 11,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnPrimaryText: { fontSize: 13.5, fontWeight: '700', color: '#FFFFFF' },
  btnOutlineIndigo: {
    backgroundColor: Colors.aslabTint,
    borderWidth: 1,
    borderColor: Colors.aslabBorder,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnOutlineIndigoText: { fontSize: 13.5, fontWeight: '700', color: Colors.aslabAccent },
  btnSecondary: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnSecondaryText: { fontSize: 13, fontWeight: '700', color: '#334155' },
  btnDangerOutline: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnDangerOutlineText: { fontSize: 13, fontWeight: '700', color: '#DC2626' },
  pressed: { opacity: 0.85 },
  bannerBox: { borderRadius: 12, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 11 },
  bannerSuccess: { backgroundColor: '#F0FDF4', borderColor: '#BBF7D0' },
  bannerError: { backgroundColor: '#FEF2F2', borderColor: '#FECACA' },
  bannerText: { fontSize: 13, fontWeight: '600' },
  bannerSuccessText: { color: '#15803D' },
  bannerErrorText: { color: '#B91C1C' },
  filterChipRow: { gap: 8, paddingBottom: 2 },
  filterChip: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 6,
    minHeight: 34,
    justifyContent: 'center',
  },
  filterChipActive: { backgroundColor: Colors.aslabTint, borderColor: Colors.aslabAccent },
  filterChipText: { fontSize: 12, fontWeight: '700', color: '#475569' },
  filterChipTextActive: { color: Colors.aslabAccent, fontWeight: '700' },
  searchInput: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 14,
    color: '#0F172A',
    minHeight: 44,
  },
  labCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 16,
    marginBottom: 12,
    gap: 12,
  },
  labTitleWrap: { gap: 4 },
  kodeRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  kodeChip: {
    backgroundColor: Colors.aslabTint,
    borderWidth: 1,
    borderColor: Colors.aslabBorder,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  kodeChipText: { fontSize: 11, fontWeight: '800', color: Colors.aslabAccent },
  statusBadge: { borderRadius: 20, paddingHorizontal: 9, paddingVertical: 3, borderWidth: 1 },
  statusActive: { backgroundColor: '#DCFCE7', borderColor: '#86EFAC' },
  statusInactive: { backgroundColor: '#F1F5F9', borderColor: '#CBD5E1' },
  statusText: { fontSize: 11, fontWeight: '700' },
  statusActiveText: { color: '#15803D' },
  statusInactiveText: { color: '#64748B' },
  courseTag: { fontSize: 11.5, fontWeight: '600', color: '#64748B' },
  labName: { fontSize: 16.5, fontWeight: '800', color: '#0F172A' },
  labBuilding: { fontSize: 13, color: '#64748B' },
  specGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  specBox: {
    flexGrow: 1,
    minWidth: 130,
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 10,
    gap: 2,
  },
  specLabel: { fontSize: 11, fontWeight: '600', color: '#64748B' },
  specValue: { fontSize: 14, fontWeight: '800', color: '#0F172A' },
  coordText: { fontSize: 12, color: '#64748B' },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  loadingBox: { paddingVertical: 48, alignItems: 'center', gap: 10 },
  loadingLabel: { fontSize: 13, color: '#64748B' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 14,
  },
  modalCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    width: '100%',
    maxWidth: 620,
    maxHeight: '92%',
    overflow: 'hidden',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  modalTitle: { fontSize: 17, fontWeight: '800', color: '#0F172A' },
  closeBtn: { paddingHorizontal: 10, paddingVertical: 6, minHeight: 44, justifyContent: 'center' },
  closeBtnText: { fontSize: 13, fontWeight: '700', color: '#64748B' },
  modalScroll: { flexShrink: 1 },
  modalBody: { padding: 18, gap: 12 },
  fieldGroup: { gap: 6 },
  label: { fontSize: 12.5, fontWeight: '700', color: '#334155' },
  input: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: '#0F172A',
    minHeight: 44,
  },
  rowTwo: { flexDirection: 'row', gap: 10 },
  rowThree: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  flexOne: { flexBasis: '30%', flexGrow: 1, flexShrink: 0, minWidth: 110 },
  gpsPanel: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 12,
    gap: 10,
  },
  gpsHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  gpsTitle: { fontSize: 13, fontWeight: '700', color: '#0F172A' },
  btnGps: {
    backgroundColor: Colors.aslabTint,
    borderWidth: 1,
    borderColor: Colors.aslabBorder,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    minHeight: 44,
    justifyContent: 'center',
  },
  btnGpsText: { fontSize: 12, fontWeight: '700', color: Colors.aslabAccent },
  gpsNoticeText: { fontSize: 12, color: '#475569' },
  gpsSettingsLink: { fontSize: 12, fontWeight: '700', color: Colors.aslabAccent },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 4 },
  switchHint: { fontSize: 12, color: '#64748B', marginTop: 2 },
  modalFooter: {
    flexDirection: 'row',
    gap: 10,
    padding: 16,
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
  },
  inlineCoursePanel: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: Colors.aslabBorder,
    borderRadius: 12,
    padding: 12,
    gap: 10,
    marginTop: 6,
  },
  inlineCourseTitle: { fontSize: 12.5, fontWeight: '800', color: Colors.aslabAccent },
  inlineCourseErrorText: { fontSize: 12, fontWeight: '600', color: '#DC2626' },
});
