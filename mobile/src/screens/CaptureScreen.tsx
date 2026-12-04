import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, Linking, Pressable, StyleSheet, Text, View,
} from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as ImageManipulator from 'expo-image-manipulator';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FrameOverlay } from '../components/FrameOverlay';
import { computeCropRect, Rect } from '../lib/crop';

interface Props {
  attempts: number;
  maxAttempts: number;
  busy: boolean;
  onCaptured: (croppedUri: string) => void;
}

const MAX_UPLOAD_WIDTH = 1280;

export function CaptureScreen({ attempts, maxAttempts, busy, onCaptured }: Props) {
  const insets = useSafeAreaInsets();
  const camera = useRef<CameraView>(null);
  const [permission, requestPermission] = useCameraPermissions();
  const [layout, setLayout] = useState({ width: 0, height: 0 });
  const [taking, setTaking] = useState(false);

  // Marco 4:3 centrado, con márgenes laterales del 6%.
  const frame: Rect = useMemo(() => {
    const width = layout.width * 0.88;
    return {
      x: layout.width * 0.06,
      y: Math.max(insets.top + 72, layout.height * 0.22),
      width,
      height: width * 0.75,
    };
  }, [layout, insets.top]);

  const askForPermission = useCallback(async () => {
    const result = await requestPermission();
    if (!result.granted && !result.canAskAgain) {
      await Linking.openSettings();
    }
  }, [requestPermission]);

  const takePicture = useCallback(async () => {
    if (!camera.current || taking || busy || layout.width === 0) return;
    setTaking(true);
    try {
      const photo = await camera.current.takePictureAsync({
        quality: 0.9,
        skipProcessing: false,
        exif: false,
      });
      if (!photo?.uri || !photo.width || !photo.height) {
        throw new Error('La cámara no devolvió una imagen válida.');
      }

      // El sensor puede devolver la foto en horizontal aunque la preview
      // esté en vertical. En ese caso hay que intercambiar ejes.
      const swapAxes = layout.height > layout.width && photo.width > photo.height;
      const crop = computeCropRect({
        previewWidth: layout.width,
        previewHeight: layout.height,
        photoWidth: photo.width,
        photoHeight: photo.height,
        frame,
        swapAxes,
        mirrored: false,
      });

      type ManipAction =
        | { crop: { originX: number; originY: number; width: number; height: number } }
        | { resize: { width: number } };
      const actions: ManipAction[] = [{
        crop: {
          originX: crop.originX,
          originY: crop.originY,
          width: crop.width,
          height: crop.height,
        },
      }];
      if (crop.width > MAX_UPLOAD_WIDTH) {
        actions.push({ resize: { width: MAX_UPLOAD_WIDTH } });
      }

      const result = await ImageManipulator.manipulateAsync(photo.uri, actions, {
        compress: 0.85,
        format: ImageManipulator.SaveFormat.JPEG,
      });
      const uri = result.uri.startsWith('file://') ? result.uri : `file://${result.uri}`;
      onCaptured(uri);
    } catch (e) {
      Alert.alert('No se pudo capturar', e instanceof Error ? e.message : 'Inténtalo de nuevo.');
    } finally {
      setTaking(false);
    }
  }, [busy, frame, layout, onCaptured, taking]);

  if (!permission) {
    return <View style={styles.center}><ActivityIndicator color="#fff" /></View>;
  }

  if (!permission.granted) {
    return (
      <View style={styles.center}>
        <Text style={styles.permissionTitle}>Necesitamos la cámara</Text>
        <Text style={styles.permissionText}>
          Para clasificar tu producto necesitamos tomar una foto.
        </Text>
        <Pressable style={styles.primaryButton} onPress={askForPermission}>
          <Text style={styles.primaryButtonText}>Permitir cámara</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View
      style={styles.container}
      onLayout={(e) => setLayout({
        width: e.nativeEvent.layout.width,
        height: e.nativeEvent.layout.height,
      })}
    >
      <CameraView ref={camera} style={StyleSheet.absoluteFill} facing="back" />

      <FrameOverlay
        frame={frame}
        hint={attempts === 0
          ? 'Alinea el producto dentro del marco'
          : 'Segundo intento: acerca el producto y evita el fondo'}
      />

      <View style={[styles.topBar, { paddingTop: insets.top + 12 }]}>
        <Text style={styles.topTitle}>Clasificar producto</Text>
        <Text style={styles.topSubtitle}>
          {attempts === 0
            ? 'Una sola foto, solo la región del marco'
            : `Intento ${attempts + 1} de ${maxAttempts}`}
        </Text>
      </View>

      <View style={[styles.bottomBar, { paddingBottom: insets.bottom + 20 }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Tomar foto"
          style={[styles.shutter, (taking || busy) && styles.shutterDisabled]}
          onPress={takePicture}
          disabled={taking || busy}
        >
          {taking ? <ActivityIndicator color="#111" /> : <View style={styles.shutterInner} />}
        </Pressable>
        <Text style={styles.footerHint}>
          {attempts >= maxAttempts
            ? 'Sin intentos restantes: confirma o corrige la descripción.'
            : 'La foto se recorta automáticamente al marco'}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#000' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#000', padding: 24 },
  permissionTitle: { color: '#fff', fontSize: 20, fontWeight: '700', marginBottom: 8 },
  permissionText: { color: '#bbb', fontSize: 15, textAlign: 'center', marginBottom: 20 },
  primaryButton: { backgroundColor: '#fff', paddingHorizontal: 24, paddingVertical: 14, borderRadius: 12 },
  primaryButtonText: { color: '#111', fontWeight: '700', fontSize: 16 },
  topBar: { position: 'absolute', top: 0, left: 0, right: 0, paddingHorizontal: 20 },
  topTitle: { color: '#fff', fontSize: 22, fontWeight: '700' },
  topSubtitle: { color: 'rgba(255,255,255,0.75)', fontSize: 13, marginTop: 4 },
  bottomBar: { position: 'absolute', bottom: 0, left: 0, right: 0, alignItems: 'center', gap: 12 },
  shutter: {
    width: 76, height: 76, borderRadius: 38, backgroundColor: '#fff',
    alignItems: 'center', justifyContent: 'center',
    borderWidth: 4, borderColor: 'rgba(255,255,255,0.45)',
  },
  shutterDisabled: { opacity: 0.5 },
  shutterInner: { width: 56, height: 56, borderRadius: 28, backgroundColor: '#fff' },
  footerHint: { color: 'rgba(255,255,255,0.7)', fontSize: 12, paddingHorizontal: 24, textAlign: 'center' },
});
