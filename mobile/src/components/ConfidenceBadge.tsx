import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

const PALETTE = {
  alta: { bg: '#DCFCE7', fg: '#166534', label: 'Alta' },
  media: { bg: '#FEF3C7', fg: '#92400E', label: 'Media' },
  baja: { bg: '#FEE2E2', fg: '#991B1B', label: 'Baja' },
} as const;

export function ConfidenceBadge({
  level, value,
}: { level: keyof typeof PALETTE; value: number }) {
  const p = PALETTE[level] ?? PALETTE.baja;
  return (
    <View style={[styles.badge, { backgroundColor: p.bg }]}>
      <View style={[styles.dot, { backgroundColor: p.fg }]} />
      <Text style={[styles.text, { color: p.fg }]}>Confianza {p.label} · {value}%</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 6,
    borderRadius: 999,
  },
  dot: { width: 8, height: 8, borderRadius: 4 },
  text: { fontSize: 12, fontWeight: '700' },
});
