import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
// Mengimpor hook React dan komponen UI dasar React Native

import { DeviceStatusBanner } from '@/components/device-status-banner';
import { LabActivitySheet } from '@/components/lab-activity-sheet';
import { LabMapView, UserLocationState } from '@/components/lab-map-view';
import { useAuth } from '@/context/auth-context';
import { useDeviceResilience } from '@/hooks/use-device-resilience';
import { subscribeLabActivities } from '@/services/lab-activity-service';
import { calculateDistanceMeters } from '@/services/location-service';
import { LabWithActivity } from '@/types/praktikum';
// Mengimpor komponen peta/sheet, konteks autentikasi, hook jaringan, layanan aktivitas lab & lokasi, serta tipe data

export default function AsistenPetaLabScreen() {
  // Layar pemantauan peta lokasi dan aktivitas laboratorium untuk asisten
  const { userDoc } = useAuth();
  // Mengambil data dokumen pengguna asisten yang sedang login
  const device = useDeviceResilience({ checkLocation: false });
  // Memantau status konektivitas perangkat tanpa memeriksa izin lokasi di hook ini
  const [activities, setActivities] = useState<LabWithActivity[]>([]);
  // Menyimpan daftar laboratorium beserta informasi aktivitas sesi real-time
  const [selectedLabId, setSelectedLabId] = useState<string | null>(null);
  // Menyimpan ID laboratorium yang sedang dipilih untuk ditampilkan pada bottom sheet
  const [loading, setLoading] = useState<boolean>(true);
  // Menandai status pemuatan awal data spasial laboratorium
  const [userLocation, setUserLocation] = useState<UserLocationState | null>(null);
  // Menyimpan koordinat GPS terkini pengguna dari komponen peta
  const [scopeFilter, setScopeFilter] = useState<'diampu' | 'semua'>('diampu');
  // Menyimpan filter cakupan peta antara lab yang diampu atau seluruh lab

  const rawLabIds = userDoc?.labIds;
  // Mengambil array ID laboratorium yang diampu asisten jika tersedia
  const rawLabId = userDoc?.labId;
  // Mengambil ID laboratorium tunggal sebagai cadangan
  const assignedLabIds = useMemo(() => {
    // Menentukan daftar ID laboratorium final yang menjadi tanggung jawab asisten
    if (rawLabIds && rawLabIds.length > 0) return rawLabIds;
    if (rawLabId) return [rawLabId];
    return [];
  }, [rawLabIds, rawLabId]);

  const userCoordsRef = useRef<UserLocationState | null>(null);
  // Menyimpan referensi koordinat pengguna terbaru agar dapat dibaca listener tanpa re-subscribe

  const handleUserLocationChange = useCallback((loc: UserLocationState | null) => {
    // Memperbarui referensi dan state lokasi pengguna saat GPS peta berubah
    userCoordsRef.current = loc;
    setUserLocation(loc);
  }, []);

  // Subscribe real-time aktivitas laboratorium dari Firestore
  useEffect(() => {
    // Berlangganan pembaruan real-time aktivitas seluruh laboratorium
    const unsub = subscribeLabActivities(
      (data) => {
        setActivities(data);
        setLoading(false);
      },
      () => userCoordsRef.current,
      () => {
        setLoading(false);
      }
    );
    // Listener Firestore untuk data lab dan sesi aktif sekaligus mematikan indikator muat

    return () => unsub();
    // Membersihkan listener aktivitas lab saat komponen dilepas
  }, []);

  const handleSelectLab = useCallback((activity: LabWithActivity) => {
    // Menetapkan laboratorium terpilih ketika pin atau kartu lab ditekan
    setSelectedLabId(activity.lab.id);
  }, []);

  const handleCloseSheet = useCallback(() => {
    // Menutup bottom sheet detail aktivitas laboratorium
    setSelectedLabId(null);
  }, []);

  const activitiesWithDistance = useMemo(() => {
    // Menghitung jarak pengguna ke setiap laboratorium dan status berada dalam radius
    if (!userLocation) return activities;
    return activities.map((item) => {
      const distanceMeters = calculateDistanceMeters(
        userLocation.latitude,
        userLocation.longitude,
        item.lab.latitude,
        item.lab.longitude
      );
      // Menghitung jarak dalam meter antara posisi pengguna dan koordinat lab
      return {
        ...item,
        distanceMeters,
        isUserInsideRadius: distanceMeters <= item.lab.radiusMeter,
      };
      // Menyertakan jarak dan status apakah pengguna berada di dalam radius presensi lab
    });
  }, [activities, userLocation]);

  const scopedActivities = useMemo(() => {
    // Menyaring aktivitas laboratorium sesuai filter cakupan (Lab Saya atau Semua)
    if (scopeFilter === 'semua') return activitiesWithDistance;
    return activitiesWithDistance.filter((a) => assignedLabIds.includes(a.lab.id));
  }, [activitiesWithDistance, scopeFilter, assignedLabIds]);

  const selectedActivity = useMemo(() => {
    // Mencari objek aktivitas laboratorium yang sesuai dengan selectedLabId aktif
    return scopedActivities.find((a) => a.lab.id === selectedLabId) || null;
  }, [scopedActivities, selectedLabId]);

  // Metrik ringkasan untuk asisten
  const totalLabs = scopedActivities.length;
  // Jumlah total laboratorium pada cakupan filter yang aktif
  const activeSessionsCount = scopedActivities.filter((a) => Boolean(a.ongoingSession)).length;
  // Jumlah laboratorium yang sedang menjalankan sesi praktikum aktif
  const idleLabsCount = totalLabs - activeSessionsCount;
  // Jumlah laboratorium yang sedang tidak memiliki sesi aktif (idle)

  return (
    <View style={styles.root}>
      {/* Kontainer utama layar pemantauan peta laboratorium */}
      <View style={styles.centerContainer}>
        {/* Pembungkus konten terpusat agar rapi di layar lebar maupun ponsel */}
        {/* Top Header */}
        <View style={styles.topHeader}>
          {/* Header atas berisi judul layar, pemilih cakupan lab, dan ringkasan metrik */}
          <View style={styles.headerTitleRow}>
            <View style={styles.headerTitleCol}>
              <Text style={styles.screenTitle}>Monitoring Peta Laboratorium</Text>
            </View>
            <View style={styles.scopeChipGroup}>
              {/* Grup tombol filter cakupan antara Lab Saya dan Semua Lab */}
              <Pressable
                onPress={() => setScopeFilter('diampu')}
                style={[styles.scopeChip, scopeFilter === 'diampu' && styles.scopeChipActive]}>
                <Text
                  style={[
                    styles.scopeChipText,
                    scopeFilter === 'diampu' && styles.scopeChipTextActive,
                  ]}>
                  Lab Saya ({assignedLabIds.length})
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setScopeFilter('semua')}
                style={[styles.scopeChip, scopeFilter === 'semua' && styles.scopeChipActive]}>
                <Text
                  style={[
                    styles.scopeChipText,
                    scopeFilter === 'semua' && styles.scopeChipTextActive,
                  ]}>
                  Semua ({activitiesWithDistance.length})
                </Text>
              </Pressable>
            </View>
          </View>

          {/* Metrics Overview Bar */}
          <View style={styles.metricsBar}>
            {/* Bar ringkasan metrik jumlah lab, praktikum aktif, lab idle, dan status GPS */}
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
                  { fontSize: 13, color: userLocation ? '#0D9488' : '#64748B' },
                ]}>
                {userLocation ? 'Aktif' : 'Mencari'}
              </Text>
              <Text style={styles.metricLabel}>GPS Live</Text>
            </View>
          </View>
        </View>

        {/* Map Area */}
        <View style={styles.mapArea}>
          {/* Area utama tampilan peta interaktif, banner offline, dan sheet detail */}
          {!device.isOnline ? (
            <View style={{ paddingHorizontal: Platform.OS === 'web' ? 20 : 14, paddingTop: 10 }}>
              {/* Banner peringatan ketika perangkat sedang offline */}
              <DeviceStatusBanner type="offline" onRetry={device.refresh} />
            </View>
          ) : null}
          {loading ? (
            <View style={styles.loadingContainer}>
              {/* Indikator pemuatan saat menghubungkan data spasial laboratorium */}
              <ActivityIndicator size="large" color="#0D9488" />
              <Text style={styles.loadingText}>Menghubungkan ke data spasial laboratorium...</Text>
            </View>
          ) : (
            <LabMapView
              activities={scopedActivities}
              selectedLabId={selectedLabId}
              onSelectLab={handleSelectLab}
              accentColor="#0D9488"
              onUserLocationChange={handleUserLocationChange}
            />
          )}

          {/* Bottom Sheet Detail */}
          {selectedActivity && (
            <View style={styles.sheetOverlay}>
              {/* Overlay bottom sheet yang menampilkan detail aktivitas lab terpilih */}
              <LabActivitySheet
                activity={selectedActivity}
                role="asprak"
                userLabIds={assignedLabIds}
                onClose={handleCloseSheet}
              />
            </View>
          )}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // Definisi gaya visual untuk layar monitoring peta laboratorium asisten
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
    backgroundColor: '#F0FDFA',
    borderWidth: 1,
    borderColor: '#99F6E4',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 20,
  },
  breadcrumbPressed: {
    opacity: 0.7,
  },
  breadcrumbText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#0D9488',
  },
  headerTitleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 8,
  },
  headerTitleCol: {
    flex: 1,
    minWidth: 0,
  },
  scopeChipGroup: {
    flexDirection: 'row',
    gap: 6,
  },
  scopeChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#F8FAFC',
  },
  scopeChipActive: {
    backgroundColor: '#0D9488',
    borderColor: '#0D9488',
  },
  scopeChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
  },
  scopeChipTextActive: {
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
    backgroundColor: '#F0FDFA',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#99F6E4',
    gap: 5,
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#0D9488',
  },
  liveText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#0F766E',
    letterSpacing: 0.4,
  },
  metricsBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  metricItem: {
    flex: 1,
    alignItems: 'center',
  },
  metricValue: {
    fontSize: 16,
    fontWeight: '900',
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
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    backgroundColor: '#F8FAFC',
  },
  loadingText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#64748B',
  },
  sheetOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 20,
  },
});
