import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Colors } from '@/constants/theme';
import { DashboardPeriodType } from '@/utils/wib';

interface PeriodFilterBarProps {
  period: DashboardPeriodType;
  periodLabel: string;
  onSelectPeriod: (period: DashboardPeriodType) => void;
  onShiftPeriod: (delta: -1 | 1) => void;
  onResetToday: () => void;
}

const PERIOD_OPTIONS: { key: DashboardPeriodType; label: string }[] = [
  { key: 'hari', label: 'Hari' },
  { key: 'minggu', label: 'Minggu' },
  { key: 'bulan', label: 'Bulan' },
];

export function PeriodFilterBar({
  period,
  periodLabel,
  onSelectPeriod,
  onShiftPeriod,
  onResetToday,
}: PeriodFilterBarProps) {
  return (
    <View style={styles.container}>
      <View style={styles.topRow}>
        <Text style={styles.title}>Periode</Text>
        <View style={styles.chipRow}>
          {PERIOD_OPTIONS.map((opt) => {
            const active = period === opt.key;
            return (
              <Pressable
                key={opt.key}
                accessibilityRole="button"
                accessibilityLabel={`Filter periode ${opt.label}`}
                onPress={() => onSelectPeriod(opt.key)}
                style={({ pressed }) => [
                  styles.chip,
                  active ? styles.chipActive : styles.chipInactive,
                  pressed && styles.pressed,
                ]}>
                <Text
                  style={[
                    styles.chipText,
                    active ? styles.chipTextActive : styles.chipTextInactive,
                  ]}>
                  {opt.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={styles.navRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Periode sebelumnya"
          onPress={() => onShiftPeriod(-1)}
          style={({ pressed }) => [styles.arrowBtn, pressed && styles.pressed]}>
          <Text style={styles.arrowText}>‹</Text>
        </Pressable>

        <View style={styles.labelWrap}>
          <Text
            style={styles.periodLabel}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.82}>
            {periodLabel}
          </Text>
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Periode berikutnya"
          onPress={() => onShiftPeriod(1)}
          style={({ pressed }) => [styles.arrowBtn, pressed && styles.pressed]}>
          <Text style={styles.arrowText}>›</Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Kembali ke hari ini"
          onPress={onResetToday}
          style={({ pressed }) => [styles.todayBtn, pressed && styles.pressed]}>
          <Text style={styles.todayText}>Hari Ini</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 12,
    gap: 10,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
  },
  title: {
    fontSize: 13,
    fontWeight: '700',
    color: '#334155',
  },
  chipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  chip: {
    minHeight: 32,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipInactive: {
    backgroundColor: '#FFFFFF',
    borderColor: '#CBD5E1',
  },
  chipActive: {
    backgroundColor: Colors.aslabPrimary,
    borderColor: Colors.aslabPrimary,
  },
  chipText: {
    fontSize: 12,
    fontWeight: '700',
  },
  chipTextInactive: {
    color: '#475569',
  },
  chipTextActive: {
    color: '#FFFFFF',
  },
  navRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  arrowBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  arrowText: {
    fontSize: 16,
    fontWeight: '700',
    color: '#334155',
  },
  labelWrap: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  periodLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0F172A',
    textAlign: 'center',
  },
  todayBtn: {
    height: 36,
    paddingHorizontal: 10,
    borderRadius: 10,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  todayText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
  },
  pressed: {
    opacity: 0.85,
  },
});
