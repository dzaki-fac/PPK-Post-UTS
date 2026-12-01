import React, { useEffect, useState } from 'react';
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

import { UserDocument, UserRole, useAuth } from '@/context/auth-context';
import { buildFallbackDefaultLabs, subscribeLabs } from '@/services/lab-service';
import type { LabLocationDocument } from '@/types/praktikum';
import { normalizeRole } from '@/utils/role';

interface GoogleProfileModalProps {
  visible: boolean;
  onSuccess: (profile: UserDocument) => void;
  onCancel: () => void;
}

export function GoogleProfileModal({
  visible,
  onSuccess,
  onCancel,
}: GoogleProfileModalProps) {
  if (!visible) {
    return null;
  }

  return <GoogleProfileModalContent onSuccess={onSuccess} onCancel={onCancel} />;
}

function GoogleProfileModalContent({
  onSuccess,
  onCancel,
}: Omit<GoogleProfileModalProps, 'visible'>) {
  const { user, userDoc, completeGoogleProfile } = useAuth();

  const fallbackLabs: LabLocationDocument[] = buildFallbackDefaultLabs().map((item) => ({
    ...item,
    updatedBy: 'system',
    createdAt: '',
    updatedAt: '',
  }));

  const [labs, setLabs] = useState<LabLocationDocument[]>(fallbackLabs);
  const [nama, setNama] = useState(userDoc?.nama || user?.displayName || '');
  const [peran, setPeran] = useState<UserRole>(
    userDoc?.peran ? normalizeRole(userDoc.peran) : 'praktikan'
  );
  const [nim, setNim] = useState(userDoc?.nim || '');
  const [kelas, setKelas] = useState<'A' | 'B'>((userDoc?.kelas as 'A' | 'B') || 'A');
  const [kelasAsprak, setKelasAsprak] = useState<'all' | 'A' | 'B'>(
    userDoc?.kelas === 'A' || userDoc?.kelas === 'B' ? userDoc.kelas : 'all'
  );
  const [selectedLabId, setSelectedLabId] = useState(
    userDoc?.labId || fallbackLabs[0]?.id || 'lab-komputasi-1'
  );
  const [selectedLabIds, setSelectedLabIds] = useState<string[]>(
    userDoc?.labIds && userDoc.labIds.length > 0
      ? userDoc.labIds
      : fallbackLabs[0]?.id
      ? [fallbackLabs[0].id]
      : ['lab-komputasi-1']
  );
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const unsub = subscribeLabs(
      (list) => {
        if (list.length > 0) {
          setLabs(list);
          setSelectedLabId((prev) =>
            list.some((l) => l.id === prev) ? prev : list[0].id
          );
          setSelectedLabIds((prev) => {
            const valid = prev.filter((id) => list.some((l) => l.id === id));
            return valid.length > 0 ? valid : [list[0].id];
          });
        }
      },
      () => {}
    );
    return () => unsub();
  }, []);

  const isPraktikan = peran === 'praktikan';

  const toggleAsprakLab = (labId: string) => {
    setSelectedLabIds((prev) =>
      prev.includes(labId) ? prev.filter((id) => id !== labId) : [...prev, labId]
    );
  };

  const handleSkipOrCancel = () => {
    if (userDoc) {
      onSuccess(userDoc);
    } else {
      onCancel();
    }
  };

  const handleSubmit = async () => {
    setErrorMsg(null);
    if (isPraktikan && !selectedLabId) {
      setErrorMsg('Pilih laboratorium praktikum terlebih dahulu.');
      return;
    }
    if (!isPraktikan && selectedLabIds.length === 0) {
      setErrorMsg('Pilih minimal satu laboratorium yang diampu.');
      return;
    }

    setSubmitting(true);
    try {
      const profile = await completeGoogleProfile(
        nama,
        peran,
        nim,
        isPraktikan ? kelas : kelasAsprak === 'all' ? undefined : kelasAsprak,
        undefined,
        isPraktikan ? selectedLabId : undefined,
        !isPraktikan ? selectedLabIds : undefined
      );
      onSuccess(profile);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan profil pengguna.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={handleSkipOrCancel}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <View style={styles.header}>
            <View style={styles.badge}>
              <Text style={styles.badgeText}>LENGKAPI PROFIL</Text>
            </View>
            <Text style={styles.title}>Konfirmasi Identitas Portal</Text>
            <Text style={styles.subtitle}>
              Akun Google ({user?.email ?? '-'}) terhubung. Silakan sesuaikan peran dan informasi akademik Anda.
            </Text>
          </View>

          <ScrollView style={styles.body} showsVerticalScrollIndicator={false}>
            {errorMsg ? (
              <View style={styles.errorBox}>
                <Text style={styles.errorText}>{errorMsg}</Text>
              </View>
            ) : null}

            <View style={styles.fieldGroup}>
              <Text style={styles.label}>Peran Pengguna</Text>
              <View style={styles.roleRow}>
                <Pressable
                  style={({ pressed }) => [
                    styles.roleBtn,
                    isPraktikan && styles.roleBtnPraktikan,
                    pressed && styles.pressed,
                  ]}
                  onPress={() => setPeran('praktikan')}>
                  <Text
                    style={[
                      styles.roleBtnText,
                      isPraktikan && styles.roleBtnTextPraktikan,
                    ]}>
                    Praktikan
                  </Text>
                </Pressable>
                <Pressable
                  style={({ pressed }) => [
                    styles.roleBtn,
                    !isPraktikan && styles.roleBtnAsisten,
                    pressed && styles.pressed,
                  ]}
                  onPress={() => setPeran('asprak')}>
                  <Text
                    style={[
                      styles.roleBtnText,
                      !isPraktikan && styles.roleBtnTextAsisten,
                    ]}>
                    Asprak Lab
                  </Text>
                </Pressable>
              </View>
            </View>

            <View style={styles.fieldGroup}>
              <Text style={styles.label}>Nama Lengkap</Text>
              <TextInput
                style={styles.input}
                value={nama}
                onChangeText={setNama}
                placeholder="Nama lengkap sesuai KTM/identitas"
                placeholderTextColor="#94A3B8"
              />
            </View>

            {/* Field NIM: Berlaku untuk Praktikan maupun Asisten Lab */}
            <View style={styles.fieldGroup}>
              <View style={styles.labelRow}>
                <Text style={styles.label}>NIM (14 Digit UNDIP)</Text>
                <Text style={styles.counterText}>{nim.length}/14 digit</Text>
              </View>
              <TextInput
                style={styles.input}
                value={nim}
                onChangeText={(t) => setNim(t.replace(/[^0-9]/g, '').slice(0, 14))}
                placeholder={isPraktikan ? '24060124120026' : '24060121120001'}
                placeholderTextColor="#94A3B8"
                keyboardType="number-pad"
                maxLength={14}
              />
            </View>

            {isPraktikan ? (
              <>
                <View style={styles.fieldGroup}>
                  <Text style={styles.label}>Laboratorium Praktikum</Text>
                  <View style={styles.labChipWrap}>
                    {labs.map((lab) => {
                      const active = selectedLabId === lab.id;
                      return (
                        <Pressable
                          key={lab.id}
                          style={({ pressed }) => [
                            styles.labChip,
                            active && styles.labChipActivePraktikan,
                            pressed && styles.pressed,
                          ]}
                          onPress={() => setSelectedLabId(lab.id)}>
                          <Text
                            style={[
                              styles.labChipText,
                              active && styles.labChipTextPraktikan,
                            ]}>
                            {lab.kode ? `${lab.kode} • ` : ''}
                            {lab.nama}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                <View style={styles.fieldGroup}>
                  <Text style={styles.label}>Kelas Praktikum</Text>
                  <View style={styles.roleRow}>
                    {(['A', 'B'] as const).map((k) => {
                      const active = kelas === k;
                      return (
                        <Pressable
                          key={k}
                          style={({ pressed }) => [
                            styles.kelasBtn,
                            active && styles.kelasBtnActive,
                            pressed && styles.pressed,
                          ]}
                          onPress={() => setKelas(k)}>
                          <Text
                            style={[
                              styles.kelasBtnText,
                              active && styles.kelasBtnTextActive,
                            ]}>
                            Kelas {k}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              </>
            ) : (
              <>
                <View style={styles.fieldGroup}>
                  <Text style={styles.label}>Laboratorium Diampu (bisa pilih lebih dari 1)</Text>
                  <View style={styles.labChipWrap}>
                    {labs.map((lab) => {
                      const active = selectedLabIds.includes(lab.id);
                      return (
                        <Pressable
                          key={lab.id}
                          style={({ pressed }) => [
                            styles.labChip,
                            active && styles.labChipActiveAsisten,
                            pressed && styles.pressed,
                          ]}
                          onPress={() => toggleAsprakLab(lab.id)}>
                          <Text
                            style={[
                              styles.labChipText,
                              active && styles.labChipTextAsisten,
                            ]}>
                            {active ? '✓ ' : ''}
                            {lab.kode ? `${lab.kode} • ` : ''}
                            {lab.nama}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                <View style={styles.fieldGroup}>
                  <Text style={styles.label}>Kelas Diampu</Text>
                  <View style={styles.roleRow}>
                    {(
                      [
                        { key: 'all', label: 'Kelas A & B' },
                        { key: 'A', label: 'Kelas A' },
                        { key: 'B', label: 'Kelas B' },
                      ] as const
                    ).map((opt) => {
                      const active = kelasAsprak === opt.key;
                      return (
                        <Pressable
                          key={opt.key}
                          style={({ pressed }) => [
                            styles.kelasBtn,
                            active && styles.kelasBtnActiveAsisten,
                            pressed && styles.pressed,
                          ]}
                          onPress={() => setKelasAsprak(opt.key)}>
                          <Text
                            style={[
                              styles.kelasBtnText,
                              active && styles.kelasBtnTextAsisten,
                            ]}>
                            {opt.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              </>
            )}
          </ScrollView>

          <View style={styles.footer}>
            <Pressable
              style={({ pressed }) => [styles.cancelBtn, pressed && styles.pressed]}
              onPress={handleSkipOrCancel}
              disabled={submitting}>
              <Text style={styles.cancelBtnText}>{userDoc ? 'Lewati' : 'Batal'}</Text>
            </Pressable>
            <Pressable
              style={({ pressed }) => [
                styles.submitBtn,
                isPraktikan ? styles.submitBtnPraktikan : styles.submitBtnAsisten,
                pressed && styles.pressed,
                submitting && styles.disabled,
              ]}
              onPress={handleSubmit}
              disabled={submitting}>
              {submitting ? (
                <ActivityIndicator color="#FFFFFF" size="small" />
              ) : (
                <Text style={styles.submitBtnText}>Simpan & Masuk</Text>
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
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  card: {
    width: '100%',
    maxWidth: 440,
    maxHeight: '88%',
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 22,
  },
  header: {
    marginBottom: 14,
  },
  badge: {
    alignSelf: 'flex-start',
    backgroundColor: '#FFF7ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    borderRadius: 20,
    paddingHorizontal: 10,
    paddingVertical: 4,
    marginBottom: 10,
  },
  badgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#EA580C',
    letterSpacing: 0.6,
  },
  title: {
    fontSize: 19,
    fontWeight: '800',
    color: '#0F172A',
    marginBottom: 4,
  },
  subtitle: {
    fontSize: 13,
    color: '#64748B',
    lineHeight: 19,
  },
  body: {
    marginBottom: 14,
  },
  errorBox: {
    backgroundColor: '#FEE2E2',
    borderWidth: 1,
    borderColor: '#FCA5A5',
    borderRadius: 10,
    padding: 12,
    marginBottom: 12,
  },
  errorText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: '#B91C1C',
    lineHeight: 18,
  },
  fieldGroup: {
    marginBottom: 14,
    gap: 6,
  },
  labelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  label: {
    fontSize: 13,
    fontWeight: '700',
    color: '#334155',
  },
  counterText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748B',
  },
  input: {
    minHeight: 44,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 14,
    color: '#0F172A',
  },
  roleRow: {
    flexDirection: 'row',
    gap: 10,
  },
  roleBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  roleBtnPraktikan: {
    borderColor: '#EA580C',
    backgroundColor: '#FFF7ED',
  },
  roleBtnAsisten: {
    borderColor: '#0D9488',
    backgroundColor: '#F0FDFA',
  },
  roleBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#475569',
  },
  roleBtnTextPraktikan: {
    color: '#EA580C',
  },
  roleBtnTextAsisten: {
    color: '#0D9488',
  },
  kelasBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  kelasBtnActive: {
    borderColor: '#EA580C',
    backgroundColor: '#FFF7ED',
  },
  kelasBtnActiveAsisten: {
    borderColor: '#0D9488',
    backgroundColor: '#F0FDFA',
  },
  kelasBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#475569',
  },
  kelasBtnTextActive: {
    color: '#EA580C',
  },
  kelasBtnTextAsisten: {
    color: '#0D9488',
  },
  labChipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  labChip: {
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
  },
  labChipActivePraktikan: {
    borderColor: '#EA580C',
    backgroundColor: '#FFF7ED',
  },
  labChipActiveAsisten: {
    borderColor: '#0D9488',
    backgroundColor: '#F0FDFA',
  },
  labChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#475569',
  },
  labChipTextPraktikan: {
    color: '#EA580C',
  },
  labChipTextAsisten: {
    color: '#0D9488',
  },
  footer: {
    flexDirection: 'row',
    gap: 10,
  },
  cancelBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#475569',
  },
  submitBtn: {
    flex: 2,
    minHeight: 44,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitBtnPraktikan: {
    backgroundColor: '#EA580C',
  },
  submitBtnAsisten: {
    backgroundColor: '#0D9488',
  },
  submitBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  pressed: {
    opacity: 0.85,
  },
  disabled: {
    opacity: 0.6,
  },
});
