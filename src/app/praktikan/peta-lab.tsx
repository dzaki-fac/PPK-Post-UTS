import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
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
// Mengimpor komponen peta/sheet lab, konteks autentikasi, hook jaringan, layanan lokasi/aktivitas lab, dan tipe data

export default function PraktikanPetaLabScreen() {
  // Komponen layar peta laboratorium interaktif untuk peran praktikan
  const { userDoc } = useAuth();
  // Mengambil data dokumen profil praktikan yang sedang masuk
  const device = useDeviceResilience({ checkLocation: false });
  // Memantau status konektivitas internet perangkat secara real-time
  const [activities, setActivities] = useState<LabWithActivity[]>([]);
  // State daftar laboratorium beserta aktivitas sesi yang sedang berlangsung
  const [selectedLabId, setSelectedLabId] = useState<string | null>(null);
  // State ID laboratorium yang sedang dipilih untuk ditampilkan di bottom sheet
  const [loading, setLoading] = useState<boolean>(true);
  // State indikator pemuatan awal data aktivitas laboratorium
  const [userLocation, setUserLocation] = useState<UserLocationState | null>(null);
  // State koordinat GPS terkini milik praktikan

  // Ref untuk user coords agar callback subscribeLabActivities selalu membaca nilai terbaru
  const userCoordsRef = useRef<UserLocationState | null>(null);
  // Menyimpan referensi koordinat pengguna agar selalu mutakhir di dalam listener Firestore

  const handleUserLocationChange = useCallback((loc: UserLocationState | null) => {
    // Menangani pembaruan lokasi GPS dari komponen peta
    userCoordsRef.current = loc;
    // Menyimpan lokasi terbaru ke ref tanpa memicu ulang subscription
    setUserLocation(loc);
    // Memperbarui state lokasi untuk menghitung ulang jarak ke setiap laboratorium
  }, []);

  // Subscribe real-time aktivitas laboratorium dari Firestore
  useEffect(() => {
    // Mendaftarkan listener real-time aktivitas laboratorium saat layar dimuat
    const unsub = subscribeLabActivities(
      (data) => {
        setActivities(data);
        // Menyimpan daftar aktivitas laboratorium terbaru ke state
        setLoading(false);
        // Menghentikan indikator pemuatan setelah data diterima
      },
      () => userCoordsRef.current,
      () => {
        setLoading(false);
        // Menghentikan indikator pemuatan apabila terjadi kesalahan listener
      }
    );

    return () => unsub();
    // Membersihkan subscription Firestore saat komponen tidak lagi ditampilkan
  }, []);

  const handleSelectLab = useCallback((activity: LabWithActivity) => {
    // Menyimpan ID laboratorium yang dipilih pengguna pada peta
    setSelectedLabId(activity.lab.id);
  }, []);

  const handleCloseSheet = useCallback(() => {
    // Menutup bottom sheet detail aktivitas laboratorium
    setSelectedLabId(null);
  }, []);

  const activitiesWithDistance = useMemo(() => {
    // Menghitung jarak pengguna ke setiap lab dan menentukan status di dalam radius geofencing
    if (!userLocation) return activities;
    // Mengembalikan data asli jika lokasi GPS pengguna belum tersedia
    return activities.map((item) => {
      const distanceMeters = calculateDistanceMeters(
        userLocation.latitude,
        userLocation.longitude,
        item.lab.latitude,
        item.lab.longitude
      );
      // Menghitung jarak garis lurus dalam meter antara posisi pengguna dan koordinat lab
      return {
        ...item,
        distanceMeters,
        isUserInsideRadius: distanceMeters <= item.lab.radiusMeter,
      };
    });
  }, [activities, userLocation]);

  const selectedActivity = useMemo(() => {
    // Mencari data aktivitas laboratorium yang sesuai dengan selectedLabId
    return activitiesWithDistance.find((a) => a.lab.id === selectedLabId) || null;
  }, [activitiesWithDistance, selectedLabId]);

  // Metrik ringkasan untuk header
  const totalLabs = activitiesWithDistance.length;
  // Menghitung total laboratorium yang terdaftar pada peta
  const activeSessionsCount = activitiesWithDistance.filter((a) => Boolean(a.ongoingSession)).length;
  // Menghitung jumlah laboratorium yang sedang memiliki sesi praktikum aktif
  const insideRadiusCount = activitiesWithDistance.filter((a) => Boolean(a.isUserInsideRadius)).length;
  // Menghitung jumlah laboratorium yang berada di dalam jangkauan radius GPS pengguna

  const userClass = userDoc?.kelas;
  // Mengambil kode kelas terdaftar milik praktikan untuk diteruskan ke detail lab

  return (
    <View style={styles.root}>
      {/* Wadah utama halaman peta laboratorium */}
      <View style={styles.centerContainer}>
        {/* Kontainer terpusat untuk menjaga lebar maksimum tampilan */}
        {/* Top Breadcrumb & Title */}
        <View style={styles.topHeader}>
          {/* Bagian header yang menampilkan judul layar dan ringkasan metrik */}
          <View style={styles.headerTitleRow}>
            <View style={styles.headerTitleCol}>
              <Text style={styles.screenTitle}>Peta Laboratorium</Text>
            </View>
          </View>

          {/* Quick Metrics Bar */}
          <View style={styles.metricsBar}>
            {/* Bilah ringkasan total lab, sesi aktif, jumlah dalam radius, dan status GPS */}
            <View style={styles.metricItem}>
              <Text style={styles.metricValue}>{totalLabs}</Text>
              <Text style={styles.metricLabel}>Total Lab</Text>
            </View>
            <View style={styles.metricDivider} />
            <View style={styles.metricItem}>
              <Text style={[styles.metricValue, { color: '#16A34A' }]}>
                {activeSessionsCount}
              </Text>
              <Text style={styles.metricLabel}>Sesi Aktif</Text>
            </View>
            <View style={styles.metricDivider} />
            <View style={styles.metricItem}>
              <Text
                style={[
                  styles.metricValue,
                  { color: insideRadiusCount > 0 ? '#16A34A' : '#EA580C' },
                ]}>
                {insideRadiusCount}
              </Text>
              <Text style={styles.metricLabel}>Dalam Radius</Text>
            </View>
            <View style={styles.metricDivider} />
            <View style={styles.metricItem}>
              <Text
                style={[
                  styles.metricValue,
                  { fontSize: 13, color: userLocation ? '#16A34A' : '#64748B' },
                ]}>
                {userLocation ? 'Aktif' : 'Mencari'}
              </Text>
              <Text style={styles.metricLabel}>GPS Live</Text>
            </View>
          </View>
        </View>

        {/* Map View Area */}
        <View style={styles.mapArea}>
          {/* Area utama peta interaktif, banner offline, loading, dan bottom sheet detail */}
          {!device.isOnline ? (
            <View style={{ paddingHorizontal: Platform.OS === 'web' ? 20 : 14, paddingTop: 10 }}>
              {/* Banner peringatan ketika koneksi internet perangkat terputus */}
              <DeviceStatusBanner type="offline" onRetry={device.refresh} />
            </View>
          ) : null}
          {loading ? (
            <View style={styles.loadingContainer}>
              {/* Tampilan indikator pemuatan saat data peta masih disinkronkan */}
              <ActivityIndicator size="large" color="#EA580C" />
              <Text style={styles.loadingText}>Memuat peta & aktivitas laboratorium...</Text>
            </View>
          ) : (
            <LabMapView
              activities={activitiesWithDistance}
              selectedLabId={selectedLabId}
              onSelectLab={handleSelectLab}
              accentColor="#EA580C"
              onUserLocationChange={handleUserLocationChange}
            />
          )}

          {/* Bottom Sheet Detail saat sebuah Lab dipilih */}
          {selectedActivity && (
            <View style={styles.sheetOverlay}>
              {/* Lapisan overlay bottom sheet untuk menampilkan informasi detail lab terpilih */}
              <LabActivitySheet
                activity={selectedActivity}
                role="praktikan"
                userClass={userClass}
                userLabId={userDoc?.labId}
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
  // Kumpulan gaya tata letak untuk header, bilah metrik, area peta, dan overlay bottom sheet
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
    backgroundColor: '#FFF7ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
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
    color: '#EA580C',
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
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#86EFAC',
    gap: 5,
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#16A34A',
  },
  liveText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#15803D',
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
    minHeight: 0,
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
