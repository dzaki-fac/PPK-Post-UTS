import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Colors } from '@/constants/theme';

export interface MetricGridItem {
  key: string;
  label: string;
  value: string | number;
  tone?: 'default' | 'primary' | 'success' | 'warning' | 'danger' | 'info';
  hint?: string;
}

interface MetricsGridProps {
  items: MetricGridItem[];
  accentColor?: string;
}

const TONE_COLOR: Record<NonNullable<MetricGridItem['tone']>, string> = {
  default: '#0F172A',
  primary: Colors.aslabAccent,
  success: '#16A34A',
  warning: '#B45309',
  danger: '#DC2626',
  info: '#0D9488',
};

/**
 * Strip metrik 4-kolom responsif (1 baris pada layar lebar, 2x2 pada layar sempit) sesuai DESIGN.md.
 */
export function MetricsGrid({ items, accentColor = Colors.aslabAccent }: MetricsGridProps) {
  return (
    <View style={styles.container}>
      {items.map((item) => {
        const valueColor =
          item.tone === 'primary'
            ? accentColor
            : TONE_COLOR[item.tone ?? 'default'];

        const surfaceStyle =
          item.tone === 'success'
            ? styles.cardSuccess
            : item.tone === 'warning'
            ? styles.cardWarning
            : item.tone === 'danger'
            ? styles.cardDanger
            : item.tone === 'info'
            ? styles.cardInfo
            : undefined;

        return (
          <View key={item.key} style={[styles.card, surfaceStyle]}>
            <Text style={[styles.value, { color: valueColor }]} numberOfLines={1}>
              {item.value}
            </Text>
            <Text style={styles.label} numberOfLines={1}>
              {item.label}
            </Text>
            {item.hint ? (
              <Text style={styles.hint} numberOfLines={1}>
                {item.hint}
              </Text>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 14,
  },
  card: {
    flex: 1,
    minWidth: 135,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
    gap: 2,
    alignItems: 'flex-start',
    justifyContent: 'center',
  },
  cardSuccess: {
    backgroundColor: '#F0FDF4',
    borderColor: '#BBF7D0',
  },
  cardWarning: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
  },
  cardDanger: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
  },
  cardInfo: {
    backgroundColor: '#F0FDFA',
    borderColor: '#CCFBF1',
  },
  value: {
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  label: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
  },
  hint: {
    fontSize: 11,
    color: '#64748B',
  },
});
