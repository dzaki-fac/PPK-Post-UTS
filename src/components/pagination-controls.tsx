import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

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
 * Komponen pemisah item FlatList yang stabil agar tidak unmount/remount saat pindah halaman.
 */
export function ListItemSeparator10() {
  return <View style={styles.separator10} />;
}

export function ListItemSeparator12() {
  return <View style={styles.separator12} />;
}

/**
 * Kontrol navigasi halaman (maks. 10 item per halaman) dengan tombol Sebelumnya tetap di kiri dan Berikutnya di kanan.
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
          hitSlop={4}
          disabled={page <= 1}
          onPress={() => onPageChange(page - 1)}
          style={({ pressed }) => [
            styles.navBtn,
            page <= 1 && styles.navBtnDisabled,
            pressed && page > 1 && styles.pressed,
          ]}>
          <Text numberOfLines={1} style={[styles.navBtnText, page <= 1 && styles.navBtnTextDisabled]}>
            ‹ Sebelumnya
          </Text>
        </Pressable>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.pagesScroll}
          contentContainerStyle={styles.pagesWrap}>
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
                hitSlop={4}
                onPress={() => {
                  if (token !== page) {
                    onPageChange(token);
                  }
                }}
                style={({ pressed }) => [
                  styles.pageBtn,
                  token === page && {
                    backgroundColor: accentColor,
                    borderColor: accentColor,
                  },
                  pressed && token !== page && styles.pressed,
                ]}>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.pageBtnText,
                    token === page && styles.pageBtnTextActive,
                  ]}>
                  {token}
                </Text>
              </Pressable>
            )
          )}
        </ScrollView>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Halaman berikutnya"
          hitSlop={4}
          disabled={page >= totalPages}
          onPress={() => onPageChange(page + 1)}
          style={({ pressed }) => [
            styles.navBtn,
            page >= totalPages && styles.navBtnDisabled,
            pressed && page < totalPages && styles.pressed,
          ]}>
          <Text
            numberOfLines={1}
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
  separator10: {
    height: 10,
  },
  separator12: {
    height: 12,
  },
  container: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingVertical: 10,
    paddingHorizontal: 10,
    marginTop: 12,
    gap: 10,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  infoText: {
    flexShrink: 1,
    fontSize: 12,
    color: '#64748B',
  },
  infoBold: {
    fontWeight: '700',
    color: '#0F172A',
  },
  pageIndicator: {
    flexShrink: 0,
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
  },
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  navBtn: {
    flexShrink: 0,
    minHeight: 34,
    paddingHorizontal: 9,
    borderRadius: 8,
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
    fontSize: 11.5,
    fontWeight: '700',
    color: '#0F172A',
  },
  navBtnTextDisabled: {
    color: '#94A3B8',
  },
  pagesScroll: {
    flex: 1,
    minWidth: 0,
  },
  pagesWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexGrow: 1,
    gap: 4,
  },
  pageBtn: {
    minWidth: 28,
    minHeight: 34,
    paddingHorizontal: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pageBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
  },
  pageBtnTextActive: {
    color: '#FFFFFF',
  },
  ellipsisText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#94A3B8',
    paddingHorizontal: 2,
  },
  pressed: {
    opacity: 0.8,
  },
});
