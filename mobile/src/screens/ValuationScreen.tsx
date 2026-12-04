import React, { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, Image, Linking, Pressable, ScrollView,
  StyleSheet, Text, View,
} from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as ImageManipulator from 'expo-image-manipulator';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatCode, formatMoney } from '../lib/api';
import type { ClassificationResponse, Market, VisionResult } from '../lib/types';
import type { ModoValoracion, ValuationState } from '../lib/useValuation';

interface Props {
  classification: ClassificationResponse;
  state: ValuationState;
  originHint?: string;
  vision?: VisionResult | null;
  descripcionUsuario?: string;
}

type Captura = 'etiqueta' | 'producto';

const MAX_UPLOAD_WIDTH = 1280;

export function ValuationScreen(props: Props) {
  const { state } = props;
  const [modo, setModo] = useState<ModoValoracion>('producto');
  const [captura, setCaptura] = useState<Captura | null>(null);
  const [revision, setRevision] = useState<{ tipo: Captura; uri: string } | null>(null);
  const [fotoEtiqueta, setFotoEtiqueta] = useState<string | undefined>();
  const [fotoProducto, setFotoProducto] = useState<string | undefined>();

  const empezar = useCallback((elegido: ModoValoracion) => {
    setModo(elegido);
    setFotoEtiqueta(undefined);
    setFotoProducto(undefined);
    setRevision(null);
    setCaptura(elegido === 'producto' ? 'producto' : 'etiqueta');
  }, []);

  const alCapturar = useCallback((uri: string) => {
    if (!captura) return;
    if (captura === 'etiqueta') setFotoEtiqueta(uri);
    else setFotoProducto(uri);
    setRevision({ tipo: captura, uri });
    setCaptura(null);
  }, [captura]);

  const usarFoto = useCallback(() => {
    if (!revision) return;
    const etiqueta = revision.tipo === 'etiqueta' ? revision.uri : fotoEtiqueta;
    const producto = revision.tipo === 'producto' ? revision.uri : fotoProducto;

    // Con "ambas", después de la etiqueta toca la foto del producto.
    if (modo === 'ambas' && revision.tipo === 'etiqueta') {
      setRevision(null);
      setCaptura('producto');
      return;
    }
    setRevision(null);
    state.procesar(etiqueta, producto, modo);
  }, [fotoEtiqueta, fotoProducto, modo, revision, state]);

  const repetir = useCallback(() => {
    if (!revision) return;
    const tipo = revision.tipo;
    setRevision(null);
    setCaptura(tipo);
  }, [revision]);

  const volverAlMenu = useCallback(() => {
    setCaptura(null);
    setRevision(null);
    setFotoEtiqueta(undefined);
    setFotoProducto(undefined);
    state.reintentar();
  }, [state]);

  if (state.step === 'procesando') {
    return <Procesando codigo={props.classification.resultado.codigo} />;
  }

  if (state.step === 'error') {
    return (
      <PantallaError
        mensaje={state.error ?? 'No se pudo estimar el valor.'}
        onReintentar={volverAlMenu}
        onCerrar={state.close}
      />
    );
  }

  if (state.step === 'resultado') {
    return (
      <Resultado
        classification={props.classification}
        state={state}
        onNueva={volverAlMenu}
        onCerrar={state.close}
      />
    );
  }

  if (captura) {
    return (
      <CapturaFoto
        tipo={captura}
        onCaptured={alCapturar}
        onCancel={() => setCaptura(null)}
      />
    );
  }

  if (revision) {
    return (
      <ConfirmarFoto
        tipo={revision.tipo}
        uri={revision.uri}
        segunda={modo === 'ambas' && revision.tipo === 'etiqueta'}
        onUsar={usarFoto}
        onRepetir={repetir}
        onCancelar={() => {
          setRevision(null);
          setCaptura(null);
          setFotoEtiqueta(undefined);
          setFotoProducto(undefined);
        }}
      />
    );
  }

  return (
    <Menu
      codigo={props.classification.resultado.codigo}
      market={state.market}
      onMarket={state.setMarket}
      onElegir={empezar}
      onVolver={state.close}
    />
  );
}

// ---------------------------------------------------------------------------
// Paso 1: elegir qué fotos tomar
// ---------------------------------------------------------------------------

