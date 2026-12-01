import { router, usePathname, type Href } from 'expo-router';
import React, { useEffect, useState } from 'react';
import {
  Animated,
  Easing,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ConfirmationModal } from '@/components/confirmation-modal';
import { Colors } from '@/constants/theme';
import { useAuth } from '@/context/auth-context';
import { resetHeaderScroll, subscribeHeaderScroll } from '@/utils/header-scroll';
import { getRoleDisplayLabel } from '@/utils/role';

export function RoleHeader() {
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const { width } = useWindowDimensions();
  const isCompact = width < 680;
  const { userDoc, role, logout } = useAuth();
  const [menuVisible, setMenuVisible] = useState(false);
  const [logoutModalVisible, setLogoutModalVisible] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [headerHeight, setHeaderHeight] = useState(56);
  const [visibilityAnim] = useState(() => new Animated.Value(1));

  useEffect(() => {
    resetHeaderScroll();
    Animated.timing(visibilityAnim, {
      toValue: 1,
      duration: 180,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [pathname, visibilityAnim]);

  useEffect(() => {
    return subscribeHeaderScroll((visible) => {
      Animated.timing(visibilityAnim, {
        toValue: visible ? 1 : 0,
        duration: 200,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: false,
      }).start();
    });
  }, [visibilityAnim]);

  const isPraktikan = role === 'praktikan';
  const isAslab = role === 'aslab';
  const roleLabel = getRoleDisplayLabel(role);
  const name =
    userDoc?.nama ?? (isPraktikan ? 'Praktikan' : isAslab ? 'Aslab' : 'Asprak');
  const fullSubInfo = isPraktikan
    ? `Kelas ${userDoc?.kelas ?? '-'}`
    : isAslab
    ? userDoc?.peranLab ?? 'Asisten Laboratorium (Aslab)'
    : userDoc?.peranLab ?? 'Asisten Praktikum (Asprak)';

  const accentColor = isPraktikan
    ? '#EA580C'
    : isAslab
    ? Colors.aslabPrimary
    : '#0D9488';

  const topBarPaddingTop = Platform.OS === 'web' ? 10 : Math.max(insets.top - 2, 10);

  const handleConfirmLogout = async () => {
    setLoggingOut(true);
    try {
      await logout();
      setLogoutModalVisible(false);
      router.replace('/login' as Href);
    } finally {
      setLoggingOut(false);
    }
  };

  const animatedMarginTop = visibilityAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [-headerHeight, 0],
  });

  return (
    <Animated.View
      style={[
        styles.topNavbar,
        {
          marginTop: animatedMarginTop,
          opacity: visibilityAnim,
        },
      ]}
      onLayout={(e) => {
        const h = Math.round(e.nativeEvent.layout.height);
        if (h > 0 && h !== headerHeight) {
          setHeaderHeight(h);
        }
      }}>
      <View
        style={[
          styles.navInner,
          isCompact && styles.navInnerCompact,
          {
            paddingTop: topBarPaddingTop,
            paddingBottom: 10,
          },
        ]}>
        <View style={styles.topRow}>
          <View style={styles.sideSpacer} />

          <View style={styles.centerTitleWrap} pointerEvents="none">
            <Text style={styles.brandTitle} numberOfLines={1}>
              LabPortal
            </Text>
          </View>

          <Pressable
            style={({ pressed }) => [
              styles.profileCircle,
              { borderColor: accentColor },
              pressed && styles.btnPressed,
            ]}
            onPress={() => setMenuVisible(true)}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={`Menu profil (${roleLabel})`}>
            <View style={[styles.avatarHead, { backgroundColor: accentColor }]} />
            <View style={[styles.avatarBody, { backgroundColor: accentColor }]} />
          </Pressable>
        </View>
      </View>

      {/* Dropdown Menu when Profile Circle is clicked */}
      <Modal
        transparent
        visible={menuVisible}
        animationType="fade"
        onRequestClose={() => setMenuVisible(false)}>
        <Pressable style={styles.menuBackdrop} onPress={() => setMenuVisible(false)}>
          <View
            style={[
              styles.menuAnchorWrap,
              isCompact && styles.menuAnchorWrapCompact,
              { paddingTop: topBarPaddingTop + 44 },
            ]}>
            <View style={styles.menuCard}>
              <View style={styles.menuProfileHeader}>
                <Text style={styles.menuProfileName} numberOfLines={1}>
                  {name}
                </Text>
                <View style={styles.menuProfileMetaRow}>
                  <View
                    style={[
                      styles.menuRoleBadge,
                      {
                        backgroundColor: isPraktikan
                          ? '#FFF7ED'
                          : isAslab
                          ? Colors.aslabTint
                          : '#F0FDFA',
                      },
                    ]}>
                    <Text style={[styles.menuRoleText, { color: accentColor }]}>
                      {roleLabel}
                    </Text>
                  </View>
                  <Text style={styles.menuProfileSub} numberOfLines={1}>
                    {fullSubInfo}
                  </Text>
                </View>
              </View>

              <View style={styles.menuDivider} />

              <Pressable
                style={({ pressed }) => [styles.menuItem, pressed && styles.menuItemPressed]}
                onPress={() => {
                  setMenuVisible(false);
                  router.push('/notifikasi' as Href);
                }}
                accessibilityRole="button"
                accessibilityLabel="Buka pusat notifikasi">
                <Text style={styles.menuItemText}>Notifikasi</Text>
              </Pressable>

              <View style={styles.menuDivider} />

              <Pressable
                style={({ pressed }) => [styles.menuItem, pressed && styles.menuItemPressed]}
                onPress={() => {
                  setMenuVisible(false);
                  setLogoutModalVisible(true);
                }}
                accessibilityRole="button"
                accessibilityLabel="Keluar dari akun">
                <Text style={styles.menuItemDangerText}>Keluar</Text>
              </Pressable>
            </View>
          </View>
        </Pressable>
      </Modal>

      <ConfirmationModal
        visible={logoutModalVisible}
        title="Keluar dari Akun?"
        description="Sesi akun Anda saat ini akan diakhiri dan Anda akan diarahkan kembali ke halaman masuk."
        confirmText="Ya, Keluar"
        cancelText="Batal"
        confirmVariant="danger"
        isLoading={loggingOut}
        onConfirm={handleConfirmLogout}
        onCancel={() => {
          if (!loggingOut) setLogoutModalVisible(false);
        }}>
        <View style={styles.accountSummary}>
          <Text style={styles.summaryName}>{name}</Text>
          <Text style={styles.summaryMeta}>{userDoc?.email ?? '-'}</Text>
          {isPraktikan ? (
            <Text style={styles.summaryMeta}>
              NIM: {userDoc?.nim ?? '-'} • Kelas {userDoc?.kelas ?? '-'}
            </Text>
          ) : (
            <Text style={styles.summaryMeta}>{fullSubInfo}</Text>
          )}
        </View>
      </ConfirmationModal>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  topNavbar: {
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    overflow: 'hidden',
    zIndex: 10,
  },
  navInner: {
    maxWidth: 960,
    width: '100%',
    alignSelf: 'center',
    paddingHorizontal: 20,
  },
  navInnerCompact: {
    paddingHorizontal: 14,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    position: 'relative',
    minHeight: 36,
  },
  sideSpacer: {
    width: 36,
    height: 36,
  },
  centerTitleWrap: {
    position: 'absolute',
    left: 44,
    right: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0F172A',
    letterSpacing: -0.2,
  },
  profileCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#F8FAFC',
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    gap: 2,
    paddingTop: 4,
  },
  avatarHead: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  avatarBody: {
    width: 18,
    height: 10,
    borderTopLeftRadius: 9,
    borderTopRightRadius: 9,
  },
  btnPressed: {
    opacity: 0.82,
    transform: [{ scale: 0.96 }],
  },
  menuBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.12)',
  },
  menuAnchorWrap: {
    maxWidth: 960,
    width: '100%',
    alignSelf: 'center',
    paddingHorizontal: 20,
    alignItems: 'flex-end',
  },
  menuAnchorWrapCompact: {
    paddingHorizontal: 14,
  },
  menuCard: {
    width: 224,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    overflow: 'hidden',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.08,
    shadowRadius: 16,
    elevation: 4,
  },
  menuProfileHeader: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 5,
    backgroundColor: '#F8FAFC',
  },
  menuProfileName: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#0F172A',
  },
  menuProfileMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  menuRoleBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
  },
  menuRoleText: {
    fontSize: 9.5,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  menuProfileSub: {
    flex: 1,
    fontSize: 11.5,
    fontWeight: '500',
    color: '#64748B',
  },
  menuItem: {
    minHeight: 44,
    paddingHorizontal: 14,
    justifyContent: 'center',
  },
  menuItemPressed: {
    backgroundColor: '#F8FAFC',
  },
  menuItemText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: '#0F172A',
  },
  menuItemDangerText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: '#DC2626',
  },
  menuDivider: {
    height: 1,
    backgroundColor: '#F1F5F9',
  },
  accountSummary: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    padding: 12,
    gap: 3,
  },
  summaryName: {
    fontSize: 14,
    fontWeight: '800',
    color: '#0F172A',
  },
  summaryMeta: {
    fontSize: 12,
    color: '#475569',
  },
});
