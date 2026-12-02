import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { DeviceStatusBanner } from '@/components/device-status-banner';
import { LabActivitySheet } from '@/components/lab-activity-sheet';
import { LabMapView, UserLocationState } from '@/components/lab-map-view';
import { useAuth } from '@/context/auth-context';
import { useDeviceResilience } from '@/hooks/use-device-resilience';
import { subscribeLabActivities } from '@/services/lab-activity-service';
import { calculateDistanceMeters } from '@/services/location-service';
import { LabWithActivity } from '@/types/praktikum';

export default function AsistenPetaLabScreen() {
  const { userDoc } = useAuth();
  const device = useDeviceResilience({ checkLocation: false });
  const [activities, setActivities] = useState<LabWithActivity[]>([]);
  const [selectedLabId, setSelectedLabId] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [userLocation, setUserLocation] = useState<UserLocationState | null>(null);
  const [scopeFilter, setScopeFilter] = useState<'diampu' | 'semua'>('diampu');

  const rawLabIds = userDoc?.labIds;
  const rawLabId = userDoc?.labId;
  const assignedLabIds = useMemo(() => {
    if (rawLabIds && rawLabIds.length > 0) return rawLabIds;
    if (rawLabId) return [rawLabId];
    return [];
  }, [rawLabIds, rawLabId]);

  const userCoordsRef = useRef<UserLocationState | null>(null);

  const handleUserLocationChange = useCallback((loc: UserLocationState | null) => {
    userCoordsRef.current = loc;
    setUserLocation(loc);
  }, []);

  // Subscribe real-time aktivitas laboratorium dari Firestore
  useEffect(() => {
    const unsub = subscribeLabActivities(
      (data) => {
        setActivities(data);
        setLoading(false);
      },
      () => userCoordsRef.current,
      () => {
        setLoading(false);
      }
    );

    return () => unsub();
  }, []);

  const handleSelectLab = useCallback((activity: LabWithActivity) => {
    setSelectedLabId(activity.lab.id);
  }, []);

  const handleCloseSheet = useCallback(() => {
    setSelectedLabId(null);
  }, []);

  const activitiesWithDistance = useMemo(() => {
    if (!userLocation) return activities;
    return activities.map((item) => {
      const distanceMeters = calculateDistanceMeters(
        userLocation.latitude,
        userLocation.longitude,
        item.lab.latitude,
        item.lab.longitude
      );
      return {
        ...item,
        distanceMeters,
        isUserInsideRadius: distanceMeters <= item.lab.radiusMeter,
      };
    });
  }, [activities, userLocation]);

  const scopedActivities = useMemo(() => {
    if (scopeFilter === 'semua') return activitiesWithDistance;
    return activitiesWithDistance.filter((a) => assignedLabIds.includes(a.lab.id));
  }, [activitiesWithDistance, scopeFilter, assignedLabIds]);

  const selectedActivity = useMemo(() => {
    return scopedActivities.find((a) => a.lab.id === selectedLabId) || null;
  }, [scopedActivities, selectedLabId]);

  // Metrik ringkasan untuk asisten
  const totalLabs = scopedActivities.length;
  const activeSessionsCount = scopedActivities.filter((a) => Boolean(a.ongoingSession)).length;
  const idleLabsCount = totalLabs - activeSessionsCount;

  return (
    <View style={styles.root}>
      <View style={styles.centerContainer}>
        {/* Top Header */}
        <View style={styles.topHeader}>
          <View style={styles.headerTitleRow}>
            <View style={styles.headerTitleCol}>
              <Text style={styles.screenTitle}>Monitoring Peta Laboratorium</Text>
            </View>
            <View style={styles.scopeChipGroup}>
              <Pressable
                onPress={() => setScopeFilter('diampu')}
                style={[styles.scopeChip, scopeFilter === 'diampu' && styles.scopeChipActive]}>
                <Text
                  style={[
                    styles.scopeChipText,
                    scopeFilter === 'diampu' && styles.scopeChipTextActive,
                  ]}>
                  Lab Saya ({assignedLabIds.length})
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setScopeFilter('semua')}
                style={[styles.scopeChip, scopeFilter === 'semua' && styles.scopeChipActive]}>
                <Text
                  style={[
                    styles.scopeChipText,
                    scopeFilter === 'semua' && styles.scopeChipTextActive,
                  ]}>
                  Semua ({activitiesWithDistance.length})
                </Text>
              </Pressable>
            </View>
          </View>

          {/* Metrics Overview Bar */}
          <View style={styles.metricsBar}>
            <View style={styles.metricItem}>
              <Text style={styles.metricValue}>{totalLabs}</Text>
              <Text style={styles.metricLabel}>Total Lab</Text>
            </View>
            <View style={styles.metricDivider} />
            <View style={styles.metricItem}>
              <Text style={[styles.metricValue, { color: '#16A34A' }]}>
                {activeSessionsCount}
              </Text>
              <Text style={styles.metricLabel}>Praktikum Aktif</Text>
            </View>
            <View style={styles.metricDivider} />
            <View style={styles.metricItem}>
              <Text style={[styles.metricValue, { color: '#64748B' }]}>
                {idleLabsCount}
              </Text>
              <Text style={styles.metricLabel}>Lab Idle</Text>
            </View>
            <View style={styles.metricDivider} />
            <View style={styles.metricItem}>
              <Text
                style={[
                  styles.metricValue,
                  { fontSize: 13, color: userLocation ? '#0D9488' : '#64748B' },
                ]}>
                {userLocation ? 'Aktif' : 'Mencari'}
              </Text>
              <Text style={styles.metricLabel}>GPS Live</Text>
            </View>
          </View>
        </View>

        {/* Map Area */}
        <View style={styles.mapArea}>
          {!device.isOnline ? (
            <View style={{ paddingHorizontal: Platform.OS === 'web' ? 20 : 14, paddingTop: 10 }}>
              <DeviceStatusBanner type="offline" onRetry={device.refresh} />
            </View>
          ) : null}
          {loading ? (
            <View style={styles.loadingContainer}>
              <ActivityIndicator size="large" color="#0D9488" />
              <Text style={styles.loadingText}>Menghubungkan ke data spasial laboratorium...</Text>
            </View>
          ) : (
            <LabMapView
              activities={scopedActivities}
              selectedLabId={selectedLabId}
              onSelectLab={handleSelectLab}
              accentColor="#0D9488"
              onUserLocationChange={handleUserLocationChange}
            />
          )}

          {/* Bottom Sheet Detail */}
          {selectedActivity && (
            <View style={styles.sheetOverlay}>
              <LabActivitySheet
                activity={selectedActivity}
                role="asprak"
                userLabIds={assignedLabIds}
                onClose={handleCloseSheet}
              />
            </View>
          )}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  centerContainer: {
    flex: 1,
    maxWidth: 960,
    width: '100%',
    alignSelf: 'center',
  },
  topHeader: {
    paddingHorizontal: Platform.OS === 'web' ? 20 : 14,
    paddingTop: 12,
    paddingBottom: 12,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    gap: 10,
  },
  breadcrumbPill: {
    alignSelf: 'flex-start',
    backgroundColor: '#F0FDFA',
    borderWidth: 1,
    borderColor: '#99F6E4',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 20,
  },
  breadcrumbPressed: {
    opacity: 0.7,
  },
  breadcrumbText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#0D9488',
  },
  headerTitleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 8,
  },
  headerTitleCol: {
    flex: 1,
    minWidth: 0,
  },
  scopeChipGroup: {
    flexDirection: 'row',
    gap: 6,
  },
  scopeChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#F8FAFC',
  },
  scopeChipActive: {
    backgroundColor: '#0D9488',
    borderColor: '#0D9488',
  },
  scopeChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
  },
  scopeChipTextActive: {
    color: '#FFFFFF',
  },
  screenTitle: {
    fontSize: 22,
    fontWeight: '700',
    color: '#0F172A',
    letterSpacing: -0.3,
  },
  screenSubtitle: {
    fontSize: 11.5,
    fontWeight: '500',
    color: '#64748B',
    marginTop: 2,
  },
  liveIndicatorBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 0,
    backgroundColor: '#F0FDFA',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#99F6E4',
    gap: 5,
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#0D9488',
  },
  liveText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#0F766E',
    letterSpacing: 0.4,
  },
  metricsBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  metricItem: {
    flex: 1,
    alignItems: 'center',
  },
  metricValue: {
    fontSize: 16,
    fontWeight: '900',
    color: '#0F172A',
  },
  metricLabel: {
    fontSize: 10,
    fontWeight: '600',
    color: '#64748B',
    marginTop: 1,
  },
  metricDivider: {
    width: 1,
    height: 22,
    backgroundColor: '#CBD5E1',
  },
  mapArea: {
    flex: 1,
    position: 'relative',
    overflow: 'hidden',
  },
  loadingContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    backgroundColor: '#F8FAFC',
  },
  loadingText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#64748B',
  },
  sheetOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 20,
  },
});
