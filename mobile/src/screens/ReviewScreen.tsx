import React, { useState } from 'react';
import {
  ActivityIndicator, Image, KeyboardAvoidingView, Platform, Pressable,
  ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { ProductContext, VisionResult } from '../lib/types';

interface Props {
  photoUri: string | null;
  vision: VisionResult | null;
  description: string;
  context: ProductContext;
  attempts: number;
  maxAttempts: number;
  canRetry: boolean;
  busy: boolean;
  error: string | null;
  onChangeDescription: (text: string) => void;
  onChangeContext: (ctx: ProductContext) => void;
  onRetry: () => void;
  onSubmit: () => void;
}

export function ReviewScreen(props: Props) {
  const {
    photoUri, vision, description, context, attempts, maxAttempts, canRetry,
    busy, error, onChangeDescription, onChangeContext, onRetry, onSubmit,
  } = props;
  const insets = useSafeAreaInsets();
  const [showContext, setShowContext] = useState(false);

  const unrecognized = !vision?.es_identificable
    || (vision?.descripcion?.trim().length ?? 0) < 10
    || (vision?.nivel_confianza ?? 0) < 0.45;

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 32 }]}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={styles.step}>PASO 2 DE 2</Text>
        <Text style={styles.title}>Revisa la descripción</Text>
        <Text style={styles.subtitle}>
          Ajusta lo que la IA entendió. Cuanto más preciso, mejor la clasificación.
        </Text>

        <View style={styles.photoRow}>
          {photoUri ? <Image source={{ uri: photoUri }} style={styles.photo} /> : null}
          <View style={styles.photoMeta}>
            <Text style={styles.photoLabel}>Descripción de la IA</Text>
            <Text style={styles.photoText} numberOfLines={4}>
              {unrecognized
                ? (vision?.motivo_baja_confianza ?? 'No se pudo reconocer el producto. Puedes intentarlo con otra foto.')
                : (vision?.objeto ?? 'Producto identificado')}
            </Text>
            {vision && vision.nivel_confianza > 0 ? (
              <Text style={styles.confidenceSmall}>
                Confianza de visión: {Math.round(vision.nivel_confianza * 100)}%
              </Text>
            ) : null}
          </View>
        </View>

        {unrecognized && canRetry ? (
          <View style={styles.warningBox}>
            <Text style={styles.warningTitle}>No estamos seguros del objeto</Text>
            <Text style={styles.warningText}>
              Puedes intentarlo con una segunda foto (queda {maxAttempts - attempts} intento)
              o escribir la descripción tú mismo.
            </Text>
            <Pressable style={styles.secondaryButton} onPress={onRetry}>
              <Text style={styles.secondaryButtonText}>Tomar otra foto</Text>
            </Pressable>
          </View>
        ) : null}

        <Text style={styles.label}>Descripción del producto *</Text>
        <TextInput
          style={styles.input}
          value={description}
          onChangeText={onChangeDescription}
          placeholder="Ej: Camiseta de algodón de punto, manga corta, para hombre"
          placeholderTextColor="#8A8A8E"
          multiline
          maxLength={2000}
          textAlignVertical="top"
        />
        <Text style={styles.helper}>
          {description.trim().length} caracteres. La IA parte de una propuesta; tú tienes la última palabra.
        </Text>

        <Pressable style={styles.contextToggle} onPress={() => setShowContext((v) => !v)}>
          <Text style={styles.contextToggleText}>
            {showContext ? '− Ocultar contexto adicional' : '+ Añadir contexto (opcional)'}
          </Text>
        </Pressable>

        {showContext ? (
          <View style={styles.contextBox}>
            <Field
              label="Uso previsto"
              placeholder="Consumo humano, uso industrial, reventa..."
              value={context.uso_previsto}
              onChange={(v) => onChangeContext({ ...context, uso_previsto: v })}
            />
            <View style={styles.row}>
              <View style={styles.flex}>
                <Field
                  label="Origen"
                  placeholder="Perú"
                  value={context.origen}
                  onChange={(v) => onChangeContext({ ...context, origen: v })}
                />
              </View>
              <View style={styles.flex}>
                <Field
                  label="Destino"
                  placeholder="China"
                  value={context.destino}
                  onChange={(v) => onChangeContext({ ...context, destino: v })}
                />
              </View>
            </View>
            <Field
              label="Cantidad / peso"
              placeholder="1000 kg, 50 cajas..."
              value={context.cantidad_peso}
              onChange={(v) => onChangeContext({ ...context, cantidad_peso: v })}
            />
          </View>
        ) : null}

        {error ? <Text style={styles.error}>{error}</Text> : null}

        <Pressable
          style={[styles.primaryButton, (busy || !description.trim()) && styles.disabled]}
          onPress={onSubmit}
          disabled={busy || !description.trim()}
        >
          {busy
            ? <ActivityIndicator color="#111" />
            : <Text style={styles.primaryButtonText}>Clasificar producto</Text>}
        </Pressable>

        <Text style={styles.disclaimer}>
          Orientativo. La clasificación definitiva la determina la SUNAT/aduana.
        </Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Field(props: {
  label: string; placeholder: string; value: string; onChange: (v: string) => void;
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{props.label}</Text>
      <TextInput
        style={styles.fieldInput}
        value={props.value}
        onChangeText={props.onChange}
        placeholder={props.placeholder}
        placeholderTextColor="#8A8A8E"
        maxLength={200}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: '#fff' },
  content: { paddingHorizontal: 20 },
  step: { fontSize: 11, letterSpacing: 1.2, color: '#6B7280', fontWeight: '700' },
  title: { fontSize: 26, fontWeight: '800', color: '#111827', marginTop: 6 },
  subtitle: { fontSize: 14, color: '#6B7280', marginTop: 6, lineHeight: 20 },
  photoRow: { flexDirection: 'row', gap: 12, marginTop: 20, alignItems: 'center' },
  photo: { width: 84, height: 84, borderRadius: 12, backgroundColor: '#E5E7EB' },
  photoMeta: { flex: 1 },
  photoLabel: { fontSize: 11, fontWeight: '700', color: '#6B7280', letterSpacing: 0.6 },
  photoText: { fontSize: 14, color: '#111827', marginTop: 4 },
  confidenceSmall: { fontSize: 12, color: '#6B7280', marginTop: 4 },
  warningBox: { backgroundColor: '#FFF7ED', borderRadius: 12, padding: 14, marginTop: 16 },
  warningTitle: { fontWeight: '700', color: '#9A3412', fontSize: 14 },
  warningText: { color: '#9A3412', fontSize: 13, marginTop: 4, lineHeight: 18 },
  secondaryButton: {
    alignSelf: 'flex-start', marginTop: 10, backgroundColor: '#fff',
    borderWidth: 1, borderColor: '#F97316', borderRadius: 10,
    paddingHorizontal: 14, paddingVertical: 9,
  },
  secondaryButtonText: { color: '#9A3412', fontWeight: '700', fontSize: 13 },
  label: { fontSize: 13, fontWeight: '700', color: '#374151', marginTop: 22, marginBottom: 8 },
  input: {
    minHeight: 132, borderWidth: 1, borderColor: '#D1D5DB', borderRadius: 12,
    padding: 14, fontSize: 15, color: '#111827', lineHeight: 21,
  },
  helper: { fontSize: 12, color: '#6B7280', marginTop: 6 },
  contextToggle: { marginTop: 18, paddingVertical: 6 },
  contextToggleText: { color: '#1D4ED8', fontWeight: '700', fontSize: 14 },
  contextBox: { marginTop: 6, gap: 12 },
  row: { flexDirection: 'row', gap: 12 },
  field: { flex: 1 },
  fieldLabel: { fontSize: 12, fontWeight: '600', color: '#4B5563', marginBottom: 4 },
  fieldInput: {
    borderWidth: 1, borderColor: '#D1D5DB', borderRadius: 10,
    paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, color: '#111827',
  },
  error: { color: '#B91C1C', fontSize: 13, marginTop: 14 },
  primaryButton: {
    backgroundColor: '#111827', borderRadius: 14, paddingVertical: 16,
    alignItems: 'center', marginTop: 22,
  },
  disabled: { opacity: 0.4 },
  primaryButtonText: { color: '#fff', fontWeight: '800', fontSize: 16 },
  disclaimer: { fontSize: 11, color: '#9CA3AF', textAlign: 'center', marginTop: 14 },
});
