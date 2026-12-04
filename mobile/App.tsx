import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator, BackHandler, Pressable, StyleSheet, Text, View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { CaptureScreen } from './src/screens/CaptureScreen';
import { ReviewScreen } from './src/screens/ReviewScreen';
import { ResultScreen } from './src/screens/ResultScreen';
import { ValuationScreen } from './src/screens/ValuationScreen';
import { useClassifier } from './src/lib/useClassifier';
import { useValuation } from './src/lib/useValuation';
import { getHealth } from './src/lib/api';

function Flow() {
  const insets = useSafeAreaInsets();
  const c = useClassifier();
  const v = useValuation(c.description);
  // La valoración solo se ofrece si el backend la declara en /healthz.
  // Si la consulta falla, se asume "no disponible" y la app sigue igual.
  const [valuationEnabled, setValuationEnabled] = useState(false);
  // Si el primer /healthz falla (servicio dormido), se reintenta cuando la
  // clasificación ya funcionó: en ese momento el backend está despierto.
  const [healthChecked, setHealthChecked] = useState(false);

  const checkHealth = useCallback(async () => {
    const h = await getHealth();
    setValuationEnabled(Boolean(h.valuation));
    setHealthChecked(Boolean(h.status));
  }, []);

  useEffect(() => {
    checkHealth();
  }, [checkHealth]);

  useEffect(() => {
    if (c.phase === 'result' && !healthChecked) checkHealth();
  }, [c.phase, healthChecked, checkHealth]);

  // Botón "atrás" de Android: cierra la valoración y devuelve al código,
  // en vez de salir de la app.
  useEffect(() => {
    if (!v.active) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      v.close();
      return true;
    });
    return () => sub.remove();
  }, [v.active, v.close]);

  const darkBackground = c.phase === 'capturing' || c.phase === 'describing'
    || c.phase === 'classifying';

  return (
    <>
      <StatusBar style={darkBackground ? 'light' : 'dark'} />
      <FlowContent
        classifier={c}
        valuation={v}
        valuationEnabled={valuationEnabled}
        insets={insets}
      />
    </>
  );
}

function FlowContent({ classifier: c, valuation: v, valuationEnabled, insets }: {
  classifier: ReturnType<typeof useClassifier>;
  valuation: ReturnType<typeof useValuation>;
  valuationEnabled: boolean;
  insets: { top: number; bottom: number };
}) {
  // Flujo paralelo: se dibuja ENCIMA del resultado de clasificación, que
  // sigue intacto debajo. Nunca se entra aquí sin un resultado previo.
  if (c.result && v.active) {
    return (
      <ValuationScreen
        classification={c.result}
        state={v}
        originHint={c.context.origen}
        vision={c.vision}
        descripcionUsuario={c.description}
      />
    );
  }

  if (c.phase === 'capturing') {
    return (
      <CaptureScreen
        attempts={c.attempts}
        maxAttempts={c.maxAttempts}
        busy={false}
        onCaptured={c.captureAndDescribe}
      />
    );
  }

  if (c.phase === 'describing' || c.phase === 'classifying') {
    return (
      <View style={styles.loading}>
        <ActivityIndicator size="large" color="#111827" />
        <Text style={styles.loadingTitle}>
          {c.phase === 'describing' ? 'Analizando la imagen…' : 'Clasificando el producto…'}
        </Text>
        <Text style={styles.loadingText}>
          {c.phase === 'describing'
            ? 'Identificando el objeto y sus materiales.'
            : 'Comparando con el arancel 2022 y las reglas de interpretación.'}
        </Text>
      </View>
    );
  }

  if (c.phase === 'review') {
    return (
      <ReviewScreen
        photoUri={c.photoUri}
        vision={c.vision}
        description={c.description}
        context={c.context}
        attempts={c.attempts}
        maxAttempts={c.maxAttempts}
        canRetry={c.canRetry}
        busy={false}
        error={c.error}
        onChangeDescription={c.editDescription}
        onChangeContext={c.setContext}
        onRetry={c.removePhotoAndRetry}
        onSubmit={c.submit}
      />
    );
  }

  if (c.phase === 'result' && c.result) {
    // Solo se puede valorar una línea nacional de 10 dígitos.
    const canValue = c.result.resultado.nivel === 'subpartida_nacional';
    return (
      <ResultScreen
        result={c.result}
        onNewSearch={() => { v.close(); c.reset(); }}
        valuationEnabled={valuationEnabled && canValue}
        onCalculateValue={valuationEnabled && canValue ? v.open : undefined}
      />
    );
  }

  return (
    <View style={[styles.errorScreen, { paddingTop: insets.top + 40 }]}>
      <Text style={styles.errorTitle}>Algo salió mal</Text>
      <Text style={styles.errorText}>{c.error ?? 'Error inesperado.'}</Text>
      <Pressable style={styles.button} onPress={c.reset}>
        <Text style={styles.buttonText}>Nueva búsqueda</Text>
      </Pressable>
      {c.attempts < c.maxAttempts ? (
        <Pressable
          style={[styles.button, styles.secondary]}
          onPress={() => c.setPhase('capturing')}
        >
          <Text style={styles.secondaryText}>Volver a la cámara</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <Flow />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  loading: {
    flex: 1, alignItems: 'center', justifyContent: 'center',
    backgroundColor: '#fff', paddingHorizontal: 32,
  },
  loadingTitle: { fontSize: 19, fontWeight: '800', color: '#111827', marginTop: 18 },
  loadingText: { fontSize: 14, color: '#6B7280', marginTop: 8, textAlign: 'center', lineHeight: 20 },
  errorScreen: { flex: 1, backgroundColor: '#fff', paddingHorizontal: 24, alignItems: 'center' },
  errorTitle: { fontSize: 22, fontWeight: '800', color: '#111827' },
  errorText: { fontSize: 14, color: '#6B7280', marginTop: 8, textAlign: 'center', lineHeight: 20 },
  button: {
    marginTop: 20, backgroundColor: '#111827', borderRadius: 12,
    paddingHorizontal: 22, paddingVertical: 14,
  },
  buttonText: { color: '#fff', fontWeight: '800' },
  secondary: { backgroundColor: '#F3F4F6' },
  secondaryText: { color: '#111827', fontWeight: '800' },
});
