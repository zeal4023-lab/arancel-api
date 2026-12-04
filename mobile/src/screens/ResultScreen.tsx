import React, { useState } from 'react';
import {
  Alert, Pressable, ScrollView, StyleSheet, Text, View,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ConfidenceBadge } from '../components/ConfidenceBadge';
import { formatCode } from '../lib/api';
import type { ClassificationResponse } from '../lib/types';

interface Props {
  result: ClassificationResponse;
  onNewSearch: () => void;
  /** Solo se muestra si /healthz declara la valoración disponible. */
  valuationEnabled?: boolean;
  onCalculateValue?: () => void;
}

export function ResultScreen({
  result, onNewSearch, valuationEnabled, onCalculateValue,
}: Props) {
  const insets = useSafeAreaInsets();
  const [showDetails, setShowDetails] = useState(false);
  const [copied, setCopied] = useState(false);

  const { resultado } = result;
  const code = formatCode(resultado.codigo);

  const copyCode = async () => {
    await Clipboard.setStringAsync(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
    Alert.alert('Código copiado', code);
  };

  const av = resultado.av;
  const avLabel = av === null || av === undefined
    ? 'No aplica en este nivel'
    : Number(av) === 0 ? '0% (libre)' : `${Number(av)}%`;

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={{
        paddingTop: insets.top + 20,
        paddingBottom: insets.bottom + 28,
        paddingHorizontal: 20,
      }}
    >
      <Text style={styles.eyebrow}>RESULTADO DE CLASIFICACIÓN</Text>

      <ConfidenceBadge level={result.nivel_confianza} value={result.confianza} />

      <Text style={styles.code} selectable>{code}</Text>

      <Text style={styles.official}>{resultado.descripcion}</Text>

      <View style={styles.metaRow}>
        <View style={styles.metaChip}>
          <Text style={styles.metaLabel}>Nivel</Text>
          <Text style={styles.metaValue}>{formatLevel(resultado.nivel)}</Text>
        </View>
        <View style={styles.metaChip}>
          <Text style={styles.metaLabel}>Arancel (av)</Text>
          <Text style={styles.metaValue}>{avLabel}</Text>
        </View>
        <View style={styles.metaChip}>
          <Text style={styles.metaLabel}>Regla</Text>
          <Text style={styles.metaValue}>{result.regla_interpretacion}</Text>
        </View>
      </View>

      {result.advertencia ? (
        <View style={styles.warningBox}>
          <Text style={styles.warningTitle}>Revisar</Text>
          <Text style={styles.warningText}>{result.advertencia}</Text>
        </View>
      ) : null}

      <View style={styles.explanationBox}>
        <Text style={styles.sectionLabel}>POR QUÉ</Text>
        <Text style={styles.explanation}>{result.explicacion}</Text>
      </View>

      {result.informacion_faltante.length > 0 ? (
        <View style={styles.missingBox}>
          <Text style={styles.sectionLabel}>DATOS QUE CAMBIARÍAN LA RESPUESTA</Text>
          {result.informacion_faltante.map((item, i) => (
            <Text key={`${i}-${item}`} style={styles.missingItem}>• {item}</Text>
          ))}
        </View>
      ) : null}

      <Text style={[styles.sectionLabel, styles.altsTitle]}>ALTERNATIVAS</Text>
      {result.alternativas.map((alt) => (
        <Pressable
          key={alt.codigo}
          style={styles.altRow}
          onPress={() => Clipboard.setStringAsync(formatCode(alt.codigo))}
        >
          <View style={styles.altHeader}>
            <Text style={styles.altCode}>{formatCode(alt.codigo)}</Text>
            <Text style={styles.altConfidence}>{alt.confianza}%</Text>
          </View>
          <Text style={styles.altDescription} numberOfLines={2}>{alt.descripcion}</Text>
          {alt.motivo ? <Text style={styles.altReason}>{alt.motivo}</Text> : null}
          {alt.es_residual ? <Text style={styles.residual}>Código residual ("los demás")</Text> : null}
        </Pressable>
      ))}

      <Pressable style={styles.detailsToggle} onPress={() => setShowDetails((v) => !v)}>
        <Text style={styles.detailsToggleText}>
          {showDetails ? '− Ocultar ficha técnica' : '+ Ver ficha técnica y candidatos'}
        </Text>
      </Pressable>

      {showDetails ? (
        <View style={styles.detailsBox}>
          <Text style={styles.detailsLabel}>Descripción fusionada usada</Text>
          <Text style={styles.detailsText}>{result.descripcion_fusionada}</Text>
          <Text style={[styles.detailsLabel, { marginTop: 12 }]}>Trazabilidad</Text>
          <Text style={styles.detailsText}>
            {describeTrace(result.trazabilidad)}
          </Text>
        </View>
      ) : null}

      {valuationEnabled && onCalculateValue ? (
        <Pressable style={styles.valuationButton} onPress={onCalculateValue}>
          <Text style={styles.valuationText}>Calcular valor y tributos</Text>
          <Text style={styles.valuationHint}>
            Estimación referencial de CIF, ad valorem, IGV e IPM
          </Text>
        </Pressable>
      ) : null}

      <View style={styles.actions}>
        <Pressable style={[styles.button, styles.primary]} onPress={copyCode}>
          <Text style={styles.primaryText}>{copied ? '¡Copiado!' : 'Copiar código'}</Text>
        </Pressable>
        <Pressable style={[styles.button, styles.secondary]} onPress={onNewSearch}>
          <Text style={styles.secondaryText}>Nueva búsqueda</Text>
        </Pressable>
      </View>

      <Text style={styles.disclaimer}>
        Resultado asistido por IA y orientativo. La clasificación oficial corresponde a SUNAT.
        Verifica la vigencia del arancel y las notas legales aplicables.
      </Text>
    </ScrollView>
  );
}

