import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { DEFAULT_FINE_AMOUNT, DEFAULT_GRACE_MINUTES } from '@/constants/praktikum-config';
import { Colors } from '@/constants/theme';
import { LabStatusCardItem } from '@/services/dashboard-service';
import { formatRupiah } from '@/utils/format';

interface LabStatusCardProps {
  item: LabStatusCardItem;
}

export function LabStatusCard({ item }: LabStatusCardProps) {
  const {
    lab,
    state,
    praktikanCount,
    asprakCount,
    periodSessionCount,
    periodLabel,
    activeSession,
    nextSession,
    lastClosedSession,
    attendanceProgress,
  } = item;

  const badgeStyle =
    state === 'berlangsung'
      ? { bg: '#F2F8F5', border: '#CBE3D6', text: '#1E6B47', label: 'Berlangsung' }
      : state === 'terjadwal'
      ? {
          bg: Colors.aslabTint,
          border: Colors.aslabBorder,
          text: Colors.aslabAccent,
          label: 'Terjadwal',
        }
      : state === 'selesai'
      ? { bg: '#F8FAFC', border: '#DCE3EC', text: '#334155', label: 'Selesai' }
      : {
          bg: '#F8FAFC',
          border: '#DCE3EC',
          text: '#475569',
          label: 'Tidak Ada Kegiatan',
        };

  const featuredSession = activeSession ?? nextSession ?? lastClosedSession;

  return (
    <View style={styles.card}>
      <View style={styles.headerMetaRow}>
        <View style={styles.codeRow}>
          <View style={styles.codeChip}>
            <Text style={styles.codeText}>{lab.kode}</Text>
          </View>
          <View style={styles.periodCountChip}>
            <Text style={styles.periodCountText}>{periodSessionCount} Sesi</Text>
          </View>
        </View>
        <View
          style={[
            styles.stateBadge,
            { backgroundColor: badgeStyle.bg, borderColor: badgeStyle.border },
          ]}>
          <Text style={[styles.stateLabel, { color: badgeStyle.text }]}>{badgeStyle.label}</Text>
        </View>
      </View>

      <Text style={styles.labName}>{lab.nama}</Text>

      <Text style={styles.locationText}>
        {lab.gedung}
        {lab.courseNama ? ` • ${lab.courseNama}` : ''}
      </Text>

      <View style={styles.metricsRow}>
        <View style={styles.statChip}>
          <Text style={styles.statValue}>{praktikanCount}</Text>
          <Text style={styles.statLabel}>Praktikan</Text>
        </View>
        <View style={styles.statChip}>
          <Text style={styles.statValue}>{asprakCount}</Text>
          <Text style={styles.statLabel}>Asprak</Text>
        </View>
        <View style={styles.statChip}>
          <Text style={styles.statValue}>{lab.radiusMeter} m</Text>
          <Text style={styles.statLabel}>Radius</Text>
        </View>
        <View style={styles.statChip}>
          <Text style={styles.statValue}>{lab.graceMinutes ?? DEFAULT_GRACE_MINUTES} mnt</Text>
          <Text style={styles.statLabel}>Toleransi</Text>
        </View>
      </View>

      {featuredSession ? (
        <View style={styles.sessionBox}>
          <Text style={styles.sessionBoxTag}>
            {state === 'berlangsung'
              ? 'Sedang Berlangsung'
              : state === 'selesai'
              ? 'Sesi Selesai'
              : 'Jadwal Berikutnya'}
          </Text>
          <View style={styles.sessionTitleRow}>
            <Text style={styles.sessionTitle}>{featuredSession.praktikum}</Text>
            <View style={styles.kelasChip}>
              <Text style={styles.kelasChipText}>{featuredSession.kelas}</Text>
            </View>
          </View>
          {featuredSession.materi ? (
            <Text style={styles.sessionMateri}>{featuredSession.materi}</Text>
          ) : null}
          <Text style={styles.sessionTime}>
            {featuredSession.tanggal} • {featuredSession.waktuMulai} - {featuredSession.waktuSelesai} WIB
          </Text>

          {attendanceProgress ? (
            <View style={styles.progressWrap}>
              <View style={styles.progressLabelRow}>
                <Text style={styles.progressLabel}>
                  {state === 'selesai' ? 'Rekap Kehadiran Sesi' : 'Kehadiran Sesi Berjalan'}
                </Text>
                <Text style={styles.progressValue}>
                  {attendanceProgress.presentCount}/{attendanceProgress.totalCount} ({attendanceProgress.percent}%)
                </Text>
              </View>
              <View style={styles.progressTrack}>
                <View
                  style={[
                    styles.progressFill,
                    { width: `${Math.min(100, attendanceProgress.percent)}%` },
                  ]}
                />
              </View>
            </View>
          ) : null}
        </View>
      ) : (
        <View style={styles.idleBox}>
          <Text style={styles.idleText}>
            Tidak ada kegiatan praktikum pada periode {periodLabel}. Denda keterlambatan:{' '}
            {formatRupiah(lab.fineAmount ?? DEFAULT_FINE_AMOUNT)}.
          </Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 16,
    gap: 10,
  },
  headerMetaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  labName: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0F172A',
    lineHeight: 22,
  },
  codeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  codeChip: {
    backgroundColor: Colors.aslabTint,
    borderColor: Colors.aslabBorder,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  periodCountChip: {
    backgroundColor: '#F1F5F9',
    borderColor: '#E2E8F0',
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  periodCountText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#475569',
  },
  codeText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: Colors.aslabPrimary,
  },
  stateBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 20,
    borderWidth: 1,
  },
  stateDot: {
    fontSize: 9,
  },
  stateLabel: {
    fontSize: 11,
    fontWeight: '700',
  },
  locationText: {
    fontSize: 12,
    fontWeight: '500',
    color: '#64748B',
  },
  metricsRow: {
    flexDirection: 'row',
    gap: 8,
    flexWrap: 'wrap',
  },
  statChip: {
    flex: 1,
    minWidth: 72,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  statValue: {
    fontSize: 14,
    fontWeight: '800',
    color: '#0F172A',
  },
  statLabel: {
    fontSize: 10.5,
    fontWeight: '600',
    color: '#64748B',
    marginTop: 1,
  },
  sessionBox: {
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
    gap: 4,
  },
  sessionBoxTag: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
  },
  sessionTitleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  sessionTitle: {
    flex: 1,
    flexShrink: 1,
    fontSize: 13.5,
    fontWeight: '800',
    color: '#0F172A',
    lineHeight: 19,
  },
  kelasChip: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    flexShrink: 0,
  },
  kelasChipText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#475569',
  },
  sessionMateri: {
    fontSize: 12,
    color: '#475569',
  },
  sessionTime: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#334155',
  },
  progressWrap: {
    marginTop: 6,
    gap: 5,
  },
  progressLabelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  progressLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#334155',
  },
  progressValue: {
    fontSize: 11,
    fontWeight: '800',
    color: '#15803D',
  },
  progressTrack: {
    height: 7,
    borderRadius: 4,
    backgroundColor: '#E2E8F0',
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: Colors.aslabPrimary,
    borderRadius: 4,
  },
  idleBox: {
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  idleText: {
    fontSize: 12,
    color: '#64748B',
    lineHeight: 17,
  },
});
