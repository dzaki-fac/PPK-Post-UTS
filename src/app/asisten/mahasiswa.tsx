import React, { useEffect, useMemo, useRef, useState } from 'react';
import { notifyHeaderScroll } from '@/utils/header-scroll';
import {
  Animated,
  FlatList,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
// Mengimpor React, utilitas scroll header, dan komponen UI dasar React Native

import { EmptyState } from '@/components/empty-state';
import { ListItemSeparator10, PaginationControls } from '@/components/pagination-controls';
import { useAuth } from '@/context/auth-context';
import { DEFAULT_PAGE_SIZE, usePagination } from '@/hooks/use-pagination';
import { normalizeClassCode, subscribePraktikanUsers } from '@/services/attendance-service';
import { subscribePraktikanMembersByLabIds } from '@/services/lab-member-service';
import { buildFallbackDefaultLabs, subscribeLabs } from '@/services/lab-service';
import { LabLocationDocument, LabMemberDocument, UserDocument } from '@/types/praktikum';
// Mengimpor komponen kosong, konteks autentikasi, layanan praktikan/lab, dan tipe data

interface StudentRow {
  id: string;
  nama: string;
  nim: string;
  email: string;
  labId?: string;
  labName: string;
  kelas?: string;
}
// Struktur baris data praktikan yang ditampilkan pada daftar

export default function AsprakKelasSayaScreen() {
  // Layar daftar praktikan untuk laboratorium yang diampu asisten
  const { userDoc } = useAuth();
  // Mengambil dokumen pengguna asisten yang sedang login
  const [members, setMembers] = useState<LabMemberDocument[]>([]);
  // Menyimpan daftar anggota praktikan dari koleksi keanggotaan lab
  const [users, setUsers] = useState<UserDocument[]>([]);
  // Menyimpan daftar seluruh akun pengguna praktikan dari Firestore
  const [labs, setLabs] = useState<LabLocationDocument[]>([]);
  // Menyimpan daftar lokasi laboratorium yang tersedia
  const [searchQuery, setSearchQuery] = useState('');
  // Menyimpan kata kunci pencarian nama, NIM, atau email praktikan
  const [selectedLabId, setSelectedLabId] = useState<string>('semua');
  // Menyimpan filter laboratorium yang sedang dipilih
  const [selectedClass, setSelectedClass] = useState<'semua' | 'A' | 'B'>('semua');
  // Menyimpan filter kelas praktikan yang sedang dipilih

  const rawLabIds = userDoc?.labIds;
  // Mengambil array ID laboratorium yang diampu asisten jika tersedia
  const rawLabId = userDoc?.labId;
  // Mengambil ID laboratorium tunggal sebagai cadangan
  const assignedLabIds = useMemo(() => {
    // Menentukan daftar ID laboratorium final yang menjadi tanggung jawab asisten
    if (rawLabIds && rawLabIds.length > 0) return rawLabIds;
    // Menggunakan daftar labIds jika tidak kosong
    if (rawLabId) return [rawLabId];
    // Menggunakan labId tunggal dalam array jika tersedia
    return [];
    // Mengembalikan array kosong jika asisten belum memiliki penugasan lab
  }, [rawLabIds, rawLabId]);

  useEffect(() => {
    // Berlangganan pembaruan real-time data praktikan, lab, dan anggota lab
    const unsubUsers = subscribePraktikanUsers((items) => setUsers(items));
    // Listener real-time untuk seluruh pengguna dengan peran praktikan
    const unsubLabs = subscribeLabs(
      (items) => setLabs(items.length > 0 ? items : buildFallbackDefaultLabs()),
      () => setLabs(buildFallbackDefaultLabs())
    );
    // Listener real-time untuk data lab dengan fallback default jika kosong/gagal
    const unsubMembers = subscribePraktikanMembersByLabIds(
      assignedLabIds,
      (items) => setMembers(items),
      () => setMembers([])
    );
    // Listener real-time untuk anggota praktikan berdasarkan lab yang diampu

    return () => {
      unsubUsers();
      unsubLabs();
      unsubMembers();
    };
    // Membersihkan semua listener Firestore saat komponen dilepas atau lab berubah
  }, [assignedLabIds]);

  const labMap = useMemo(() => {
    // Membuat peta pencarian cepat lab berdasarkan ID
    const m = new Map<string, LabLocationDocument>();
    labs.forEach((l) => m.set(l.id, l));
    return m;
  }, [labs]);

  const scopedLabs = useMemo(() => {
    // Menyaring daftar laboratorium agar hanya mencakup lab yang diampu asisten
    if (assignedLabIds.length === 0) return [];
    return labs.filter((l) => assignedLabIds.includes(l.id));
  }, [labs, assignedLabIds]);

  const students = useMemo<StudentRow[]>(() => {
    // Menggabungkan dan mendeduplikasi data praktikan dari koleksi members dan users
    if (assignedLabIds.length === 0) return [];
    const merged = new Map<string, StudentRow>();
    // Peta hasil gabungan praktikan tanpa duplikasi
    const linkedUids = new Set<string>();
    const linkedEmails = new Set<string>();
    const linkedNims = new Set<string>();
    // Set penanda UID, email, dan NIM yang sudah tercatat untuk deduplikasi

    members
      .filter((m) => assignedLabIds.includes(m.labId))
      .forEach((m) => {
        // Memasukkan data praktikan dari koleksi keanggotaan lab terlebih dahulu
        const emailLower = (m.emailLower ?? m.email ?? '').trim().toLowerCase();
        const nim = (m.nim ?? '').trim();
        if (m.uid) linkedUids.add(m.uid);
        if (emailLower) linkedEmails.add(emailLower);
        if (nim && nim !== '-') linkedNims.add(nim);
        merged.set(m.uid || m.id, {
          id: m.id,
          nama: m.nama,
          nim: nim || '-',
          email: m.email,
          labId: m.labId,
          labName: labMap.get(m.labId)?.nama || m.labId,
          kelas: m.kelas,
        });
      });

    users
      .filter((u) => u.labId && assignedLabIds.includes(u.labId))
      .forEach((u) => {
        // Menambahkan praktikan dari koleksi users jika belum ada di hasil gabungan
        const emailLower = (u.emailLower ?? u.email ?? '').trim().toLowerCase();
        const nim = (u.nim ?? '').trim();
        if (linkedUids.has(u.uid)) return;
        if (emailLower && linkedEmails.has(emailLower)) return;
        if (nim && linkedNims.has(nim)) return;
        // Melewati entri jika UID, email, atau NIM sudah terdaftar sebelumnya
        merged.set(u.uid, {
          id: u.uid,
          nama: u.nama,
          nim: nim || '-',
          email: u.email,
          labId: u.labId,
          labName: (u.labId && labMap.get(u.labId)?.nama) || `Kelas ${u.kelas || '-'}`,
          kelas: u.kelas,
        });
      });

    return Array.from(merged.values()).sort((a, b) => a.nama.localeCompare(b.nama));
    // Mengembalikan daftar praktikan yang sudah diurutkan alfabetis berdasarkan nama
  }, [members, users, assignedLabIds, labMap]);

  const filteredStudents = useMemo(() => {
    // Menyaring daftar praktikan berdasarkan filter lab, kelas, dan kata kunci pencarian
    const q = searchQuery.trim().toLowerCase();
    return students.filter((s) => {
      const matchLab = selectedLabId === 'semua' || s.labId === selectedLabId;
      // Memeriksa kecocokan filter laboratorium
      const matchClass =
        selectedClass === 'semua' || normalizeClassCode(s.kelas) === selectedClass;
      // Memeriksa kecocokan filter kelas setelah normalisasi kode kelas
      const matchQuery =
        !q ||
        s.nama.toLowerCase().includes(q) ||
        s.nim.toLowerCase().includes(q) ||
        s.email.toLowerCase().includes(q);
      // Memeriksa kecocokan kata kunci terhadap nama, NIM, atau email
      return matchLab && matchClass && matchQuery;
    });
  }, [students, selectedLabId, selectedClass, searchQuery]);

  const listRef = useRef<FlatList<StudentRow>>(null);
  const pagination = usePagination(
    filteredStudents,
    DEFAULT_PAGE_SIZE,
    `${selectedLabId}:${selectedClass}:${searchQuery}`
  );

  const renderHeader = () => (
    <View style={styles.header}>
      {/* Bagian header daftar praktikan berisi judul, metrik, dan filter */}
      <Text style={styles.screenTitle}>Daftar Praktikan Lab Diampu</Text>

      <View style={styles.metricsGrid}>
        {/* Grid ringkasan jumlah total praktikan dan laboratorium yang diampu */}
        <View style={styles.metricCard}>
          <Text style={[styles.metricVal, { color: '#0D9488' }]}>{students.length}</Text>
          <Text style={styles.metricLbl}>Total Praktikan</Text>
          <Text style={styles.metricDesc}>Lab diampu</Text>
        </View>
        <View style={styles.metricCard}>
          <Text style={styles.metricVal}>{scopedLabs.length}</Text>
          <Text style={styles.metricLbl}>Lab Diampu</Text>
          <Text style={styles.metricDesc}>Aktif</Text>
        </View>
      </View>

      {scopedLabs.length > 0 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterRow}>
          {/* Baris chip filter horizontal untuk memilih laboratorium tertentu */}
          <Pressable
            onPress={() => setSelectedLabId('semua')}
            style={[
              styles.chip,
              selectedLabId === 'semua' && styles.chipActive,
            ]}>
            <Text
              style={[
                styles.chipText,
                selectedLabId === 'semua' && styles.chipTextActive,
              ]}>
              Semua Lab
            </Text>
          </Pressable>
          {scopedLabs.map((l) => {
            const active = selectedLabId === l.id;
            return (
              <Pressable
                key={l.id}
                onPress={() => setSelectedLabId(l.id)}
                style={[styles.chip, active && styles.chipActive]}>
                <Text style={[styles.chipText, active && styles.chipTextActive]}>
                  {l.nama}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.filterRow}>
        {/* Baris chip filter horizontal untuk menyaring praktikan berdasarkan kelas */}
        {(
          [
            { key: 'semua', label: 'Semua Kelas' },
            { key: 'A', label: 'Kelas A' },
            { key: 'B', label: 'Kelas B' },
          ] as const
        ).map((c) => {
          const active = selectedClass === c.key;
          return (
            <Pressable
              key={c.key}
              onPress={() => setSelectedClass(c.key)}
              style={[styles.chip, active && styles.chipActive]}>
              <Text style={[styles.chipText, active && styles.chipTextActive]}>
                {c.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );

  return (
    <View style={styles.root}>
      {/* Kontainer utama layar daftar praktikan */}
      <View style={styles.stickySearchWrap}>
        {/* Kolom pencarian tetap di bagian atas untuk mencari praktikan */}
        <TextInput
          style={styles.searchInput}
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder="Cari nama, NIM, atau email praktikan..."
          placeholderTextColor="#94A3B8"
        />
      </View>
      <Animated.View style={[styles.listAnimWrap, pagination.transitionStyle]}>
        <FlatList
          ref={listRef}
          data={pagination.paginatedItems}
          extraData={`${selectedLabId}:${selectedClass}:${searchQuery}:${pagination.page}:${scopedLabs.length}`}
          initialNumToRender={DEFAULT_PAGE_SIZE}
          maxToRenderPerBatch={DEFAULT_PAGE_SIZE}
          windowSize={5}
          keyboardShouldPersistTaps="handled"
          removeClippedSubviews={false}
          keyExtractor={(item) => item.id}
          ListHeaderComponent={renderHeader()}
          ListFooterComponent={
            <PaginationControls
              page={pagination.page}
              totalPages={pagination.totalPages}
              totalItems={pagination.totalItems}
              startIndex={pagination.startIndex}
              endIndex={pagination.endIndex}
              accentColor="#0D9488"
              itemLabel="praktikan"
              onPageChange={(next) => pagination.setPageAndScrollTop(next, listRef)}
            />
          }
          contentContainerStyle={styles.listContent}
          onScroll={(e) => notifyHeaderScroll(e.nativeEvent.contentOffset.y)}
          scrollEventThrottle={16}
          ItemSeparatorComponent={ListItemSeparator10}
        renderItem={({ item }) => (
          <View style={styles.card}>
            {/* Kartu profil ringkas untuk setiap praktikan */}
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>{item.nama.charAt(0).toUpperCase()}</Text>
            </View>
            <View style={styles.infoCol}>
              <Text style={styles.name}>{item.nama}</Text>
              <Text style={styles.meta}>NIM: {item.nim}</Text>
              <Text style={styles.email} numberOfLines={1} ellipsizeMode="middle">
                {item.email}
              </Text>
              <View style={styles.labBadge}>
                <Text style={styles.labBadgeText} numberOfLines={1}>
                  {item.labName}
                  {item.kelas ? ` • Kelas ${normalizeClassCode(item.kelas)}` : ''}
                </Text>
              </View>
            </View>
          </View>
        )}
        ListEmptyComponent={
          <EmptyState
            title="Belum Ada Praktikan"
            message="Tidak ada praktikan terdaftar pada laboratorium atau kata kunci pencarian ini."
          />
        }
        />
      </Animated.View>
      {/* Daftar gulir praktikan hasil filter beserta tampilan kosong jika tidak ada hasil */}
    </View>
  );
}

const styles = StyleSheet.create({
  // Definisi gaya visual untuk layar daftar praktikan asisten
  root: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  listAnimWrap: {
    flex: 1,
  },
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
    paddingTop: 18,
    paddingBottom: Platform.OS === 'web' ? 100 : 32,
  },
  header: {
    gap: 12,
    marginBottom: 14,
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
    borderRadius: 20,
  },
  eyebrowText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#0D9488',
    letterSpacing: 0.6,
  },
  readOnlyPill: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 20,
  },
  readOnlyText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#475569',
  },
  screenTitle: {
    fontSize: 22,
    fontWeight: '700',
    color: '#0F172A',
    letterSpacing: -0.3,
  },
  screenSubtitle: {
    fontSize: 13,
    color: '#475569',
    lineHeight: 19,
  },
  metricsGrid: {
    flexDirection: 'row',
    gap: 10,
  },
  metricCard: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
    gap: 2,
  },
  metricVal: {
    fontSize: 24,
    fontWeight: '900',
    color: '#0F172A',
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
  searchInput: {
    minHeight: 44,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 12,
    fontSize: 13.5,
    color: '#0F172A',
  },
  filterRow: {
    gap: 8,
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
    backgroundColor: '#0D9488',
    borderColor: '#0D9488',
  },
  chipText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
  },
  chipTextActive: {
    color: '#FFFFFF',
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  avatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#F0FDFA',
    borderWidth: 1,
    borderColor: '#99F6E4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontSize: 15,
    fontWeight: '800',
    color: '#0D9488',
  },
  infoCol: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  name: {
    fontSize: 14,
    fontWeight: '800',
    color: '#0F172A',
  },
  meta: {
    fontSize: 12,
    fontWeight: '600',
    color: '#475569',
  },
  email: {
    fontSize: 12,
    color: '#64748B',
  },
  labBadge: {
    alignSelf: 'flex-start',
    marginTop: 4,
    backgroundColor: '#F0FDFA',
    borderColor: '#99F6E4',
    borderWidth: 1,
    borderRadius: 20,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  labBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#0D9488',
  },
});