function formatLevel(nivel: string): string {
  const map: Record<string, string> = {
    capitulo: 'Capítulo',
    partida: 'Partida',
    subpartida: 'Subpartida',
    subpartida_nacional: 'Subpartida nacional',
  };
  return map[nivel] ?? nivel;
}

function describeTrace(trace: Record<string, unknown>): string {
  const rank = trace.rank_recuperacion;
  const llm = trace.confianza_llm;
  const retrieval = trace.confianza_recuperacion;
  const discarded = trace.codigos_descartados as string[] | undefined;
  const parts = [
    rank ? `Posición en búsqueda: #${rank}` : null,
    typeof llm === 'number' ? `Confianza del modelo: ${llm}%` : null,
    typeof retrieval === 'number' ? `Evidencia de búsqueda: ${retrieval}` : null,
    discarded?.length ? `Códigos inválidos descartados: ${discarded.join(', ')}` : null,
  ].filter(Boolean);
  return parts.join(' · ');
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#fff' },
  eyebrow: { fontSize: 11, letterSpacing: 1.2, color: '#6B7280', fontWeight: '700', marginBottom: 12 },
  code: { fontSize: 40, fontWeight: '800', color: '#111827', letterSpacing: 0.5, marginTop: 14 },
  official: { fontSize: 15, color: '#374151', lineHeight: 22, marginTop: 8 },
  metaRow: { flexDirection: 'row', gap: 8, marginTop: 18, flexWrap: 'wrap' },
  metaChip: { backgroundColor: '#F3F4F6', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8, minWidth: 96 },
  metaLabel: { fontSize: 10, color: '#6B7280', fontWeight: '700', letterSpacing: 0.4 },
  metaValue: { fontSize: 13, color: '#111827', fontWeight: '700', marginTop: 2 },
  warningBox: { backgroundColor: '#FEF2F2', borderRadius: 12, padding: 14, marginTop: 16 },
  warningTitle: { color: '#991B1B', fontWeight: '800', fontSize: 13 },
  warningText: { color: '#991B1B', fontSize: 13, marginTop: 4, lineHeight: 18 },
  explanationBox: { backgroundColor: '#F8FAFC', borderRadius: 12, padding: 14, marginTop: 16 },
  sectionLabel: { fontSize: 10, fontWeight: '800', letterSpacing: 0.8, color: '#6B7280' },
  explanation: { fontSize: 14, color: '#1F2937', lineHeight: 21, marginTop: 6 },
  missingBox: { backgroundColor: '#FFFBEB', borderRadius: 12, padding: 14, marginTop: 14 },
  missingItem: { fontSize: 13, color: '#92400E', marginTop: 4, lineHeight: 18 },
  altsTitle: { marginTop: 26, marginBottom: 10 },
  altRow: { borderWidth: 1, borderColor: '#E5E7EB', borderRadius: 12, padding: 14, marginBottom: 10 },
  altHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  altCode: { fontSize: 17, fontWeight: '800', color: '#111827' },
  altConfidence: { fontSize: 12, fontWeight: '700', color: '#4B5563' },
  altDescription: { fontSize: 13, color: '#374151', marginTop: 4, lineHeight: 18 },
  altReason: { fontSize: 12, color: '#6B7280', marginTop: 4, fontStyle: 'italic' },
  residual: { fontSize: 11, color: '#B45309', marginTop: 4, fontWeight: '600' },
  detailsToggle: { paddingVertical: 12 },
  detailsToggleText: { color: '#1D4ED8', fontSize: 13, fontWeight: '700' },
  detailsBox: { backgroundColor: '#F9FAFB', borderRadius: 12, padding: 14 },
  detailsLabel: { fontSize: 10, fontWeight: '800', letterSpacing: 0.6, color: '#6B7280' },
  detailsText: { fontSize: 13, color: '#374151', lineHeight: 19, marginTop: 4 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 24 },
  button: { flex: 1, borderRadius: 14, paddingVertical: 15, alignItems: 'center' },
  primary: { backgroundColor: '#111827' },
  secondary: { backgroundColor: '#F3F4F6' },
  primaryText: { color: '#fff', fontWeight: '800', fontSize: 15 },
  secondaryText: { color: '#111827', fontWeight: '800', fontSize: 15 },
  valuationButton: {
    borderWidth: 1.5, borderColor: '#111827', borderRadius: 14,
    paddingVertical: 14, paddingHorizontal: 16, alignItems: 'center',
    marginTop: 22,
  },
  valuationText: { color: '#111827', fontWeight: '800', fontSize: 15 },
  valuationHint: { color: '#6B7280', fontSize: 11, marginTop: 3 },
  disclaimer: { fontSize: 11, color: '#9CA3AF', textAlign: 'center', marginTop: 18, lineHeight: 16 },
});
