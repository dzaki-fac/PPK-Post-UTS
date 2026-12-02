import { Redirect, Tabs, type Href } from 'expo-router';
import React from 'react';
import { ActivityIndicator, Platform, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
// Mengimpor navigasi Expo Router, komponen dasar React Native, dan safe area insets

import { RoleHeader } from '@/components/role-header';
import {
  TabCalendarIcon,
  TabBillIcon,
  TabCheckinIcon,
  TabDocumentIcon,
  TabHistoryIcon,
  TabMapIcon,
} from '@/components/tab-icons';
import { useAuth } from '@/context/auth-context';
import { getHomeRouteByRole } from '@/utils/role';
// Mengimpor header peran, ikon tab navigasi, konteks autentikasi, dan utilitas rute beranda

export default function PraktikanLayout() {
  // Komponen tata letak utama dengan navigasi tab bawah khusus peran praktikan
  const { user, userDoc, loading, role } = useAuth();
  // Mengambil data autentikasi, profil pengguna, status loading, dan peran dari konteks
  const insets = useSafeAreaInsets();
  // Mendapatkan ukuran area aman layar perangkat (notch dan bilah navigasi bawah)

  if (loading) {
    // Menampilkan tampilan loading selama verifikasi sesi autentikasi berlangsung
    return (
      <View style={styles.loadingContainer}>
        {/* Wadah indikator pemuatan verifikasi akses praktikan */}
        <ActivityIndicator size="large" color="#EA580C" />
        <Text style={styles.loadingText}>Memverifikasi akses praktikan...</Text>
      </View>
    );
  }

  if (!user || !userDoc) {
    // Mengarahkan pengguna yang belum login ke halaman login
    return <Redirect href={'/login' as Href} />;
  }

  if (role !== 'praktikan') {
    // Mengarahkan pengguna dengan peran selain praktikan ke halaman beranda masing-masing
    return <Redirect href={getHomeRouteByRole(role)} />;
  }

  const bottomPadding = Platform.OS === 'web' ? 8 : Math.max(insets.bottom, 14) + 8;
  // Menentukan jarak bawah tab bar agar responsif pada web maupun perangkat mobile
  const tabHeight = Platform.OS === 'web' ? 58 : 56 + bottomPadding;
  // Menghitung total tinggi tab bar berdasarkan platform dan padding bawah

  return (
    <View style={styles.container}>
      {/* Wadah utama halaman praktikan yang membungkus header dan navigator tab */}
      <RoleHeader />
      {/* Header atas yang menampilkan identitas pengguna dan tombol keluar */}
      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: '#EA580C',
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
        {/* Konfigurasi tab navigasi utama untuk fitur praktikan */}
        <Tabs.Screen
          name="jadwal"
          options={{
            title: 'Jadwal Praktikum',
            tabBarLabel: 'Jadwal',
            tabBarIcon: ({ color, focused }) => (
              <TabCalendarIcon color={color} focused={focused} />
            ),
          }}
        />
        <Tabs.Screen
          name="presensi"
          options={{
            title: 'Presensi Praktikum',
            tabBarLabel: 'Presensi',
            tabBarIcon: ({ color, focused }) => (
              <TabCheckinIcon color={color} focused={focused} />
            ),
          }}
        />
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
        <Tabs.Screen
          name="pengajuan-izin"
          options={{
            title: 'Pengajuan Izin',
            tabBarLabel: 'Izin',
            tabBarIcon: ({ color, focused }) => (
              <TabDocumentIcon color={color} focused={focused} />
            ),
          }}
        />
        <Tabs.Screen
          name="riwayat"
          options={{
            title: 'Riwayat Kehadiran',
            tabBarLabel: 'Riwayat',
            tabBarIcon: ({ color, focused }) => (
              <TabHistoryIcon color={color} focused={focused} />
            ),
          }}
        />
        <Tabs.Screen
          name="tagihan"
          options={{
            title: 'Tagihan Denda',
            tabBarLabel: 'Tagihan',
            tabBarIcon: ({ color, focused }) => (
              <TabBillIcon color={color} focused={focused} />
            ),
          }}
        />
        {/* Daftar rute detail yang disembunyikan dari bilah tab bawah (href: null) */}
        <Tabs.Screen
          name="detail-sesi/[id]"
          options={{
            href: null,
            title: 'Detail Sesi',
          }}
        />
        <Tabs.Screen
          name="tagihan/[id]"
          options={{
            href: null,
            title: 'Detail Tagihan',
          }}
        />
        <Tabs.Screen
          name="pembayaran-hasil"
          options={{
            href: null,
            title: 'Status Pembayaran',
          }}
        />
        <Tabs.Screen
          name="riwayat-pembayaran"
          options={{
            href: null,
            title: 'Riwayat Pembayaran',
          }}
        />
      </Tabs>
    </View>
  );
}

const styles = StyleSheet.create({
  // Kumpulan gaya tata letak untuk layar loading, wadah utama, dan bilah tab navigasi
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
