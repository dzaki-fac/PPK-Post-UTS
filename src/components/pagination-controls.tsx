import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { getPaginationPageNumbers } from '@/utils/pagination';

export interface PaginationControlsProps {
  page: number;
  totalPages: number;
  totalItems: number;
  startIndex: number;
  endIndex: number;
  onPageChange: (nextPage: number) => void;
  accentColor?: string;
  itemLabel?: string;
}

/**
 * Kontrol navigasi halaman (maks. 10 item per halaman) agar daftar panjang tetap ringkas dan nyaman digulir.
 */
export function PaginationControls({
  page,
  totalPages,
  totalItems,
  startIndex,
  endIndex,
  onPageChange,
  accentColor = '#0F172A',
  itemLabel = 'data',
}: PaginationControlsProps) {
  if (totalPages <= 1) return null;

  const pageTokens = getPaginationPageNumbers(page, totalPages);

  return (
    <View style={styles.container}>
      <View style={styles.infoRow}>
        <Text style={styles.infoText}>
          Menampilkan <Text style={styles.infoBold}>{startIndex}-{endIndex}</Text> dari{' '}
          <Text style={styles.infoBold}>{totalItems}</Text> {itemLabel}
        </Text>
        <Text style={styles.pageIndicator}>
          Hal. {page} / {totalPages}
        </Text>
      </View>

      <View style={styles.controlsRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Halaman sebelumnya"
          disabled={page <= 1}
          onPress={() => onPageChange(page - 1)}
          style={({ pressed }) => [
            styles.navBtn,
            page <= 1 && styles.navBtnDisabled,
            pressed && page > 1 && styles.pressed,
          ]}>
          <Text style={[styles.navBtnText, page <= 1 && styles.navBtnTextDisabled]}>
            ‹ Sebelumnya
          </Text>
        </Pressable>

        <View style={styles.pagesWrap}>
          {pageTokens.map((token, idx) =>
            token === 'ellipsis' ? (
              <Text key={`ellipsis-${idx}`} style={styles.ellipsisText}>
                ...
              </Text>
            ) : (
              <Pressable
                key={`page-${token}`}
                accessibilityRole="button"
                accessibilityLabel={`Halaman ${token}`}
                onPress={() => onPageChange(token)}
                style={({ pressed }) => [
                  styles.pageBtn,
                  token === page && {
                    backgroundColor: accentColor,
                    borderColor: accentColor,
                  },
                  pressed && token !== page && styles.pressed,
                ]}>
                <Text
                  style={[
                    styles.pageBtnText,
                    token === page && styles.pageBtnTextActive,
                  ]}>
                  {token}
                </Text>
              </Pressable>
            )
          )}
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Halaman berikutnya"
          disabled={page >= totalPages}
          onPress={() => onPageChange(page + 1)}
          style={({ pressed }) => [
            styles.navBtn,
            page >= totalPages && styles.navBtnDisabled,
            pressed && page < totalPages && styles.pressed,
          ]}>
          <Text
            style={[
              styles.navBtnText,
              page >= totalPages && styles.navBtnTextDisabled,
            ]}>
            Berikutnya ›
          </Text>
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
    marginTop: 12,
    gap: 10,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  infoText: {
    fontSize: 12,
    color: '#64748B',
  },
  infoBold: {
    fontWeight: '700',
    color: '#0F172A',
  },
  pageIndicator: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
  },
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  navBtn: {
    minHeight: 38,
    paddingHorizontal: 12,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  navBtnDisabled: {
    opacity: 0.45,
  },
  navBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#0F172A',
  },
  navBtnTextDisabled: {
    color: '#94A3B8',
  },
  pagesWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
    justifyContent: 'center',
  },
  pageBtn: {
    minWidth: 36,
    minHeight: 36,
    paddingHorizontal: 8,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pageBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#334155',
  },
  pageBtnTextActive: {
    color: '#FFFFFF',
  },
  ellipsisText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#94A3B8',
    paddingHorizontal: 2,
  },
  pressed: {
    opacity: 0.8,
  },
});
