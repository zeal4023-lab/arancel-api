import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { Rect } from '../lib/crop';

interface Props {
  frame: Rect;
  hint?: string;
}

/**
 * Oscurece todo menos el marco y dibuja esquinas de encuadre.
 * `pointerEvents="none"` para no bloquear la cámara.
 */
export function FrameOverlay({ frame, hint }: Props) {
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <View style={[styles.mask, { left: 0, right: 0, top: 0, height: frame.y }]} />
      <View style={[styles.mask, { left: 0, right: 0, top: frame.y + frame.height, bottom: 0 }]} />
      <View style={[styles.mask, { left: 0, width: frame.x, top: frame.y, height: frame.height }]} />
      <View style={[styles.mask, { left: frame.x + frame.width, right: 0, top: frame.y, height: frame.height }]} />

      <View style={[styles.frame, { left: frame.x, top: frame.y, width: frame.width, height: frame.height }]}>
        <View style={[styles.corner, styles.tl]} />
        <View style={[styles.corner, styles.tr]} />
        <View style={[styles.corner, styles.bl]} />
        <View style={[styles.corner, styles.br]} />
      </View>

      {hint ? (
        <Text style={[styles.hint, { top: frame.y + frame.height + 16 }]}>{hint}</Text>
      ) : null}
    </View>
  );
}

const CORNER = 26;
const THICK = 3;

const styles = StyleSheet.create({
  mask: { position: 'absolute', backgroundColor: 'rgba(0,0,0,0.55)' },
  frame: { position: 'absolute', borderRadius: 10, overflow: 'hidden' },
  corner: { position: 'absolute', width: CORNER, height: CORNER, borderColor: '#FFFFFF' },
  tl: { top: 0, left: 0, borderTopWidth: THICK, borderLeftWidth: THICK, borderTopLeftRadius: 10 },
  tr: { top: 0, right: 0, borderTopWidth: THICK, borderRightWidth: THICK, borderTopRightRadius: 10 },
  bl: { bottom: 0, left: 0, borderBottomWidth: THICK, borderLeftWidth: THICK, borderBottomLeftRadius: 10 },
  br: { bottom: 0, right: 0, borderBottomWidth: THICK, borderRightWidth: THICK, borderBottomRightRadius: 10 },
  hint: {
    position: 'absolute',
    alignSelf: 'center',
    color: '#FFFFFF',
    fontSize: 14,
    paddingHorizontal: 16,
    textAlign: 'center',
  },
});
