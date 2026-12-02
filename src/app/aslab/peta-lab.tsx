import { router, type Href } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
// Mengimpor router Expo, hooks React, dan komponen antarmuka dasar React Native.

import { DeviceStatusBanner } from '@/components/device-status-banner';
import { LabActivitySheet } from '@/components/lab-activity-sheet';
import { LabMapView, UserLocationState } from '@/components/lab-map-view';
import { Colors } from '@/constants/theme';
import { useAuth } from '@/context/auth-context';
import { useDeviceResilience } from '@/hooks/use-device-resilience';
import { subscribeLabActivities } from '@/services/lab-activity-service';
import { calculateDistanceMeters } from '@/services/location-service';
import { LabWithActivity } from '@/types/praktikum';
// Mengimpor komponen peta/sheet lab, banner status perangkat, tema, konteks auth, hook konektivitas, layanan aktivitas/jarak lab, dan tipe data.

export default function AslabPetaLabScreen() {
  // Komponen halaman peta interaktif untuk memantau lokasi dan aktivitas laboratorium Aslab.
  const { userDoc } = useAuth();
  // Mengambil data profil Aslab aktif termasuk daftar mata kuliah yang dikelola.
  const device = useDeviceResilience({ checkLocation: false });
  // Memantau status koneksi jaringan perangkat tanpa memicu pengecekan izin lokasi otomatis.
  const [activities, setActivities] = useState<LabWithActivity[]>([]);
  // Menyimpan daftar seluruh laboratorium beserta status aktivitas sesi yang sedang berjalan.
  const [selectedLabId, setSelectedLabId] = useState<string | null>(null);
  // Menyimpan ID laboratorium yang sedang dipilih pengguna untuk membuka lembar detail.
  const [loading, setLoading] = useState<boolean>(true);
  // Menandai apakah data aktivitas spasial laboratorium masih dalam proses pemuatan awal.
  const [userLocation, setUserLocation] = useState<UserLocationState | null>(null);
  // Menyimpan koordinat GPS terkini pengguna yang dikirim dari komponen peta.
  const [statusFilter, setStatusFilter] = useState<'all' | 'ongoing' | 'idle'>('all');
  // Menyimpan filter status tampilan lab pada peta (semua, aktif, atau idle).

  const managedCourseIds = useMemo(
    () => userDoc?.managedCourseIds ?? [],
    [userDoc?.managedCourseIds]
  );
  // Menurunkan daftar ID mata kuliah yang dikelola Aslab agar referensi tetap stabil.

  const userCoordsRef = useRef<UserLocationState | null>(null);
  // Menyimpan referensi koordinat terbaru pengguna agar dapat dibaca oleh listener realtime tanpa re-subscribe.

  const handleUserLocationChange = useCallback((loc: UserLocationState | null) => {
    userCoordsRef.current = loc;
    // Memperbarui referensi koordinat GPS terbaru untuk kebutuhan listener layanan.
    setUserLocation(loc);
    // Memperbarui state lokasi pengguna agar jarak dan status GPS live ikut terhitung ulang.
  }, []);

  useEffect(() => {
    const unsub = subscribeLabActivities(
      (data) => {
        setActivities(data);
        // Menyimpan data aktivitas laboratorium terbaru dari Firestore secara realtime.
        setLoading(false);
        // Menghentikan indikator pemuatan setelah snapshot pertama diterima.
      },
      () => userCoordsRef.current,
      () => {
        setLoading(false);
        // Menghentikan indikator pemuatan jika terjadi kegagalan pada listener Firestore.
      }
    );
    // Mendaftarkan listener realtime untuk data laboratorium dan sesi aktifnya.

    return () => unsub();
    // Melepas listener Firestore saat komponen dilepas dari tampilan.
  }, []);

  const handleSelectLab = useCallback((activity: LabWithActivity) => {
    setSelectedLabId(activity.lab.id);
    // Menetapkan laboratorium terpilih ketika pin pada peta ditekan.
  }, []);

  const handleCloseSheet = useCallback(() => {
    setSelectedLabId(null);
    // Menutup lembar detail aktivitas laboratorium dengan mengosongkan ID terpilih.
  }, []);

  const activitiesWithDistance = useMemo(() => {
    if (!userLocation) return activities;
    // Mengembalikan data asli tanpa perhitungan jarak bila lokasi GPS pengguna belum tersedia.
    return activities.map((item) => {
      const distanceMeters = calculateDistanceMeters(
        userLocation.latitude,
        userLocation.longitude,
        item.lab.latitude,
        item.lab.longitude
      );
      // Menghitung jarak dalam meter antara posisi pengguna dan koordinat masing-masing lab.
      return {
        ...item,
        distanceMeters,
        isUserInsideRadius: distanceMeters <= item.lab.radiusMeter,
      };
      // Menyisipkan jarak terbaru dan status apakah pengguna berada dalam radius geofence lab.
    });
  }, [activities, userLocation]);
  // Menghitung ulang jarak tiap laboratorium setiap kali data aktivitas atau lokasi GPS berubah.

  const courseScopedActivities = useMemo(() => {
    if (managedCourseIds.length === 0) return activitiesWithDistance;
    // Menampilkan seluruh lab apabila Aslab tidak dibatasi pada mata kuliah tertentu.
    const set = new Set(managedCourseIds);
    // Membuat himpunan ID mata kuliah kelolaan untuk pencarian cepat.
    return activitiesWithDistance.filter((a) => !a.lab.courseId || set.has(a.lab.courseId));
    // Menyaring laboratorium agar hanya menampilkan lab milik mata kuliah yang dikelola.
  }, [activitiesWithDistance, managedCourseIds]);

  const filteredActivities = useMemo(() => {
    if (statusFilter === 'ongoing') {
      return courseScopedActivities.filter((a) => Boolean(a.ongoingSession));
      // Menyaring hanya laboratorium yang memiliki sesi praktikum sedang berlangsung.
    }
    if (statusFilter === 'idle') {
      return courseScopedActivities.filter((a) => !a.ongoingSession);
      // Menyaring hanya laboratorium yang sedang tidak memiliki sesi aktif (idle).
    }
    return courseScopedActivities;
    // Mengembalikan semua lab dalam cakupan mata kuliah saat filter disetel ke semua.
  }, [courseScopedActivities, statusFilter]);

  const selectedActivity = useMemo(() => {
    return filteredActivities.find((a) => a.lab.id === selectedLabId) || null;
  }, [filteredActivities, selectedLabId]);
  // Mencari objek aktivitas lab yang sesuai dengan selectedLabId untuk ditampilkan di bottom sheet.

  const totalLabs = courseScopedActivities.length;
  // Menghitung jumlah keseluruhan laboratorium dalam cakupan Aslab.
  const activeSessionsCount = courseScopedActivities.filter((a) => Boolean(a.ongoingSession)).length;
  // Menghitung jumlah laboratorium yang sedang memiliki sesi praktikum aktif.
  const idleLabsCount = totalLabs - activeSessionsCount;
  // Menghitung jumlah laboratorium yang sedang dalam status idle.

  return (
    <View style={styles.root}>
      {/* Wadah utama halaman peta laboratorium Aslab. */}
      <View style={styles.centerContainer}>
        {/* Kontainer tengah responsif dengan lebar maksimum agar rapi di layar lebar. */}
        <View style={styles.topHeader}>
          {/* Bagian header atas yang berisi judul, chip filter status, dan ringkasan metrik. */}
          <View style={styles.headerTitleRow}>
            {/* Baris judul halaman bersama tombol filter status lab. */}
            <View style={styles.headerTitleCol}>
              <Text style={styles.screenTitle}>Peta Laboratorium Aslab</Text>
            </View>
            <View style={styles.filterChipGroup}>
              {/* Kelompok chip untuk menyaring tampilan peta berdasarkan status Semua, Aktif, atau Idle. */}
              {(
                [
                  { key: 'all', label: 'Semua' },
                  { key: 'ongoing', label: 'Aktif' },
                  { key: 'idle', label: 'Idle' },
                ] as const
              ).map((f) => {
                const active = statusFilter === f.key;
                return (
                  <Pressable
                    key={f.key}
                    onPress={() => setStatusFilter(f.key)}
                    style={[styles.filterChip, active && styles.filterChipActive]}>
                    <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>
                      {f.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={styles.metricsBar}>
            {/* Bilah ringkasan metrik jumlah total lab, praktikum aktif, lab idle, dan status GPS live. */}
            <View style={styles.metricItem}>
              <Text style={styles.metricValue}>{totalLabs}</Text>
              <Text style={styles.metricLabel}>Total Lab</Text>
            </View>
            <View style={styles.metricDivider} />
            <View style={styles.metricItem}>
              <Text style={[styles.metricValue, { color: '#16A34A' }]}>
                {activeSessionsCount}
              </Text>
              <Text style={styles.metricLabel}>Praktikum Aktif</Text>
            </View>
            <View style={styles.metricDivider} />
            <View style={styles.metricItem}>
              <Text style={[styles.metricValue, { color: '#64748B' }]}>
                {idleLabsCount}
              </Text>
              <Text style={styles.metricLabel}>Lab Idle</Text>
            </View>
            <View style={styles.metricDivider} />
            <View style={styles.metricItem}>
              <Text
                style={[
                  styles.metricValue,
                  { fontSize: 13, color: userLocation ? Colors.aslabPrimary : '#64748B' },
                ]}>
                {userLocation ? 'Aktif' : 'Mencari'}
              </Text>
              <Text style={styles.metricLabel}>GPS Live</Text>
            </View>
          </View>
        </View>

        <View style={styles.mapArea}>
          {/* Area utama peta interaktif beserta banner offline, indikator muat, dan sheet detail lab. */}
          {!device.isOnline ? (
            <View style={{ paddingTop: 4 }}>
              {/* Banner peringatan ketika perangkat terdeteksi dalam kondisi offline. */}
              <DeviceStatusBanner type="offline" onRetry={device.refresh} />
            </View>
          ) : null}
          {loading ? (
            <View style={styles.loadingContainer}>
              {/* Tampilan indikator pemuatan saat data spasial lab belum selesai diambil. */}
              <ActivityIndicator size="large" color={Colors.aslabPrimary} />
              <Text style={styles.loadingText}>Memuat data spasial laboratorium...</Text>
            </View>
          ) : (
            <LabMapView
              activities={filteredActivities}
              selectedLabId={selectedLabId}
              onSelectLab={handleSelectLab}
              accentColor={Colors.aslabPrimary}
              onUserLocationChange={handleUserLocationChange}
            />
          )}
          {/* Menampilkan komponen peta laboratorium setelah pemuatan selesai. */}

          {selectedActivity && (
            <View style={styles.sheetOverlay}>
              {/* Overlay lembar detail aktivitas lab yang dipilih beserta tombol navigasi ke jadwal. */}
              <LabActivitySheet
                activity={selectedActivity}
                role="aslab"
                onClose={handleCloseSheet}
                onNavigateToSession={() => router.push('/aslab/jadwal' as Href)}
              />
            </View>
          )}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // Definisi gaya tampilan untuk header, filter chip, metrik bar, area peta, dan overlay sheet detail lab.
  root: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  centerContainer: {
    flex: 1,
    maxWidth: 960,
    width: '100%',
    alignSelf: 'center',
  },
  topHeader: {
    paddingHorizontal: Platform.OS === 'web' ? 20 : 14,
    paddingTop: 12,
    paddingBottom: 12,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    gap: 10,
  },
  breadcrumbPill: {
    alignSelf: 'flex-start',
    backgroundColor: Colors.aslabTint,
    borderWidth: 1,
    borderColor: Colors.aslabBorder,
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  breadcrumbPressed: {
    opacity: 0.75,
  },
  breadcrumbText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: Colors.aslabPrimary,
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  headerTitleCol: {
    flex: 1,
    minWidth: 0,
  },
  filterChipGroup: {
    flexDirection: 'row',
    gap: 6,
  },
  filterChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#F8FAFC',
  },
  filterChipActive: {
    backgroundColor: Colors.aslabPrimary,
    borderColor: Colors.aslabPrimary,
  },
  filterChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
  },
  filterChipTextActive: {
    color: '#FFFFFF',
  },
  screenTitle: {
    fontSize: 22,
    fontWeight: '700',
    color: '#0F172A',
    letterSpacing: -0.3,
  },
  screenSubtitle: {
    fontSize: 11.5,
    fontWeight: '500',
    color: '#64748B',
    marginTop: 2,
  },
  liveIndicatorBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 0,
    gap: 5,
    backgroundColor: Colors.aslabTint,
    borderWidth: 1,
    borderColor: Colors.aslabBorder,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  liveText: {
    fontSize: 10,
    fontWeight: '800',
    color: Colors.aslabPrimary,
    letterSpacing: 0.4,
  },
  metricsBar: {
    flexDirection: 'row',
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingVertical: 8,
    paddingHorizontal: 12,
    alignItems: 'center',
  },
  metricItem: {
    flex: 1,
    alignItems: 'center',
  },
  metricValue: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0F172A',
  },
  metricLabel: {
    fontSize: 10,
    fontWeight: '600',
    color: '#64748B',
    marginTop: 1,
  },
  metricDivider: {
    width: 1,
    height: 22,
    backgroundColor: '#CBD5E1',
  },
  mapArea: {
    flex: 1,
    position: 'relative',
    overflow: 'hidden',
  },
  loadingContainer: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  loadingText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#64748B',
  },
  sheetOverlay: {
    position: 'absolute',
    left: 10,
    right: 10,
    bottom: 10,
    zIndex: 20,
  },
});
