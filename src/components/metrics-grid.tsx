import React from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';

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
 * Grid metrik responsif dengan baris eksplisit (4 kolom di layar lebar, 2 kolom per baris di mobile).
 * Menghindari kombinasi flex: 1 + flexWrap: 'wrap' yang dapat menyebabkan overlap tinggi di Yoga Android.
 */
export function MetricsGrid({ items, accentColor = Colors.aslabAccent }: MetricsGridProps) {
  const { width } = useWindowDimensions();
  const isWide = width >= 680;

  const rows: MetricGridItem[][] = [];
  if (isWide) {
    rows.push(items);
  } else {
    for (let i = 0; i < items.length; i += 2) {
      rows.push(items.slice(i, i + 2));
    }
  }

  return (
    <View style={styles.container}>
      {rows.map((row, rowIndex) => (
        <View key={`row-${rowIndex}`} style={styles.row}>
          {row.map((item) => {
            const valueColor =
              item.tone === 'primary'
                ? accentColor
                : TONE_COLOR[item.tone ?? 'default'];

            return (
              <View key={item.key} style={styles.card}>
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
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 12,
    marginTop: 4,
    marginBottom: 14,
  },
  row: {
    flexDirection: 'row',
    gap: 12,
  },
  card: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
    gap: 3,
    alignItems: 'flex-start',
    justifyContent: 'center',
  },
  value: {
    fontSize: 24,
    fontWeight: '900',
    letterSpacing: -0.5,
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
