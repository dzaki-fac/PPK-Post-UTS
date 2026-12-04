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
  Text,
  TextInput,
  View,
} from 'react-native';

import { ConfirmationModal } from '@/components/confirmation-modal';
import { EmptyState } from '@/components/empty-state';
import { MetricsGrid, type MetricGridItem } from '@/components/metrics-grid';
import { PaginationControls } from '@/components/pagination-controls';
import { Colors } from '@/constants/theme';
import { useAuth } from '@/context/auth-context';
import { DEFAULT_PAGE_SIZE, usePagination } from '@/hooks/use-pagination';
import { ensureDefaultCourse, subscribeManagedCourses } from '@/services/course-service';
import { normalizeClassCode } from '@/services/attendance-service';
import {
  changeLabMemberRole,
  provisionMemberAuthAccount,
  softRemoveLabMember,
  subscribeMembersByCourse,
  syncAsprakLabAssignments,
  updateLabMemberProfile,
  upsertSingleLabMember,
} from '@/services/lab-member-service';
import { subscribeLabsByCourse } from '@/services/lab-service';
import type {
  CourseDocument,
  LabLocationDocument,
  LabMemberDocument,
  LabMemberRole,
} from '@/types/praktikum';

export default function AslabAnggotaScreen() {
  const { userDoc } = useAuth();
  const [courses, setCourses] = useState<CourseDocument[]>([]);
  const [selectedCourseId, setSelectedCourseId] = useState('');
  const [labs, setLabs] = useState<LabLocationDocument[]>([]);
  const [selectedLabId, setSelectedLabId] = useState('ALL');
  const [roleFilter, setRoleFilter] = useState<'all' | LabMemberRole>('all');
  const [classFilter, setClassFilter] = useState<'all' | 'A' | 'B'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [members, setMembers] = useState<LabMemberDocument[]>([]);
  const [loadedCourseId, setLoadedCourseId] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [formVisible, setFormVisible] = useState(false);
  const [editingMember, setEditingMember] = useState<LabMemberDocument | null>(null);
  const [formRole, setFormRole] = useState<LabMemberRole>('praktikan');
  const [formLabId, setFormLabId] = useState('');
  const [formLabIds, setFormLabIds] = useState<string[]>([]);
  const [formKelas, setFormKelas] = useState<'all' | 'A' | 'B'>('all');
  const [formNama, setFormNama] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formNim, setFormNim] = useState('');
  const [formPassword, setFormPassword] = useState('');
  const [showFormPassword, setShowFormPassword] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [savingForm, setSavingForm] = useState(false);

  const [assignModalVisible, setAssignModalVisible] = useState(false);
  const [assignTarget, setAssignTarget] = useState<LabMemberDocument | null>(null);
  const [assignLabIds, setAssignLabIds] = useState<string[]>([]);
  const [assignKelas, setAssignKelas] = useState<'all' | 'A' | 'B'>('all');
  const [assignError, setAssignError] = useState<string | null>(null);
  const [savingAssign, setSavingAssign] = useState(false);

  const [removeTarget, setRemoveTarget] = useState<LabMemberDocument | null>(null);
  const [removing, setRemoving] = useState(false);

  useEffect(() => {
    if (!userDoc?.uid) return;
    void ensureDefaultCourse(userDoc.uid).catch(() => {});

    return subscribeManagedCourses(userDoc.uid, userDoc.managedCourseIds, (list) => {
      setCourses(list);
      setSelectedCourseId((prev) => prev || list[0]?.id || '');
    });
  }, [userDoc?.uid, userDoc?.managedCourseIds]);

  const selectedCourse = useMemo(
    () => courses.find((c) => c.id === selectedCourseId) ?? courses[0] ?? null,
    [courses, selectedCourseId]
  );

  const loading = Boolean(selectedCourse?.id && loadedCourseId !== selectedCourse.id);

  useEffect(() => {
    if (!selectedCourse?.id) return;
    const courseId = selectedCourse.id;

    const unsubLabs = subscribeLabsByCourse(courseId, (list) => {
      setLabs(list);
      setFormLabId((prev) => prev || list[0]?.id || '');
    });
    const unsubMembers = subscribeMembersByCourse(
      courseId,
      (list) => {
        setMembers(list);
        setLoadedCourseId(courseId);
      },
      () => setLoadedCourseId(courseId)
    );

    return () => {
      unsubLabs();
      unsubMembers();
    };
  }, [selectedCourse?.id]);

  const labNameById = useMemo(
    () => new Map(labs.map((l) => [l.id, l.nama])),
    [labs]
  );

  const filteredMembers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return members.filter((m) => {
      if (roleFilter !== 'all' && m.role !== roleFilter) return false;
      if (selectedLabId !== 'ALL' && m.labId !== selectedLabId) return false;
      if (classFilter !== 'all' && normalizeClassCode(m.kelas) !== classFilter) return false;
      if (!q) return true;
      const labNama = (labNameById.get(m.labId) ?? m.labId).toLowerCase();
      return (
        m.nama.toLowerCase().includes(q) ||
        m.emailLower.includes(q) ||
        (m.nim ?? '').toLowerCase().includes(q) ||
        labNama.includes(q)
      );
    });
  }, [members, roleFilter, selectedLabId, classFilter, searchQuery, labNameById]);

  const listRef = useRef<FlatList<LabMemberDocument>>(null);
  const pagination = usePagination(
    filteredMembers,
    DEFAULT_PAGE_SIZE,
    `${selectedCourseId}:${roleFilter}:${selectedLabId}:${classFilter}:${searchQuery}`
  );

  const metrics: MetricGridItem[] = useMemo(() => {
    const totalPraktikan = members.filter((m) => m.role === 'praktikan').length;
    const totalAsprak = members.filter((m) => m.role === 'asprak').length;
    const linked = members.filter((m) => Boolean(m.uid)).length;
    return [
      { key: 'total', label: 'Total Anggota', value: members.length, tone: 'primary' },
      { key: 'praktikan', label: 'Praktikan', value: totalPraktikan, tone: 'warning' },
      { key: 'asprak', label: 'Asprak', value: totalAsprak, tone: 'info' },
      { key: 'linked', label: 'Akun Tertaut', value: linked, tone: 'success' },
    ];
  }, [members]);

  const openAddModal = () => {
    const defaultLabId = selectedLabId !== 'ALL' ? selectedLabId : labs[0]?.id ?? '';
    const nextRole: LabMemberRole = roleFilter === 'asprak' ? 'asprak' : 'praktikan';
    setEditingMember(null);
    setFormRole(nextRole);
    setFormLabId(defaultLabId);
    setFormLabIds(defaultLabId ? [defaultLabId] : []);
    setFormKelas(nextRole === 'asprak' ? 'all' : 'A');
    setFormNama('');
    setFormEmail('');
    setFormNim('');
    setFormPassword('');
    setShowFormPassword(false);
    setFormError(null);
    setFormVisible(true);
  };

  const openEditModal = (member: LabMemberDocument) => {
    const existingAsprakLabs = members
      .filter(
        (m) =>
          m.role === 'asprak' &&
          m.emailLower === member.emailLower &&
          m.status === 'active'
      )
      .map((m) => m.labId);
    setEditingMember(member);
    setFormRole(member.role);
    setFormLabId(member.labId);
    setFormLabIds(existingAsprakLabs.length > 0 ? existingAsprakLabs : [member.labId]);
    setFormKelas(
      member.role === 'praktikan'
        ? member.kelas === 'B'
          ? 'B'
          : 'A'
        : member.kelas === 'A' || member.kelas === 'B'
        ? member.kelas
        : 'all'
    );
    setFormNama(member.nama);
    setFormEmail(member.email);
    setFormNim(member.nim ?? '');
    setFormPassword('');
    setShowFormPassword(false);
    setFormError(null);
    setFormVisible(true);
  };

  const openAssignModal = (member: LabMemberDocument) => {
    const currentLabs = members
      .filter(
        (m) =>
          m.role === 'asprak' &&
          m.emailLower === member.emailLower &&
          m.status === 'active'
      )
      .map((m) => m.labId);
    setAssignTarget(member);
    setAssignLabIds(currentLabs.length > 0 ? currentLabs : [member.labId]);
    setAssignKelas(member.kelas === 'A' || member.kelas === 'B' ? member.kelas : 'all');
    setAssignError(null);
    setAssignModalVisible(true);
  };

  const toggleFormLab = (id: string) => {
    setFormLabIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleAssignLab = (id: string) => {
    setAssignLabIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSaveForm = async () => {
    if (!selectedCourse || !userDoc?.uid) return;
    setFormError(null);
    setSavingForm(true);
    try {
      if (formRole === 'praktikan' && formKelas !== 'A' && formKelas !== 'B') {
        throw new Error('Praktikan wajib memilih Kelas A atau Kelas B.');
      }
      const kelasValue = formKelas === 'all' ? null : formKelas;
      if (editingMember) {
        if (formRole !== editingMember.role) {
          const targetLab = labs.find((l) => l.id === formLabId);
          await changeLabMemberRole({
            member: editingMember,
            nextRole: formRole,
            courseId: selectedCourse.id,
            nama: formNama,
            email: formEmail,
            nim: formNim,
            kelas: kelasValue,
            lab: targetLab,
            labIds: formLabIds,
            createdBy: userDoc.uid,
            existingCourseMembers: members,
          });
          setBanner({
            type: 'success',
            text: `Peran "${formNama.trim()}" berhasil diubah menjadi ${formRole === 'praktikan' ? 'Praktikan' : 'Asprak'}.`,
          });
        } else {
          await updateLabMemberProfile(editingMember.id, {
            nama: formNama,
            email: formEmail,
            kelas: kelasValue,
            uid: editingMember.uid,
          });
          setBanner({
            type: 'success',
            text: `Data anggota "${formNama.trim()}" berhasil diperbarui.`,
          });
        }
      } else if (formRole === 'asprak') {
        if (formLabIds.length === 0) {
          throw new Error('Pilih minimal satu laboratorium tujuan untuk asprak.');
        }
        let provisionedUid: string | null = null;
        if (formPassword.trim().length > 0) {
          provisionedUid = await provisionMemberAuthAccount({
            email: formEmail,
            password: formPassword,
            nama: formNama,
            role: 'asprak',
            nim: formNim,
            kelas: kelasValue,
            labIds: formLabIds,
          });
        }
        await syncAsprakLabAssignments({
          courseId: selectedCourse.id,
          nama: formNama,
          email: formEmail,
          labIds: formLabIds,
          kelas: kelasValue,
          createdBy: userDoc.uid,
          existingCourseMembers: members,
          knownUid: provisionedUid,
        });
        const labNames = formLabIds
          .map((id) => labNameById.get(id) ?? id)
          .join(', ');
        setBanner({
          type: 'success',
          text: `Asprak "${formNama.trim()}" berhasil ditugaskan ke ${labNames}${kelasValue ? ` (Kelas ${kelasValue})` : ''}${provisionedUid ? ' dan akun login telah dibuat' : ''}.`,
        });
      } else {
        const lab = labs.find((l) => l.id === formLabId);
        if (!lab) {
          throw new Error('Pilih laboratorium tujuan terlebih dahulu.');
        }
        let provisionedUid: string | null = null;
        if (formPassword.trim().length > 0) {
          provisionedUid = await provisionMemberAuthAccount({
            email: formEmail,
            password: formPassword,
            nama: formNama,
            role: 'praktikan',
            nim: formNim,
            kelas: kelasValue,
            labId: lab.id,
          });
        }
        await upsertSingleLabMember({
          courseId: selectedCourse.id,
          lab,
          role: 'praktikan',
          nama: formNama,
          email: formEmail,
          nim: formNim,
          kelas: kelasValue,
          createdBy: userDoc.uid,
          knownUid: provisionedUid,
        });
        setBanner({
          type: 'success',
          text: `Praktikan "${formNama.trim()}" berhasil ditambahkan ke ${lab.nama} (Kelas ${kelasValue})${provisionedUid ? ' dan akun login telah dibuat' : ''}.`,
        });
      }
      setFormVisible(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal menyimpan data anggota.');
    } finally {
      setSavingForm(false);
    }
  };

  const handleSaveAssign = async () => {
    if (!selectedCourse || !userDoc?.uid || !assignTarget) return;
    setAssignError(null);
    setSavingAssign(true);
    try {
      const kelasValue = assignKelas === 'all' ? null : assignKelas;
      await syncAsprakLabAssignments({
        courseId: selectedCourse.id,
        nama: assignTarget.nama,
        email: assignTarget.email,
        labIds: assignLabIds,
        kelas: kelasValue,
        createdBy: userDoc.uid,
        existingCourseMembers: members,
        knownUid: assignTarget.uid,
      });
      const labNames = assignLabIds.map((id) => labNameById.get(id) ?? id).join(', ');
      setBanner({
        type: 'success',
        text: `Penugasan Asprak "${assignTarget.nama}" diperbarui: ${labNames}${kelasValue ? ` • Kelas ${kelasValue}` : ' • Semua Kelas'}.`,
      });
      setAssignModalVisible(false);
    } catch (err) {
      setAssignError(
        err instanceof Error ? err.message : 'Gagal memperbarui penugasan lab asprak.'
      );
    } finally {
      setSavingAssign(false);
    }
  };

  const handleConfirmRemove = async () => {
    if (!removeTarget) return;
    setRemoving(true);
    try {
      await softRemoveLabMember(removeTarget);
      setBanner({
        type: 'success',
        text: `Akun ${removeTarget.nama} beserta seluruh riwayat kelas, presensi, izin, dan tagihannya berhasil dihapus permanen.`,
      });
      setRemoveTarget(null);
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengeluarkan anggota lab.',
      });
    } finally {
      setRemoving(false);
    }
  };

  const renderMemberCard = ({ item }: { item: LabMemberDocument }) => {
    const isPraktikan = item.role === 'praktikan';
    const isLinked = Boolean(item.uid);
    const labNama = labNameById.get(item.labId) ?? item.labId;

    return (
      <View style={styles.memberCard}>
        <View style={styles.cardTopRow}>
          <View style={styles.badgeRow}>
            <View
              style={[
                styles.roleBadge,
                isPraktikan ? styles.roleBadgePraktikan : styles.roleBadgeAsprak,
              ]}>
              <Text
                style={[
                  styles.roleBadgeText,
                  isPraktikan ? styles.roleTextPraktikan : styles.roleTextAsprak,
                ]}>
                {isPraktikan ? 'PRAKTIKAN' : 'ASPRAK'}
              </Text>
            </View>
            <View style={[styles.linkBadge, isLinked ? styles.linkYes : styles.linkNo]}>
              <Text
                style={[styles.linkBadgeText, isLinked ? styles.linkYesText : styles.linkNoText]}>
                {isLinked ? 'Akun Tertaut' : 'Menunggu Login'}
              </Text>
            </View>
          </View>
          <View style={styles.labTag}>
            <Text style={styles.labTagText}>{labNama}</Text>
          </View>
        </View>

        <Text style={styles.memberName}>{item.nama}</Text>
        <Text style={styles.memberMeta}>
          {item.nim ? `NIM ${item.nim} • ` : ''}
          {item.kelas ? `Kelas ${item.kelas} • ` : ''}
          {item.email}
        </Text>

        <View style={styles.cardActions}>
          <Pressable
            style={({ pressed }) => [styles.btnCardOutline, pressed && styles.pressed]}
            onPress={() => openEditModal(item)}>
            <Text style={styles.btnCardOutlineText}>Edit</Text>
          </Pressable>
          {!isPraktikan ? (
            <Pressable
              style={({ pressed }) => [styles.btnCardIndigo, pressed && styles.pressed]}
              onPress={() => openAssignModal(item)}>
              <Text style={styles.btnCardIndigoText}>Atur Lab & Kelas</Text>
            </Pressable>
          ) : null}
          <Pressable
            style={({ pressed }) => [styles.btnCardIndigo, pressed && styles.pressed]}
            onPress={() =>
              router.push(
                `/aslab/pindah-anggota?memberId=${encodeURIComponent(item.id)}&courseId=${encodeURIComponent(item.courseId)}` as Href
              )
            }>
            <Text style={styles.btnCardIndigoText}>Pindah Lab</Text>
          </Pressable>
          <Pressable
            style={({ pressed }) => [styles.btnCardDanger, pressed && styles.pressed]}
            onPress={() => setRemoveTarget(item)}>
            <Text style={styles.btnCardDangerText}>Hapus</Text>
          </Pressable>
        </View>
      </View>
    );
  };

  const roleFilteredMembers = useMemo(
    () => (roleFilter === 'all' ? members : members.filter((m) => m.role === roleFilter)),
    [members, roleFilter]
  );
  const labFilteredMembers = useMemo(
    () => (selectedLabId === 'ALL' ? members : members.filter((m) => m.labId === selectedLabId)),
    [members, selectedLabId]
  );

  return (
    <View style={styles.root}>
      <View style={styles.stickySearchWrap}>
        <TextInput
          style={styles.searchInput}
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder="Cari nama, NIM, email, atau nama lab..."
          placeholderTextColor="#94A3B8"
        />
      </View>
      <Animated.View style={[{ flex: 1 }, pagination.transitionStyle]}>
        <FlatList
          ref={listRef}
          data={pagination.paginatedItems}
          extraData={`${selectedCourseId}:${roleFilter}:${selectedLabId}:${classFilter}:${searchQuery}:${pagination.page}:${labs.length}`}
          initialNumToRender={DEFAULT_PAGE_SIZE}
          maxToRenderPerBatch={DEFAULT_PAGE_SIZE}
          windowSize={5}
          keyboardShouldPersistTaps="handled"
          removeClippedSubviews={false}
          keyExtractor={(item) => item.id}
          renderItem={renderMemberCard}
          ListFooterComponent={
            <PaginationControls
              page={pagination.page}
              totalPages={pagination.totalPages}
              totalItems={pagination.totalItems}
              startIndex={pagination.startIndex}
              endIndex={pagination.endIndex}
              accentColor={Colors.aslabAccent}
              itemLabel="anggota"
              onPageChange={(next) => pagination.setPageAndScrollTop(next, listRef)}
            />
          }
        contentContainerStyle={styles.listContent}
        onScroll={(e) => notifyHeaderScroll(e.nativeEvent.contentOffset.y)}
        scrollEventThrottle={16}
        ListHeaderComponent={
          <View style={styles.headerBlock}>
            <Text style={styles.screenTitle}>Anggota Laboratorium</Text>

            <View style={styles.quickActionGrid}>
              <Pressable
                style={({ pressed }) => [styles.btnIndigo, pressed && styles.pressed]}
                onPress={openAddModal}>
                <Text style={styles.btnIndigoText}>+ Tambah Anggota</Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [styles.btnIndigoOutline, pressed && styles.pressed]}
                onPress={() => router.push('/aslab/impor-praktikan' as Href)}>
                <Text style={styles.btnIndigoOutlineText}>Impor Praktikan</Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [styles.btnIndigoOutline, pressed && styles.pressed]}
                onPress={() => router.push('/aslab/impor-asprak' as Href)}>
                <Text style={styles.btnIndigoOutlineText}>Impor Asprak</Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [styles.btnNeutral, pressed && styles.pressed]}
                onPress={() => router.push('/aslab/pindah-anggota' as Href)}>
                <Text style={styles.btnNeutralText}>Pindah Anggota</Text>
              </Pressable>
            </View>

            {banner ? (
              <View
                style={[
                  styles.bannerBox,
                  banner.type === 'success' ? styles.bannerSuccess : styles.bannerError,
                ]}>
                <Text
                  style={[
                    styles.bannerText,
                    banner.type === 'success' ? styles.bannerSuccessText : styles.bannerErrorText,
                  ]}>
                  {banner.text}
                </Text>
              </View>
            ) : null}

            <MetricsGrid items={metrics} accentColor={Colors.aslabAccent} />

            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
              {courses.map((c) => {
                const active = selectedCourse?.id === c.id;
                return (
                  <Pressable
                    key={c.id}
                    style={[styles.chip, active && styles.chipActive]}
                    onPress={() => {
                      setSelectedCourseId(c.id);
                      setSelectedLabId('ALL');
                    }}>
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>
                      {c.kode} - {c.nama}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            <View style={styles.segmentedRow}>
              {(
                [
                  { key: 'all', label: `Semua (${labFilteredMembers.length})` },
                  {
                    key: 'praktikan',
                    label: `Praktikan (${labFilteredMembers.filter((m) => m.role === 'praktikan').length})`,
                  },
                  {
                    key: 'asprak',
                    label: `Asprak (${labFilteredMembers.filter((m) => m.role === 'asprak').length})`,
                  },
                ] as const
              ).map((seg) => {
                const active = roleFilter === seg.key;
                return (
                  <Pressable
                    key={seg.key}
                    style={[styles.segBtn, active && styles.segBtnActive]}
                    onPress={() => setRoleFilter(seg.key)}>
                    <Text style={[styles.segBtnText, active && styles.segBtnTextActive]}>
                      {seg.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
              <Pressable
                style={[styles.chip, selectedLabId === 'ALL' && styles.chipActive]}
                onPress={() => setSelectedLabId('ALL')}>
                <Text style={[styles.chipText, selectedLabId === 'ALL' && styles.chipTextActive]}>
                  Semua Lab ({roleFilteredMembers.length})
                </Text>
              </Pressable>
              {labs.map((lab) => {
                const active = selectedLabId === lab.id;
                const count = roleFilteredMembers.filter((m) => m.labId === lab.id).length;
                return (
                  <Pressable
                    key={lab.id}
                    style={[styles.chip, active && styles.chipActive]}
                    onPress={() => setSelectedLabId(lab.id)}>
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>
                      {lab.kode} • {lab.nama} ({count})
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
              {(
                [
                  { key: 'all', label: 'Semua Kelas' },
                  { key: 'A', label: 'Kelas A' },
                  { key: 'B', label: 'Kelas B' },
                ] as const
              ).map((c) => {
                const active = classFilter === c.key;
                return (
                  <Pressable
                    key={c.key}
                    style={[styles.chip, active && styles.chipActive]}
                    onPress={() => setClassFilter(c.key)}>
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>
                      {c.label}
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
              <Text style={styles.loadingLabel}>Memuat daftar anggota lab...</Text>
            </View>
          ) : (
            <EmptyState
              title="Belum Ada Anggota Terdaftar"
              message="Tambahkan anggota secara manual atau impor daftar praktikan / asprak dari file CSV/XLSX."
              actionText="Impor Praktikan"
              onAction={() => router.push('/aslab/impor-praktikan' as Href)}
            />
          )
        }
        />
      </Animated.View>

      <Modal
        visible={formVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setFormVisible(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {editingMember ? 'Edit Data Anggota' : 'Tambah Anggota Lab'}
              </Text>
              <Pressable onPress={() => setFormVisible(false)} style={styles.closeBtn}>
                <Text style={styles.closeText}>Tutup</Text>
              </Pressable>
            </View>

            <ScrollView contentContainerStyle={styles.modalBody}>
              {formError ? (
                <View style={[styles.bannerBox, styles.bannerError]}>
                  <Text style={[styles.bannerText, styles.bannerErrorText]}>{formError}</Text>
                </View>
              ) : null}

              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>Peran Anggota *</Text>
                <View style={styles.segmentedRow}>
                  {(['praktikan', 'asprak'] as const).map((r) => {
                    const active = formRole === r;
                    return (
                      <Pressable
                        key={r}
                        style={[styles.segBtn, active && styles.segBtnActive]}
                        onPress={() => {
                          setFormRole(r);
                          if (r === 'praktikan' && formKelas === 'all') {
                            setFormKelas('A');
                          }
                        }}>
                        <Text style={[styles.segBtnText, active && styles.segBtnTextActive]}>
                          {r === 'praktikan' ? 'Praktikan' : 'Asprak'}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {!editingMember || formRole !== editingMember.role ? (
                <View style={styles.fieldGroup}>
                  <Text style={styles.fieldLabel}>
                    {formRole === 'asprak'
                      ? 'Laboratorium Diampu (bisa pilih lebih dari 1) *'
                      : 'Laboratorium Tujuan *'}
                  </Text>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.chipRow}>
                    {labs.map((lab) => {
                      const active =
                        formRole === 'asprak'
                          ? formLabIds.includes(lab.id)
                          : formLabId === lab.id;
                      return (
                        <Pressable
                          key={lab.id}
                          style={[styles.chip, active && styles.chipActive]}
                          onPress={() =>
                            formRole === 'asprak' ? toggleFormLab(lab.id) : setFormLabId(lab.id)
                          }>
                          <Text style={[styles.chipText, active && styles.chipTextActive]}>
                            {active && formRole === 'asprak' ? '✓ ' : ''}
                            {lab.kode} • {lab.nama}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                </View>
              ) : null}

              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>
                  {formRole === 'asprak' ? 'Kelas Diampu' : 'Kelas Praktikum *'}
                </Text>
                <View style={styles.segmentedRow}>
                  {(formRole === 'asprak'
                    ? ([
                        { key: 'all', label: 'Semua Kelas' },
                        { key: 'A', label: 'Kelas A' },
                        { key: 'B', label: 'Kelas B' },
                      ] as const)
                    : ([
                        { key: 'A', label: 'Kelas A' },
                        { key: 'B', label: 'Kelas B' },
                      ] as const)
                  ).map((opt) => {
                    const active = formKelas === opt.key;
                    return (
                      <Pressable
                        key={opt.key}
                        style={[styles.segBtn, active && styles.segBtnActive]}
                        onPress={() => setFormKelas(opt.key)}>
                        <Text style={[styles.segBtnText, active && styles.segBtnTextActive]}>
                          {opt.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>Nama Lengkap *</Text>
                <TextInput
                  style={styles.input}
                  value={formNama}
                  onChangeText={setFormNama}
                  placeholder="Nama lengkap mahasiswa"
                  placeholderTextColor="#94A3B8"
                />
              </View>

              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>Email *</Text>
                <TextInput
                  style={styles.input}
                  value={formEmail}
                  onChangeText={setFormEmail}
                  autoCapitalize="none"
                  keyboardType="email-address"
                  placeholder="email@students.undip.ac.id"
                  placeholderTextColor="#94A3B8"
                />
              </View>

              {!editingMember || formRole === 'praktikan' ? (
                <View style={styles.fieldGroup}>
                  <Text style={styles.fieldLabel}>
                    NIM {formRole === 'praktikan' ? '*' : '(Opsional)'}
                  </Text>
                  <TextInput
                    style={styles.input}
                    value={formNim}
                    onChangeText={(t) => setFormNim(t.replace(/[^0-9]/g, '').slice(0, 14))}
                    keyboardType="numeric"
                    maxLength={14}
                    placeholder="24060123140001"
                    placeholderTextColor="#94A3B8"
                  />
                </View>
              ) : null}

              {!editingMember ? (
                <View style={styles.fieldGroup}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Text style={styles.fieldLabel}>Kata Sandi Login (Opsional)</Text>
                    <Pressable onPress={() => setShowFormPassword((v) => !v)}>
                      <Text style={{ fontSize: 12, fontWeight: '700', color: Colors.aslabPrimary }}>
                        {showFormPassword ? 'Sembunyikan' : 'Tampilkan'}
                      </Text>
                    </Pressable>
                  </View>
                  <TextInput
                    style={styles.input}
                    value={formPassword}
                    onChangeText={setFormPassword}
                    secureTextEntry={!showFormPassword}
                    autoCapitalize="none"
                    placeholder="Minimal 6 karakter agar bisa langsung login"
                    placeholderTextColor="#94A3B8"
                  />
                </View>
              ) : null}
            </ScrollView>

            <View style={styles.modalFooter}>
              <Pressable
                style={[styles.btnNeutral, { flex: 1 }]}
                onPress={() => setFormVisible(false)}
                disabled={savingForm}>
                <Text style={styles.btnNeutralText}>Batal</Text>
              </Pressable>
              <Pressable
                style={[styles.btnIndigo, { flex: 1 }]}
                onPress={handleSaveForm}
                disabled={savingForm}>
                {savingForm ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.btnIndigoText}>Simpan</Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      <Modal
        visible={assignModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setAssignModalVisible(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Atur Lab & Kelas Asprak</Text>
              <Pressable onPress={() => setAssignModalVisible(false)} style={styles.closeBtn}>
                <Text style={styles.closeText}>Tutup</Text>
              </Pressable>
            </View>

            <ScrollView contentContainerStyle={styles.modalBody}>
              {assignError ? (
                <View style={[styles.bannerBox, styles.bannerError]}>
                  <Text style={[styles.bannerText, styles.bannerErrorText]}>{assignError}</Text>
                </View>
              ) : null}

              {assignTarget ? (
                <View style={styles.fieldGroup}>
                  <Text style={styles.memberName}>{assignTarget.nama}</Text>
                  <Text style={styles.memberMeta}>{assignTarget.email}</Text>
                </View>
              ) : null}

              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>
                  Laboratorium yang Diampu (ketuk untuk tambah / lepas) *
                </Text>
                <View style={styles.labCheckGrid}>
                  {labs.map((lab) => {
                    const active = assignLabIds.includes(lab.id);
                    return (
                      <Pressable
                        key={lab.id}
                        style={[styles.chip, active && styles.chipActive]}
                        onPress={() => toggleAssignLab(lab.id)}>
                        <Text style={[styles.chipText, active && styles.chipTextActive]}>
                          {active ? '✓ ' : ''}
                          {lab.kode} • {lab.nama}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>Fokus Kelas Diampu</Text>
                <View style={styles.segmentedRow}>
                  {(
                    [
                      { key: 'all', label: 'Semua Kelas' },
                      { key: 'A', label: 'Kelas A' },
                      { key: 'B', label: 'Kelas B' },
                    ] as const
                  ).map((opt) => {
                    const active = assignKelas === opt.key;
                    return (
                      <Pressable
                        key={opt.key}
                        style={[styles.segBtn, active && styles.segBtnActive]}
                        onPress={() => setAssignKelas(opt.key)}>
                        <Text style={[styles.segBtnText, active && styles.segBtnTextActive]}>
                          {opt.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            </ScrollView>

            <View style={styles.modalFooter}>
              <Pressable
                style={[styles.btnNeutral, { flex: 1 }]}
                onPress={() => setAssignModalVisible(false)}
                disabled={savingAssign}>
                <Text style={styles.btnNeutralText}>Batal</Text>
              </Pressable>
              <Pressable
                style={[styles.btnIndigo, { flex: 1 }]}
                onPress={handleSaveAssign}
                disabled={savingAssign}>
                {savingAssign ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.btnIndigoText}>Simpan Penugasan</Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      <ConfirmationModal
        visible={Boolean(removeTarget)}
        title={`Hapus Akun ${removeTarget?.nama ?? 'Anggota'}?`}
        description="Seluruh data anggota, profil akun (/users), riwayat kelas yang dihadiri, presensi, izin, denda, pembayaran, dan notifikasi akan dihapus permanen. Jika login ulang, akun akan benar-benar dianggap baru."
        confirmText="Ya, Hapus Permanen"
        cancelText="Batal"
        confirmVariant="danger"
        isLoading={removing}
        onConfirm={() => void handleConfirmRemove()}
        onCancel={() => setRemoveTarget(null)}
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
  quickActionGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  btnIndigo: {
    backgroundColor: Colors.aslabAccent,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },
  btnIndigoText: { fontSize: 13, fontWeight: '700', color: '#FFFFFF' },
  btnIndigoOutline: {
    backgroundColor: Colors.aslabTint,
    borderWidth: 1,
    borderColor: Colors.aslabBorder,
    borderRadius: 10,
    paddingHorizontal: 13,
    paddingVertical: 10,
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },
  btnIndigoOutlineText: { fontSize: 13, fontWeight: '700', color: Colors.aslabAccent },
  btnNeutral: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 13,
    paddingVertical: 10,
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },
  btnNeutralText: { fontSize: 13, fontWeight: '700', color: '#334155' },
  labCheckGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  bannerBox: { borderRadius: 12, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 11 },
  bannerSuccess: { backgroundColor: '#F0FDF4', borderColor: '#BBF7D0' },
  bannerError: { backgroundColor: '#FEF2F2', borderColor: '#FECACA' },
  bannerText: { fontSize: 13, fontWeight: '600' },
  bannerSuccessText: { color: '#15803D' },
  bannerErrorText: { color: '#B91C1C' },
  chipRow: { gap: 8 },
  chip: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 6,
    minHeight: 34,
    justifyContent: 'center',
  },
  chipActive: { backgroundColor: Colors.aslabTint, borderColor: Colors.aslabAccent },
  chipText: { fontSize: 12, fontWeight: '700', color: '#475569' },
  chipTextActive: { color: Colors.aslabAccent, fontWeight: '700' },
  segmentedRow: { flexDirection: 'row', gap: 8 },
  segBtn: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 20,
    paddingVertical: 6,
    minHeight: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segBtnActive: { backgroundColor: Colors.aslabTint, borderColor: Colors.aslabAccent },
  segBtnText: { fontSize: 12, fontWeight: '700', color: '#475569' },
  segBtnTextActive: { color: Colors.aslabAccent },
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
  memberCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    padding: 15,
    marginBottom: 10,
    gap: 8,
  },
  cardTopRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 6,
  },
  badgeRow: { flexDirection: 'row', gap: 6 },
  roleBadge: { borderRadius: 20, paddingHorizontal: 9, paddingVertical: 3, borderWidth: 1 },
  roleBadgePraktikan: { backgroundColor: '#FFF7ED', borderColor: '#FED7AA' },
  roleBadgeAsprak: { backgroundColor: '#F0FDFA', borderColor: '#99F6E4' },
  roleBadgeText: { fontSize: 10.5, fontWeight: '800' },
  roleTextPraktikan: { color: '#C2410C' },
  roleTextAsprak: { color: '#0F766E' },
  linkBadge: { borderRadius: 20, paddingHorizontal: 9, paddingVertical: 3 },
  linkYes: { backgroundColor: '#DCFCE7' },
  linkNo: { backgroundColor: '#F1F5F9' },
  linkBadgeText: { fontSize: 10.5, fontWeight: '700' },
  linkYesText: { color: '#15803D' },
  linkNoText: { color: '#64748B' },
  labTag: {
    backgroundColor: Colors.aslabTint,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  labTagText: { fontSize: 11.5, fontWeight: '700', color: Colors.aslabAccent },
  memberName: { fontSize: 15.5, fontWeight: '800', color: '#0F172A' },
  memberMeta: { fontSize: 12.5, color: '#64748B' },
  cardActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingTop: 2 },
  btnCardOutline: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    minHeight: 44,
    justifyContent: 'center',
  },
  btnCardOutlineText: { fontSize: 12.5, fontWeight: '700', color: '#334155' },
  btnCardIndigo: {
    backgroundColor: Colors.aslabTint,
    borderWidth: 1,
    borderColor: Colors.aslabBorder,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    minHeight: 44,
    justifyContent: 'center',
  },
  btnCardIndigoText: { fontSize: 12.5, fontWeight: '700', color: Colors.aslabAccent },
  btnCardDanger: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    minHeight: 44,
    justifyContent: 'center',
  },
  btnCardDangerText: { fontSize: 12.5, fontWeight: '700', color: '#DC2626' },
  loadingBox: { paddingVertical: 48, alignItems: 'center', gap: 10 },
  loadingLabel: { fontSize: 13, color: '#64748B' },
  pressed: { opacity: 0.85 },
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
    maxWidth: 520,
    maxHeight: '90%',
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
  closeBtn: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 },
  closeText: { fontSize: 13, fontWeight: '700', color: '#64748B' },
  modalBody: { padding: 18, gap: 12 },
  fieldGroup: { gap: 6 },
  fieldLabel: { fontSize: 12.5, fontWeight: '700', color: '#334155' },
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
  modalFooter: { flexDirection: 'row', gap: 10, padding: 16, borderTopWidth: 1, borderTopColor: '#E2E8F0' },
});
