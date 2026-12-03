import React, { useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { DEFAULT_COURSE_SEMESTER } from '@/constants/praktikum-config';
import { Colors } from '@/constants/theme';
import { createCourse } from '@/services/course-service';
import type { CourseDocument } from '@/types/praktikum';

interface CreateCourseModalProps {
  visible: boolean;
  aslabUid: string;
  onClose: () => void;
  onCreated: (course: CourseDocument) => void;
}

export function CreateCourseModal({
  visible,
  aslabUid,
  onClose,
  onCreated,
}: CreateCourseModalProps) {
  const [kode, setKode] = useState('');
  const [nama, setNama] = useState('');
  const [semester, setSemester] = useState(DEFAULT_COURSE_SEMESTER);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const resetForm = () => {
    setKode('');
    setNama('');
    setSemester(DEFAULT_COURSE_SEMESTER);
    setError(null);
  };

  const handleClose = () => {
    resetForm();
    onClose();
  };

  const handleSave = async () => {
    if (!aslabUid) return;
    setError(null);
    setSaving(true);
    try {
      const created = await createCourse({
        kode,
        nama,
        semester,
        aslabUid,
      });
      resetForm();
      onCreated(created);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menambahkan mata kuliah.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={handleClose}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <View style={styles.header}>
            <Text style={styles.title}>Tambah Mata Kuliah Baru</Text>
            <Pressable onPress={handleClose} style={styles.closeBtn} disabled={saving}>
              <Text style={styles.closeBtnText}>Tutup</Text>
            </Pressable>
          </View>

          <ScrollView style={styles.scroll} contentContainerStyle={styles.body}>
            {error ? (
              <View style={styles.errorBox}>
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}

            <View style={styles.fieldGroup}>
              <Text style={styles.label}>Kode Mata Kuliah *</Text>
              <TextInput
                style={styles.input}
                value={kode}
                onChangeText={(val) => setKode(val.toUpperCase())}
                autoCapitalize="characters"
                placeholder="Contoh: PAIK6020 atau JARKOM"
                placeholderTextColor="#94A3B8"
              />
            </View>

            <View style={styles.fieldGroup}>
              <Text style={styles.label}>Nama Mata Kuliah *</Text>
              <TextInput
                style={styles.input}
                value={nama}
                onChangeText={setNama}
                placeholder="Contoh: Praktikum Jaringan Komputer"
                placeholderTextColor="#94A3B8"
              />
            </View>

            <View style={styles.fieldGroup}>
              <Text style={styles.label}>Semester</Text>
              <TextInput
                style={styles.input}
                value={semester}
                onChangeText={setSemester}
                placeholder={DEFAULT_COURSE_SEMESTER}
                placeholderTextColor="#94A3B8"
              />
            </View>
          </ScrollView>

          <View style={styles.footer}>
            <Pressable
              style={({ pressed }) => [styles.btnSecondary, pressed && styles.pressed]}
              onPress={handleClose}
              disabled={saving}>
              <Text style={styles.btnSecondaryText}>Batal</Text>
            </Pressable>
            <Pressable
              style={({ pressed }) => [styles.btnPrimary, pressed && styles.pressed]}
              onPress={() => void handleSave()}
              disabled={saving}>
              {saving ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.btnPrimaryText}>Simpan Mata Kuliah</Text>
              )}
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    width: '100%',
    maxWidth: 480,
    maxHeight: '85%',
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  title: { fontSize: 17, fontWeight: '800', color: '#0F172A' },
  closeBtn: { paddingHorizontal: 10, paddingVertical: 6, minHeight: 40, justifyContent: 'center' },
  closeBtnText: { fontSize: 13, fontWeight: '700', color: '#64748B' },
  scroll: { flexShrink: 1 },
  body: { padding: 18, gap: 12 },
  errorBox: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  errorText: { fontSize: 13, fontWeight: '600', color: '#B91C1C' },
  fieldGroup: { gap: 6 },
  label: { fontSize: 12.5, fontWeight: '700', color: '#334155' },
  input: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: '#0F172A',
    minHeight: 44,
  },
  footer: {
    flexDirection: 'row',
    gap: 10,
    padding: 16,
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
  },
  btnSecondary: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingVertical: 11,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnSecondaryText: { fontSize: 13, fontWeight: '700', color: '#334155' },
  btnPrimary: {
    flex: 1,
    backgroundColor: Colors.aslabAccent,
    borderRadius: 10,
    paddingVertical: 11,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnPrimaryText: { fontSize: 13.5, fontWeight: '700', color: '#FFFFFF' },
  pressed: { opacity: 0.85 },
});
