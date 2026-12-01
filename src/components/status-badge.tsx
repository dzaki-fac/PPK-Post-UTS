import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import {
  AttendanceStatus,
  FineStatus,
  PaymentStatus,
  SesiStatus,
} from '@/types/praktikum';

export type BadgeStatusType =
  | SesiStatus
  | AttendanceStatus
  | FineStatus
  | PaymentStatus
  | 'belum-hadir';

export type BadgeStatus = BadgeStatusType;

interface StatusBadgeProps {
  status: BadgeStatusType;
  size?: 'small' | 'medium';
}

interface StatusStyleConfig {
  label: string;
  bg: string;
  text: string;
}

function getStatusConfig(status: BadgeStatusType): StatusStyleConfig {
  switch (status) {
    case 'dibuka':
      return { label: 'Dibuka', bg: '#DCFCE7', text: '#15803D' };
    case 'belum-dibuka':
      return { label: 'Belum Dibuka', bg: '#FEF3C7', text: '#B45309' };
    case 'ditutup':
      return { label: 'Ditutup', bg: '#F1F5F9', text: '#475569' };
    case 'hadir':
      return { label: 'Hadir', bg: '#DCFCE7', text: '#15803D' };
    case 'belum-hadir':
      return { label: 'Belum Hadir', bg: '#FEE2E2', text: '#B91C1C' };
    case 'terlambat':
      return { label: 'Terlambat', bg: '#FEF3C7', text: '#B45309' };
    case 'izin':
      return { label: 'Izin', bg: '#DBEAFE', text: '#1D4ED8' };
    case 'unpaid':
      return { label: 'Belum Dibayar', bg: '#FEE2E2', text: '#B91C1C' };
    case 'pending':
      return { label: 'Menunggu Pembayaran', bg: '#FEF3C7', text: '#B45309' };
    case 'paid':
      return { label: 'Lunas', bg: '#DCFCE7', text: '#15803D' };
    case 'success':
      return { label: 'Berhasil', bg: '#DCFCE7', text: '#15803D' };
    case 'failed':
      return { label: 'Gagal', bg: '#FEE2E2', text: '#B91C1C' };
  }
}

export function StatusBadge({ status, size = 'medium' }: StatusBadgeProps) {
  const cfg = getStatusConfig(status);
  const small = size === 'small';

  return (
    <View
      style={[
        styles.badge,
        small ? styles.badgeSmall : styles.badgeMedium,
        { backgroundColor: cfg.bg },
      ]}>
      <Text
        style={[
          styles.label,
          small ? styles.labelSmall : styles.labelMedium,
          { color: cfg.text },
        ]}>
        {cfg.label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    borderRadius: 999,
  },
  badgeSmall: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    gap: 5,
  },
  badgeMedium: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    gap: 6,
  },
  label: {
    fontWeight: '700',
  },
  labelSmall: {
    fontSize: 11,
  },
  labelMedium: {
    fontSize: 12,
  },
});
