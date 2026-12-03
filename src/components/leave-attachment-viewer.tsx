import { Image } from 'expo-image';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import {
  formatAttachmentSize,
  getAttachmentTypeLabel,
  getDisplayAttachmentName,
  isImageAttachment,
  openLeaveAttachment,
} from '@/services/attachment-service';

export interface LeaveAttachmentViewerProps {
  url: string;
  fileName?: string;
  mimeType?: string;
  sizeBytes?: number;
  accentColor?: string;
}

/**
 * Menampilkan pratinjau berkas/gambar lampiran izin yang tersimpan dan tombol buka/simpan lintas peran.
 */
export function LeaveAttachmentViewer({
  url,
  fileName,
  mimeType,
  sizeBytes,
  accentColor = '#0D9488',
}: LeaveAttachmentViewerProps) {
  const [opening, setOpening] = useState(false);
  const [imageModalOpen, setImageModalOpen] = useState(false);
  const [imageError, setImageError] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const isImage = isImageAttachment(mimeType, fileName, url) && !imageError;
  const displayName = getDisplayAttachmentName(fileName, url);
  const typeLabel = getAttachmentTypeLabel(mimeType, fileName, url);
  const sizeLabel = formatAttachmentSize(sizeBytes);

  const handleOpen = async () => {
    if (opening) return;
    setOpening(true);
    setActionError(null);
    try {
      await openLeaveAttachment({ url, fileName: displayName, mimeType });
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Gagal membuka berkas lampiran.'
      );
    } finally {
      setOpening(false);
    }
  };

  return (
    <View style={styles.wrapper}>
      <Text style={styles.sectionLabel}>Bukti / Lampiran Pendukung</Text>

      {isImage ? (
        <View style={styles.imageCard}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Perbesar gambar ${displayName}`}
            onPress={() => setImageModalOpen(true)}
            style={({ pressed }) => [styles.thumbWrap, pressed && styles.pressed]}>
            <Image
              source={{ uri: url }}
              style={styles.thumbImage}
              contentFit="cover"
              transition={200}
              onError={() => setImageError(true)}
            />
          </Pressable>

          <View style={styles.metaRow}>
            <View style={styles.metaLeft}>
              <Text style={styles.fileName} numberOfLines={1}>
                {displayName}
              </Text>
              <Text style={styles.fileSub}>
                Ketuk gambar untuk memperbesar{sizeLabel ? ` • ${sizeLabel}` : ''}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              disabled={opening}
              onPress={handleOpen}
              style={({ pressed }) => [
                styles.actionBtn,
                { borderColor: accentColor },
                pressed && styles.pressed,
              ]}>
              {opening ? (
                <ActivityIndicator size="small" color={accentColor} />
              ) : (
                <Text style={[styles.actionBtnText, { color: accentColor }]}>
                  Simpan / Buka
                </Text>
              )}
            </Pressable>
          </View>
        </View>
      ) : (
        <View style={styles.docCard}>
          <View style={[styles.typeBadge, { backgroundColor: `${accentColor}15` }]}>
            <Text style={[styles.typeBadgeText, { color: accentColor }]}>
              {typeLabel}
            </Text>
          </View>
          <View style={styles.metaLeft}>
            <Text style={styles.fileName} numberOfLines={1}>
              {displayName}
            </Text>
            {sizeLabel ? <Text style={styles.fileSub}>{sizeLabel}</Text> : null}
          </View>
          <Pressable
            accessibilityRole="button"
            disabled={opening}
            onPress={handleOpen}
            style={({ pressed }) => [
              styles.openDocBtn,
              { backgroundColor: accentColor },
              pressed && styles.pressed,
            ]}>
            {opening ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Text style={styles.openDocBtnText}>Buka Berkas</Text>
            )}
          </Pressable>
        </View>
      )}

      {actionError ? <Text style={styles.errorText}>{actionError}</Text> : null}

      {isImage ? (
        <Modal
          visible={imageModalOpen}
          transparent
          animationType="fade"
          onRequestClose={() => setImageModalOpen(false)}>
          <View style={styles.modalBackdrop}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle} numberOfLines={1}>
                {displayName}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Tutup pratinjau gambar"
                onPress={() => setImageModalOpen(false)}
                style={styles.modalCloseBtn}>
                <Text style={styles.modalCloseText}>✕</Text>
              </Pressable>
            </View>

            <View style={styles.fullImageWrap}>
              <Image
                source={{ uri: url }}
                style={styles.fullImage}
                contentFit="contain"
              />
            </View>

            <View style={styles.modalFooter}>
              <Pressable
                accessibilityRole="button"
                disabled={opening}
                onPress={handleOpen}
                style={({ pressed }) => [
                  styles.modalActionBtn,
                  { backgroundColor: accentColor },
                  pressed && styles.pressed,
                ]}>
                {opening ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.modalActionBtnText}>Simpan / Bagikan Gambar</Text>
                )}
              </Pressable>
            </View>
          </View>
        </Modal>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    marginTop: 8,
    gap: 6,
  },
  sectionLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#475569',
  },
  imageCard: {
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    overflow: 'hidden',
  },
  thumbWrap: {
    width: '100%',
    height: 170,
    backgroundColor: '#E2E8F0',
  },
  thumbImage: {
    width: '100%',
    height: '100%',
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 10,
    paddingVertical: 9,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
  },
  metaLeft: {
    flex: 1,
    gap: 2,
  },
  fileName: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#0F172A',
  },
  fileSub: {
    fontSize: 11,
    color: '#64748B',
  },
  actionBtn: {
    minHeight: 36,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  docCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
  },
  typeBadge: {
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  typeBadgeText: {
    fontSize: 11,
    fontWeight: '800',
  },
  openDocBtn: {
    minHeight: 36,
    paddingHorizontal: 12,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  openDocBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  errorText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#B91C1C',
  },
  pressed: {
    opacity: 0.82,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.92)',
    paddingTop: 44,
    paddingBottom: 24,
    paddingHorizontal: 16,
    justifyContent: 'space-between',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  modalTitle: {
    flex: 1,
    fontSize: 15,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  modalCloseBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalCloseText: {
    fontSize: 16,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  fullImageWrap: {
    flex: 1,
    marginVertical: 16,
  },
  fullImage: {
    width: '100%',
    height: '100%',
  },
  modalFooter: {
    alignItems: 'center',
  },
  modalActionBtn: {
    minHeight: 44,
    paddingHorizontal: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
    maxWidth: 360,
  },
  modalActionBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