const MERCADOS: { valor: Market; titulo: string; detalle: string }[] = [
  { valor: 'CN', titulo: 'China · USD', detalle: 'AliExpress y Alibaba; precio de reventa en dólares.' },
  { valor: 'US', titulo: 'EE. UU. · USD', detalle: 'Amazon, eBay, Walmart; retail en dólares.' },
  { valor: 'PE', titulo: 'Perú · S/', detalle: 'Tiendas peruanas; precio con IGV incluido.' },
];

const ETIQUETA_MERCADO: Record<Market, string> = {
  CN: 'China · USD',
  US: 'EE. UU. · USD',
  PE: 'Perú · S/',
};

/** Confianza de cada coincidencia de Lens según su nivel de cruce. */
const ETIQUETA_NIVEL: Record<number, string> = {
  1: 'coincide el producto',
  2: 'misma tienda',
  3: 'similar',
};

function Menu({ codigo, market, onMarket, onElegir, onVolver }: {
  codigo: string;
  market: Market;
  onMarket: (mercado: Market) => void;
  onElegir: (modo: ModoValoracion) => void;
  onVolver: () => void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={{
        paddingTop: insets.top + 18,
        paddingBottom: insets.bottom + 28,
        paddingHorizontal: 20,
      }}
    >
      <Text style={styles.eyebrow}>VALORACIÓN ADUANERA</Text>
      <Text style={styles.code}>{formatCode(codigo)}</Text>

      <Text style={styles.help}>
        Toma una o dos fotos para estimar el valor en aduana:
      </Text>

      <Text style={styles.selectorLabel}>MERCADO DE REFERENCIA</Text>
      <View style={styles.marketRow}>
        {MERCADOS.map((m) => {
          const activo = market === m.valor;
          return (
            <Pressable
              key={m.valor}
              onPress={() => onMarket(m.valor)}
              accessibilityRole="button"
              accessibilityState={{ selected: activo }}
              style={[styles.marketChip, activo && styles.marketChipActive]}
            >
              <Text
                style={[styles.marketChipText, activo && styles.marketChipTextActive]}
              >
                {m.titulo}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <Text style={styles.marketHint}>
        {MERCADOS.find((m) => m.valor === market)?.detalle}
      </Text>

      <Pressable style={styles.card} onPress={() => onElegir('etiqueta')}>
        <Text style={styles.cardTitle}>Sólo foto de la etiqueta</Text>
        <Text style={styles.cardText}>
          La app lee marca, modelo y medidas de la etiqueta. Precio de
          referencia con datos limitados.
        </Text>
      </Pressable>

      <Pressable style={styles.card} onPress={() => onElegir('producto')}>
        <Text style={styles.cardTitle}>Sólo foto del producto</Text>
        <Text style={styles.cardText}>
          Identifica el producto y sus atributos para buscar precios
          parecidos en tiendas.
        </Text>
      </Pressable>

      <Pressable style={styles.card} onPress={() => onElegir('ambas')}>
        <Text style={styles.cardTitle}>Foto de la etiqueta y del producto</Text>
        <Text style={styles.cardText}>
          Combina el texto de la etiqueta con la imagen del producto para una
          búsqueda más precisa.
        </Text>
      </Pressable>

      <Pressable style={styles.secondaryButton} onPress={onVolver}>
        <Text style={styles.secondaryText}>Volver al código</Text>
      </Pressable>
    </ScrollView>
  );
}

// ---------------------------------------------------------------------------
// Paso 2: cámara
// ---------------------------------------------------------------------------

function CapturaFoto({ tipo, onCaptured, onCancel }: {
  tipo: Captura;
  onCaptured: (uri: string) => void;
  onCancel: () => void;
}) {
  const insets = useSafeAreaInsets();
  const camera = useRef<CameraView>(null);
  const [permission, requestPermission] = useCameraPermissions();
  const [taking, setTaking] = useState(false);

  const pedirPermiso = useCallback(async () => {
    const r = await requestPermission();
    if (!r.granted && !r.canAskAgain) await Linking.openSettings();
  }, [requestPermission]);

  const tomarFoto = useCallback(async () => {
    if (!camera.current || taking) return;
    setTaking(true);
    try {
      const photo = await camera.current.takePictureAsync({
        quality: 0.9,
        skipProcessing: false,
        exif: false,
      });
      if (!photo?.uri) throw new Error('La cámara no devolvió una imagen válida.');

      const actions: { resize: { width: number } }[] =
        photo.width && photo.width > MAX_UPLOAD_WIDTH
          ? [{ resize: { width: MAX_UPLOAD_WIDTH } }]
          : [];
      const out = await ImageManipulator.manipulateAsync(
        photo.uri,
        actions,
        { compress: 0.85, format: ImageManipulator.SaveFormat.JPEG },
      );
      const uri = out.uri.startsWith('file://') ? out.uri : `file://${out.uri}`;
      onCaptured(uri);
    } catch (e) {
      Alert.alert(
        'No se pudo capturar',
        e instanceof Error ? e.message : 'Inténtalo de nuevo.',
      );
    } finally {
      setTaking(false);
    }
  }, [onCaptured, taking]);

  const esEtiqueta = tipo === 'etiqueta';

  if (!permission) {
    return <View style={styles.cameraCenter}><ActivityIndicator color="#fff" /></View>;
  }
  if (!permission.granted) {
    return (
      <View style={styles.cameraCenter}>
        <Text style={styles.permissionTitle}>Necesitamos la cámara</Text>
        <Text style={styles.permissionText}>
          Para estimar el valor necesitamos fotografiar el producto.
        </Text>
        <Pressable style={styles.primaryButton} onPress={pedirPermiso}>
          <Text style={styles.primaryText}>Permitir cámara</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <CameraView ref={camera} style={StyleSheet.absoluteFill} facing="back" />

      <View style={[styles.topBar, { paddingTop: insets.top + 12 }]}>
        <Text style={styles.topTitle}>
          {esEtiqueta ? 'Foto de la etiqueta' : 'Foto del producto'}
        </Text>
        <Text style={styles.topSubtitle}>
          {esEtiqueta
            ? 'Que se lea bien la marca, el modelo y las medidas'
            : 'Producto completo, con buena luz y fondo simple'}
        </Text>
      </View>

      <View
        style={[
          styles.frame,
          esEtiqueta ? styles.frameEtiqueta : styles.frameProducto,
        ]}
        pointerEvents="none"
      />

      <View style={[styles.bottomBar, { paddingBottom: insets.bottom + 20 }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Tomar foto"
          style={[styles.shutter, taking && styles.shutterDisabled]}
          onPress={tomarFoto}
          disabled={taking}
        >
          {taking ? <ActivityIndicator color="#111" /> : <View style={styles.shutterInner} />}
        </Pressable>
        <Pressable onPress={onCancel} hitSlop={10}>
          <Text style={styles.cancelText}>Cancelar</Text>
        </Pressable>
      </View>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Paso 3: confirmar la foto
// ---------------------------------------------------------------------------

function ConfirmarFoto({ tipo, uri, segunda, onUsar, onRepetir, onCancelar }: {
  tipo: Captura;
  uri: string;
  segunda: boolean;
  onUsar: () => void;
  onRepetir: () => void;
  onCancelar: () => void;
}) {
  const insets = useSafeAreaInsets();
  const esEtiqueta = tipo === 'etiqueta';
  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={{
        paddingTop: insets.top + 18,
        paddingBottom: insets.bottom + 28,
        paddingHorizontal: 20,
      }}
    >
      <Text style={styles.eyebrow}>
        {esEtiqueta ? 'FOTO DE LA ETIQUETA' : 'FOTO DEL PRODUCTO'}
      </Text>
      <Text style={styles.title}>
        {esEtiqueta ? 'Revisa que el texto se lea' : 'Revisa que se vea el producto'}
      </Text>

      <Image source={{ uri }} style={styles.preview} resizeMode="cover" />

      <Pressable style={styles.primaryButton} onPress={onUsar}>
        <Text style={styles.primaryText}>
          {segunda ? 'Continuar con la foto del producto' : 'Usar esta foto'}
        </Text>
      </Pressable>

      <Pressable style={styles.secondaryButton} onPress={onRepetir}>
        <Text style={styles.secondaryText}>Repetir la foto</Text>
      </Pressable>

      <Pressable style={styles.secondaryButton} onPress={onCancelar}>
        <Text style={styles.secondaryText}>Elegir otro modo</Text>
      </Pressable>
    </ScrollView>
  );
}

// ---------------------------------------------------------------------------
// Paso 4: procesando
// ---------------------------------------------------------------------------

function Procesando({ codigo }: { codigo: string }) {
  return (
    <View style={styles.center}>
      <ActivityIndicator size="large" color="#111827" />
      <Text style={styles.centerTitle}>Buscando precios de referencia…</Text>
      <Text style={styles.centerText}>{formatCode(codigo)}</Text>
      <Text style={styles.centerHint}>
        Se analizan las fotos y se consultan tiendas. Puede tardar unos segundos.
      </Text>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Paso 5: resultado
// ---------------------------------------------------------------------------

function Resultado({ classification, state, onNueva, onCerrar }: {
  classification: ClassificationResponse;
  state: ValuationState;
  onNueva: () => void;
  onCerrar: () => void;
}) {
  const insets = useSafeAreaInsets();
  const ref = state.reference;
  const rango = ref?.rango ?? null;
  const moneda = ref?.moneda ?? 'PEN';
  const fuentes = (ref?.fuentes ?? []).slice(0, 4);

  const etiquetasModo: Record<ModoValoracion, string> = {
    etiqueta: 'Sólo etiqueta',
    producto: 'Sólo producto',
    ambas: 'Etiqueta + producto',
  };

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={{
        paddingTop: insets.top + 18,
        paddingBottom: insets.bottom + 28,
        paddingHorizontal: 20,
      }}
    >
      <Text style={styles.eyebrow}>RESULTADO DE VALORACIÓN</Text>
      <Text style={styles.code}>{formatCode(classification.resultado.codigo)}</Text>
      <Text style={styles.subtitle} numberOfLines={3}>
        {classification.resultado.descripcion}
      </Text>

      <View style={styles.chipRow}>
        <View style={[styles.chip, styles.chipInline]}>
          <Text style={styles.chipText}>{etiquetasModo[state.modo]}</Text>
        </View>
        <View style={[styles.chip, styles.chipInline, styles.chipAlt]}>
          <Text style={[styles.chipText, styles.chipAltText]}>
            {ETIQUETA_MERCADO[state.market]}
          </Text>
        </View>
      </View>

      {rango ? (
        <View style={styles.rangeBox}>
          <Text style={styles.rangeLabel}>Precio de referencia</Text>
          <Text style={styles.rangeValue}>{formatMoney(rango.mediana, moneda)}</Text>
          <Text style={styles.rangeHint}>
            {formatMoney(rango.min, moneda)} — {formatMoney(rango.max, moneda)}
            {'  ·  '}
            {rango.muestras} precios
          </Text>
        </View>
      ) : (
        <View style={[styles.rangeBox, styles.rangeEmpty]}>
          <Text style={styles.rangeLabel}>Sin precios de referencia</Text>
          <Text style={styles.rangeHint}>
            No se encontraron tiendas comparables para esta búsqueda. Puedes
            repetir con otra foto o con el producto más encuadrado.
          </Text>
        </View>
      )}

      {state.consulta ? (
        <View style={styles.infoBox}>
          <Text style={styles.infoTitle}>Búsqueda usada</Text>
          <Text style={styles.infoText}>{state.consulta}</Text>
        </View>
      ) : null}

      {fuentes.length > 0 ? (
        <View style={styles.infoBox}>
          <Text style={styles.infoTitle}>Fuentes</Text>
          <Text style={styles.infoText}>{fuentes.join(' · ')}</Text>
        </View>
      ) : null}

      {ref?.lens?.productos?.length ? (
        <View style={styles.infoBox}>
          <Text style={styles.infoTitle}>Alta precisión · Google Lens</Text>
          {ref.lens.productos.slice(0, 3).map((p, i) => {
            const fila = (
              <Text style={[styles.infoText, p.url ? styles.lensLink : null]}>
                {p.precio != null ? formatMoney(p.precio, p.moneda) : 'sin precio'}
                {'  ·  '}{p.fuente}
                {'  ·  '}{ETIQUETA_NIVEL[p.nivel] ?? 'similar'}
                {p.url ? '  ↗' : ''}
              </Text>
            );
            if (!p.url) return <View key={i}>{fila}</View>;
            return (
              <Pressable
                key={i}
                onPress={() =>
                  Linking.openURL(p.url!).catch(() =>
                    Alert.alert('No se pudo abrir el enlace', String(p.url)),
                  )
                }
                accessibilityRole="link"
              >
                {fila}
              </Pressable>
            );
          })}
          <Text style={styles.lensHint}>
            Toca una coincidencia para verificar el precio en la tienda.
          </Text>
        </View>
      ) : null}

      {state.lensError ? (
        <View style={[styles.infoBox, styles.lensErrorBox]}>
          <Text style={styles.infoTitle}>No se pudo buscar con la foto</Text>
          <Text style={styles.infoText}>{state.lensError}</Text>
        </View>
      ) : null}

      {state.fotoProducto && ref?.precision !== 'alta' ? (
        <View>
          <Pressable
            style={[styles.primaryButton, state.lensOcupado && { opacity: 0.6 }]}
            onPress={state.altaPrecision}
            disabled={state.lensOcupado}
            accessibilityRole="button"
          >
            {state.lensOcupado ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={styles.primaryText}>Buscar con foto · alta precisión</Text>
            )}
          </Pressable>
          <Text style={styles.lensHint}>
            Reenvía la foto del producto a Google Lens y cruza los resultados
            con la web. Gasta 1 búsqueda de un cupo aparte
            {ref?.cupo_lens ? ` (${ref.cupo_lens.restantes} restantes)` : ''}.
          </Text>
        </View>
      ) : null}

      <Pressable style={styles.primaryButton} onPress={onNueva}>
        <Text style={styles.primaryText}>Nueva valoración</Text>
      </Pressable>

      <Pressable style={styles.secondaryButton} onPress={onCerrar}>
        <Text style={styles.secondaryText}>Volver al código</Text>
      </Pressable>

      <Text style={styles.disclaimer}>
        {ref?.aviso
          ?? 'Precio referencial de tiendas. No es valor en aduana ni reemplaza la determinación de SUNAT.'}
      </Text>
    </ScrollView>
  );
}

// ---------------------------------------------------------------------------
// Error
// ---------------------------------------------------------------------------

function PantallaError({ mensaje, onReintentar, onCerrar }: {
  mensaje: string;
  onReintentar: () => void;
  onCerrar: () => void;
}) {
  return (
    <View style={styles.center}>
      <Text style={styles.centerTitle}>No se pudo valorar</Text>
      <Text style={styles.centerText}>{mensaje}</Text>
      <Pressable style={styles.primaryButton} onPress={onReintentar}>
        <Text style={styles.primaryText}>Intentar de nuevo</Text>
      </Pressable>
      <Pressable style={styles.secondaryButton} onPress={onCerrar}>
        <Text style={styles.secondaryText}>Volver al código</Text>
      </Pressable>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Estilos
// ---------------------------------------------------------------------------

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#fff' },
  eyebrow: { fontSize: 11, letterSpacing: 1.2, color: '#6B7280', fontWeight: '700' },
  code: { fontSize: 26, fontWeight: '800', color: '#111827', marginTop: 10 },
  title: { fontSize: 19, fontWeight: '800', color: '#111827', marginTop: 8 },
  subtitle: { fontSize: 13, color: '#6B7280', marginTop: 4, lineHeight: 18 },
  help: { fontSize: 13, color: '#4B5563', lineHeight: 19, marginTop: 16 },

  card: {
    borderWidth: 1, borderColor: '#E5E7EB', borderRadius: 16,
    padding: 18, marginTop: 16,
  },
  cardTitle: { fontSize: 17, fontWeight: '800', color: '#111827' },
  cardText: { fontSize: 13, color: '#4B5563', lineHeight: 19, marginTop: 6 },

  secondaryButton: { paddingVertical: 14, alignItems: 'center', marginTop: 4 },
  secondaryText: { color: '#111827', fontWeight: '800' },
  primaryButton: {
    backgroundColor: '#111827', borderRadius: 14, paddingVertical: 16,
    alignItems: 'center', marginTop: 20,
  },
  primaryText: { color: '#fff', fontWeight: '800', fontSize: 15 },

  preview: {
    width: '100%', height: 300, borderRadius: 16, marginTop: 16,
    backgroundColor: '#F3F4F6',
  },

  chip: {
    alignSelf: 'flex-start', backgroundColor: '#EEF2FF', borderRadius: 999,
    paddingHorizontal: 12, paddingVertical: 6, marginTop: 14,
  },
  chipRow: { flexDirection: 'row', gap: 8, marginTop: 14 },
  chipInline: { marginTop: 0 },
  chipAlt: { backgroundColor: '#ECFDF5' },
  chipAltText: { color: '#065F46' },
  chipText: { color: '#3730A3', fontWeight: '800', fontSize: 12 },
  lensHint: {
    fontSize: 11.5, color: '#6B7280', marginTop: 6, lineHeight: 16,
    textAlign: 'center',
  },
  lensErrorBox: { backgroundColor: '#FEF2F2' },
  lensLink: { color: '#2563EB' },
  selectorLabel: {
    fontSize: 11, fontWeight: '800', color: '#6B7280', letterSpacing: 1, marginTop: 18,
  },
  marketRow: { flexDirection: 'row', gap: 8, marginTop: 8 },
  marketChip: {
    flex: 1, borderWidth: 1, borderColor: '#E5E7EB', borderRadius: 12,
    paddingVertical: 10, paddingHorizontal: 4, alignItems: 'center',
  },
  marketChipActive: { backgroundColor: '#111827', borderColor: '#111827' },
  marketChipText: { color: '#111827', fontWeight: '800', fontSize: 12 },
  marketChipTextActive: { color: '#FFFFFF' },
  marketHint: { fontSize: 11.5, color: '#6B7280', marginTop: 6, lineHeight: 16 },

  rangeBox: { backgroundColor: '#F0FDF4', borderRadius: 14, padding: 16, marginTop: 16 },
  rangeEmpty: { backgroundColor: '#F9FAFB' },
  rangeLabel: { fontSize: 12, fontWeight: '800', color: '#166534', letterSpacing: 0.6 },
  rangeValue: { fontSize: 30, fontWeight: '800', color: '#14532D', marginTop: 6 },
  rangeHint: { fontSize: 12.5, color: '#4B5563', marginTop: 6, lineHeight: 18 },

  infoBox: { backgroundColor: '#F9FAFB', borderRadius: 12, padding: 14, marginTop: 12 },
  infoTitle: { fontSize: 12, fontWeight: '800', color: '#374151' },
  infoText: { fontSize: 12.5, color: '#6B7280', marginTop: 4, lineHeight: 18 },

  center: {
    flex: 1, alignItems: 'center', justifyContent: 'center',
    backgroundColor: '#fff', paddingHorizontal: 32,
  },
  centerTitle: { fontSize: 19, fontWeight: '800', color: '#111827', marginTop: 18, textAlign: 'center' },
  centerText: { fontSize: 14, color: '#6B7280', marginTop: 8, textAlign: 'center', lineHeight: 20 },
  centerHint: { fontSize: 12, color: '#9CA3AF', marginTop: 12, textAlign: 'center', lineHeight: 17 },

  container: { flex: 1, backgroundColor: '#000' },
  cameraCenter: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#000', padding: 24 },
  permissionTitle: { color: '#fff', fontSize: 20, fontWeight: '700', marginBottom: 8 },
  permissionText: { color: '#bbb', fontSize: 15, textAlign: 'center', marginBottom: 20 },

  topBar: { position: 'absolute', top: 0, left: 0, right: 0, paddingHorizontal: 20 },
  topTitle: { color: '#fff', fontSize: 22, fontWeight: '700' },
  topSubtitle: { color: 'rgba(255,255,255,0.75)', fontSize: 13, marginTop: 4 },

  frame: {
    position: 'absolute', alignSelf: 'center',
    borderWidth: 2, borderColor: 'rgba(255,255,255,0.9)', borderRadius: 18,
  },
  frameEtiqueta: { width: '84%', height: '32%', top: '26%' },
  frameProducto: { width: '84%', height: '48%', top: '22%' },

  bottomBar: { position: 'absolute', bottom: 0, left: 0, right: 0, alignItems: 'center', gap: 12 },
  shutter: {
    width: 76, height: 76, borderRadius: 38, backgroundColor: '#fff',
    alignItems: 'center', justifyContent: 'center',
    borderWidth: 4, borderColor: 'rgba(255,255,255,0.45)',
  },
  shutterDisabled: { opacity: 0.5 },
  shutterInner: { width: 56, height: 56, borderRadius: 28, backgroundColor: '#fff' },
  cancelText: { color: 'rgba(255,255,255,0.8)', fontSize: 14, fontWeight: '700' },

  disclaimer: {
    fontSize: 11, color: '#9CA3AF', textAlign: 'center', marginTop: 18,
    lineHeight: 16,
  },
});
