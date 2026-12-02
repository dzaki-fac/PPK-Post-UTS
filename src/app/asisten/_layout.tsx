import { Redirect, Tabs, type Href } from 'expo-router';
import React from 'react';
import { ActivityIndicator, Platform, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
// Mengimpor komponen navigasi Expo Router, React Native, dan safe area insets

import { RoleHeader } from '@/components/role-header';
import {
  TabCalendarIcon,
  TabChartIcon,
  TabDocumentIcon,
  TabMapIcon,
  TabUsersIcon,
} from '@/components/tab-icons';
import { useAuth } from '@/context/auth-context';
import { getHomeRouteByRole } from '@/utils/role';
// Mengimpor header peran, ikon tab bar, konteks autentikasi, dan utilitas rute berdasarkan peran

export default function AsistenLayout() {
  // Mendeklarasikan layout utama navigasi tab khusus untuk pengguna berperan Asprak
  const { user, userDoc, loading, role } = useAuth();
  // Mengambil status autentikasi, dokumen profil pengguna, status loading, dan peran aktif
  const insets = useSafeAreaInsets();
  // Mengambil jarak safe area layar untuk menyesuaikan padding bawah tab bar

  if (loading) {
    // Menampilkan tampilan loading selama proses verifikasi sesi autentikasi berlangsung
    return (
      <View style={styles.loadingContainer}>
        {/* Wadah utama layar loading yang memusatkan indikator dan teks */}
        <ActivityIndicator size="large" color="#0D9488" />
        {/* Indikator animasi putar selama verifikasi akses Asprak */}
        <Text style={styles.loadingText}>Memverifikasi akses Asprak...</Text>
        {/* Teks status verifikasi akses */}
      </View>
    );
  }

  if (!user || !userDoc) {
    // Mengalihkan ke halaman login jika pengguna belum masuk atau data profil tidak ditemukan
    return <Redirect href={'/login' as Href} />;
    // Mengarahkan pengguna secara otomatis ke rute login
  }

  if (role !== 'asprak') {
    // Membatasi akses layout ini hanya untuk peran Asprak
    return <Redirect href={getHomeRouteByRole(role)} />;
    // Mengalihkan pengguna ke halaman beranda sesuai peran masing-masing
  }

  const bottomPadding = Platform.OS === 'web' ? 8 : Math.max(insets.bottom, 14) + 8;
  // Menghitung jarak padding bawah tab bar agar aman pada perangkat mobile maupun web
  const tabHeight = Platform.OS === 'web' ? 58 : 56 + bottomPadding;
  // Menghitung tinggi total tab bar berdasarkan platform dan padding bawah

  return (
    <View style={styles.container}>
      {/* Wadah utama halaman layout Asprak */}
      <RoleHeader />
      {/* Menampilkan header informasi peran dan profil pengguna di bagian atas */}
      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: '#0D9488',
          tabBarInactiveTintColor: '#64748B',
          tabBarStyle: [
            styles.tabBar,
            {
              height: tabHeight,
              paddingBottom: bottomPadding,
              paddingTop: 6,
            },
            Platform.OS === 'web' && styles.tabBarWeb,
          ],
          tabBarItemStyle: {
            justifyContent: 'center',
            alignItems: 'center',
            paddingTop: 3,
            paddingBottom: 2,
          },
          tabBarLabelStyle: {
            fontSize: 10.5,
            fontWeight: '700',
            marginTop: 1.5,
            marginBottom: Platform.OS === 'android' ? 2 : 0,
          },
        }}>
        {/* Navigator tab bawah untuk berpindah antar fitur utama Asprak */}
        <Tabs.Screen
          name="jadwal"
          options={{
            title: 'Jadwal Praktikum',
            tabBarLabel: 'Sesi',
            tabBarIcon: ({ color, focused }) => (
              <TabCalendarIcon color={color} focused={focused} />
            ),
          }}
        />
        {/* Tab daftar jadwal dan pelaksanaan sesi praktikum */}
        <Tabs.Screen
          name="mahasiswa"
          options={{
            title: 'Kelas Saya',
            tabBarLabel: 'Kelas',
            tabBarIcon: ({ color, focused }) => (
              <TabUsersIcon color={color} focused={focused} />
            ),
          }}
        />
        {/* Tab daftar mahasiswa dan kelas yang diampu */}
        <Tabs.Screen
          name="peta-lab"
          options={{
            title: 'Peta Laboratorium',
            tabBarLabel: 'Peta Lab',
            tabBarIcon: ({ color, focused }) => (
              <TabMapIcon color={color} focused={focused} />
            ),
          }}
        />
        {/* Tab pemantauan peta lokasi laboratorium secara real-time */}
        <Tabs.Screen
          name="moderasi-izin"
          options={{
            title: 'Moderasi Izin',
            tabBarLabel: 'Izin',
            tabBarIcon: ({ color, focused }) => (
              <TabDocumentIcon color={color} focused={focused} />
            ),
          }}
        />
        {/* Tab moderasi pengajuan izin praktikan */}
        <Tabs.Screen
          name="rekap"
          options={{
            title: 'Rekap Presensi',
            tabBarLabel: 'Rekap',
            tabBarIcon: ({ color, focused }) => (
              <TabChartIcon color={color} focused={focused} />
            ),
          }}
        />
        {/* Tab rekapitulasi kehadiran presensi praktikum */}
        <Tabs.Screen
          name="lokasi-lab"
          options={{
            href: null,
            title: 'Lokasi Laboratorium',
          }}
        />
        {/* Rute tersembunyi dari tab bar untuk halaman informasi lokasi laboratorium */}
        <Tabs.Screen
          name="detail-sesi/[id]"
          options={{
            href: null,
            title: 'Detail Sesi',
          }}
        />
        {/* Rute dinamis tersembunyi dari tab bar untuk detail sesi praktikum */}
      </Tabs>
    </View>
  );
}

const styles = StyleSheet.create({
  // Definisi gaya tampilan untuk container loading, layout utama, dan tab bar responsif web/mobile
  loadingContainer: {
    flex: 1,
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  loadingText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#64748B',
  },
  container: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  tabBar: {
    backgroundColor: '#FFFFFF',
    borderTopColor: '#E2E8F0',
    borderTopWidth: 1,
  },
  tabBarWeb: {
    maxWidth: 640,
    width: '100%',
    alignSelf: 'center',
    marginHorizontal: 'auto',
    position: 'absolute',
    bottom: 20,
    borderRadius: 24,
    height: 58,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    shadowColor: '#0F172A',
    shadowOpacity: 0.12,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
    paddingBottom: 6,
    paddingTop: 6,
  },
});
