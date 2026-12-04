import { router, type Href } from 'expo-router';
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
import { Colors } from '@/constants/theme';
import { useAuth } from '@/context/auth-context';
import { useDeviceResilience } from '@/hooks/use-device-resilience';
import { subscribeManagedCourses } from '@/services/course-service';
import { subscribeLabActivities } from '@/services/lab-activity-service';
import { calculateDistanceMeters } from '@/services/location-service';
import { CourseDocument, LabWithActivity } from '@/types/praktikum';

export default function AslabPetaLabScreen() {
  const { userDoc } = useAuth();
  const device = useDeviceResilience({ checkLocation: false });
  const [courses, setCourses] = useState<CourseDocument[]>([]);
  const [activities, setActivities] = useState<LabWithActivity[]>([]);
  const [selectedLabId, setSelectedLabId] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [userLocation, setUserLocation] = useState<UserLocationState | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | 'ongoing' | 'idle'>('all');

  useEffect(() => {
    if (!userDoc?.uid) return;
    return subscribeManagedCourses(userDoc.uid, userDoc.managedCourseIds, (list) =>
      setCourses(list)
    );
  }, [userDoc?.uid, userDoc?.managedCourseIds]);

  const managedCourseIds = useMemo(() => {
    const base = userDoc?.managedCourseIds ?? [];
    if (base.length === 0) return [];
    const merged = new Set(base);
    courses.forEach((c) => merged.add(c.id));
    return Array.from(merged);
  }, [userDoc?.managedCourseIds, courses]);

  const userCoordsRef = useRef<UserLocationState | null>(null);

  const handleUserLocationChange = useCallback((loc: UserLocationState | null) => {
    userCoordsRef.current = loc;
    setUserLocation(loc);
  }, []);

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

  const courseScopedActivities = useMemo(() => {
    if (managedCourseIds.length === 0) return activitiesWithDistance;
    const set = new Set(managedCourseIds);
    return activitiesWithDistance.filter((a) => !a.lab.courseId || set.has(a.lab.courseId));
  }, [activitiesWithDistance, managedCourseIds]);

  const filteredActivities = useMemo(() => {
    if (statusFilter === 'ongoing') {
      return courseScopedActivities.filter((a) => Boolean(a.ongoingSession));
    }
    if (statusFilter === 'idle') {
      return courseScopedActivities.filter((a) => !a.ongoingSession);
    }
    return courseScopedActivities;
  }, [courseScopedActivities, statusFilter]);

  const selectedActivity = useMemo(() => {
    return filteredActivities.find((a) => a.lab.id === selectedLabId) || null;
  }, [filteredActivities, selectedLabId]);

  const totalLabs = courseScopedActivities.length;
  const activeSessionsCount = courseScopedActivities.filter((a) => Boolean(a.ongoingSession)).length;
  const idleLabsCount = totalLabs - activeSessionsCount;

  return (
    <View style={styles.root}>
      <View style={styles.centerContainer}>
        <View style={styles.topHeader}>
          <View style={styles.headerTitleRow}>
            <View style={styles.headerTitleCol}>
              <Text style={styles.screenTitle}>Peta Laboratorium Aslab</Text>
            </View>
            <View style={styles.filterChipGroup}>
              {(
                [
                  { key: 'all', label: 'Semua' },
                  { key: 'ongoing', label: 'Aktif' },
                  { key: 'idle', label: 'Idle' },
                ] as const
              ).map((f) => {
                const active = statusFilter === f.key;
                return (
                  <Pressable
                    key={f.key}
                    onPress={() => setStatusFilter(f.key)}
                    style={[styles.filterChip, active && styles.filterChipActive]}>
                    <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>
                      {f.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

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
                  { fontSize: 13, color: userLocation ? Colors.aslabPrimary : '#64748B' },
                ]}>
                {userLocation ? 'Aktif' : 'Mencari'}
              </Text>
              <Text style={styles.metricLabel}>GPS Live</Text>
            </View>
          </View>
        </View>

        <View style={styles.mapArea}>
          {!device.isOnline ? (
            <View style={{ paddingTop: 4 }}>
              <DeviceStatusBanner type="offline" onRetry={device.refresh} />
            </View>
          ) : null}
          {loading ? (
            <View style={styles.loadingContainer}>
              <ActivityIndicator size="large" color={Colors.aslabPrimary} />
              <Text style={styles.loadingText}>Memuat data spasial laboratorium...</Text>
            </View>
          ) : (
            <LabMapView
              activities={filteredActivities}
              selectedLabId={selectedLabId}
              onSelectLab={handleSelectLab}
              accentColor={Colors.aslabPrimary}
              onUserLocationChange={handleUserLocationChange}
            />
          )}

          {selectedActivity && (
            <View style={styles.sheetOverlay}>
              <LabActivitySheet
                activity={selectedActivity}
                role="aslab"
                onClose={handleCloseSheet}
                onNavigateToSession={() => router.push('/aslab/jadwal' as Href)}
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
    backgroundColor: Colors.aslabTint,
    borderWidth: 1,
    borderColor: Colors.aslabBorder,
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  breadcrumbPressed: {
    opacity: 0.75,
  },
  breadcrumbText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: Colors.aslabPrimary,
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  headerTitleCol: {
    flex: 1,
    minWidth: 0,
  },
  filterChipGroup: {
    flexDirection: 'row',
    gap: 6,
  },
  filterChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#F8FAFC',
  },
  filterChipActive: {
    backgroundColor: Colors.aslabPrimary,
    borderColor: Colors.aslabPrimary,
  },
  filterChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
  },
  filterChipTextActive: {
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
    gap: 5,
    backgroundColor: Colors.aslabTint,
    borderWidth: 1,
    borderColor: Colors.aslabBorder,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  liveText: {
    fontSize: 10,
    fontWeight: '800',
    color: Colors.aslabPrimary,
    letterSpacing: 0.4,
  },
  metricsBar: {
    flexDirection: 'row',
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingVertical: 8,
    paddingHorizontal: 12,
    alignItems: 'center',
  },
  metricItem: {
    flex: 1,
    alignItems: 'center',
  },
  metricValue: {
    fontSize: 16,
    fontWeight: '700',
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
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  loadingText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#64748B',
  },
  sheetOverlay: {
    position: 'absolute',
    left: 10,
    right: 10,
    bottom: 10,
    zIndex: 20,
  },
});
