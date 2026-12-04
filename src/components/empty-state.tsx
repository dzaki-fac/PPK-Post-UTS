import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

interface EmptyStateProps {
  icon?: string;
  title: string;
  message?: string;
  actionText?: string;
  onAction?: () => void;
  accentColor?: string;
}

export function EmptyState({
  title,
  message,
  actionText,
  onAction,
  accentColor = '#EA580C',
}: EmptyStateProps) {
  return (
    <View style={styles.container}>
      <View style={styles.indicatorBox}>
        <Text style={styles.indicatorText}>Ø</Text>
      </View>
      <Text style={styles.title}>{title}</Text>
      {message ? <Text style={styles.message}>{message}</Text> : null}
      {actionText && onAction ? (
        <Pressable
          style={({ pressed }) => [
            styles.actionButton,
            { backgroundColor: accentColor },
            pressed && styles.actionPressed,
          ]}
          onPress={onAction}
          accessibilityRole="button">
          <Text style={styles.actionText}>{actionText}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: 24,
    paddingVertical: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  indicatorBox: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  indicatorText: {
    fontSize: 16,
    fontWeight: '800',
    color: '#94A3B8',
  },
  title: {
    fontSize: 17,
    fontWeight: '800',
    color: '#0F172A',
    textAlign: 'center',
    marginBottom: 8,
  },
  message: {
    fontSize: 13,
    color: '#64748B',
    textAlign: 'center',
    lineHeight: 20,
    maxWidth: 320,
  },
  actionButton: {
    marginTop: 20,
    minHeight: 44,
    paddingHorizontal: 18,
    paddingVertical: 10,
    backgroundColor: '#EA580C',
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionPressed: {
    opacity: 0.85,
  },
  actionText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 13,
  },
});
