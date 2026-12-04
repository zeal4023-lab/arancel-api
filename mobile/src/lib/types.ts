export interface VisionAttributes {
  materia_constitutiva?: string | null;
  funcion_principal?: string | null;
  estado?: string;
  presentacion?: string | null;
  partes_incluidas?: string[];
  texto_visible?: string | null;
}

export interface VisionResult {
  es_identificable: boolean;
  objeto: string;
  categoria: string;
  descripcion: string;
  atributos: VisionAttributes;
  /** Aditivo (VISION_ATRIBUTOS_V2): datos pensados para buscar precios. */
  atributos_precio?: Record<string, string | null> | null;
  nivel_confianza: number;
  motivo_baja_confianza?: string | null;
}

export interface Alternative {
  codigo: string;
  descripcion: string;
  nivel: string;
  av: string | null;
  confianza: number;
  motivo: string;
  es_residual: boolean;
}

export interface ClassificationResponse {
  resultado: {
    codigo: string;
    descripcion: string;
    nivel: string;
    av: string | null;
  };
  confianza: number;
  nivel_confianza: 'alta' | 'media' | 'baja';
  explicacion: string;
  regla_interpretacion: string;
  alternativas: Alternative[];
  informacion_faltante: string[];
  advertencia: string | null;
  descripcion_fusionada: string;
  trazabilidad: Record<string, unknown>;
}

export interface ProductContext {
  uso_previsto: string;
  origen: string;
  destino: string;
  cantidad_peso: string;
}

export const EMPTY_CONTEXT: ProductContext = {
  uso_previsto: '',
  origen: '',
  destino: '',
  cantidad_peso: '',
};

export type Phase =
  | 'capturing'   // cámara activa
  | 'describing'  // subiendo foto / visión
  | 'review'      // descripción editable + contexto
  | 'classifying'
  | 'result'
  | 'error';

// Nueva fase de valuación (paso a paso: fotos → OCR → búsqueda → resultado)
export type ValuationPhase =
  | 'idle'                // esperando fotos
  | 'etiqueta'          // procesando OCR de etiqueta
  | 'producto'          // procesando modelo visual
  | 'buscando'          // consultando mercados extranjeros
  | 'resultado'         // resultado listo
  | 'error';            // fallo controlado

export interface ValuationInput {
  codigo: string;
  descripcion?: string;
  /** Origen de la mercancía (código ISO de país). */
  origen?: string;
  cantidad?: number;
  precio_unitario?: number;
  moneda?: 'USD' | 'PEN';
  condicion?: string;
  flete?: number;
  seguro?: number;
  otros?: number;
  tipo_cambio?: number;
  /** Marca extraída de la foto de la etiqueta OCR. */
  marca?: string;
  /** Modelo extraído de la foto de la etiqueta OCR. */
  modelo?: string;
  /** Código de barras extraído de la foto de la etiqueta OCR (opcional). */
  codigo_barras?: string;
  /** Categoría desde el modelo visual del producto (ej. "ventilador", "lámpara"). */
  categoria?: string;
  /** Atributos adicionales desde el modelo visual (material, color, etc.). */
  atributos?: Record<string, string>;
}

export interface ValuationTotals {
  cantidad: number;
  valor: number;
  flete: number;
  seguro: number;
  otros_ajustes: number;
  cif: number;
}

export interface ValuationTaxes {
  av_pct: number;
  base_igv: number;
  ad_valorem: number;
  igv: number;
  ipm: number;
  total: number;
  tasa_igv: number;
  tasa_ipm: number;
  incluye: string[];
  no_incluye: string[];
}

export interface PreferenceInfo {
  origen: string | null;
  acuerdo: string | null;
  puede_aplicar: boolean;
  ad_valorem_general: number;
  nota: string;
}

export interface ValuationResponse {
  ok: boolean;
  api_version: string;
  codigo: string;
  descripcion: string;
  metodo: {
    numero: number;
    nombre: string;
    estado?: string;
    grado: string;
    base_legal: string;
  };
  moneda_base: string;
  condicion: string;
  tipo_cambio: {
    usd_pen: number | null;
    fecha: string | null;
    fuente: string;
    stale: boolean;
    aviso: string | null;
  };
  total: ValuationTotals;
  tributos: ValuationTaxes;
  preferencia_arancelaria: PreferenceInfo;
  supuestos: string[];
  avisos: string[];
  aviso_legal: string;
}

export interface ValuationCapabilities {
  enabled: boolean;
  disponible: boolean;
  api_version: string;
  endpoint: string;
  metodos_implementados: number[];
}

// --- Método 4: valor deductivo -------------------------------------------

export interface DeductiveInput {
  codigo: string;
  descripcion?: string;
  origen?: string;
  cantidad: number;
  precio_venta_unitario: number;
  moneda: 'USD' | 'PEN';
  incluye_igv: boolean;
  margen_pct: number;
  gastos_internos: number;
  precio_declarado_unitario?: number;
  /** Opcional: PEN por USD. Si falta, se usa el tipo de cambio de mercado. */
  tipo_cambio?: number;
}

export interface TipoCambioInfo {
  usd_pen: number | null;
  fecha: string | null;
  fuente: string;
  stale: boolean;
  aviso: string | null;
}

export interface RangeSummary {
  min: number;
  mediana: number;
  max: number;
  muestras: number;
  descartados?: number;
}

export interface DeductiveResponse {
  ok: boolean;
  api_version: string;
  codigo: string;
  descripcion: string;
  metodo: { numero: number; nombre: string; grado: string; base_legal: string };
  tipo_cambio: TipoCambioInfo;
  valor_deducido: { unitario_usd: number; total_usd: number };
  cadena: Array<{ paso: number; concepto: string; valor: number; moneda: string; nota?: string }>;
  equivalente: ValuationResponse;
  comparacion: {
    precio_declarado_unitario_usd: number;
    valor_deducido_unitario_usd: number;
    ratio_pct: number;
    muy_por_debajo: boolean;
    muy_por_encima: boolean;
  } | null;
  preferencia_arancelaria: PreferenceInfo;
  avisos: string[];
  aviso_legal: string;
}

// --- Precios de referencia (búsqueda web) --------------------------------

export type Market = 'PE' | 'US' | 'CN';

export interface ReferenceInput {
  consulta: string;
  mercado: Market;
  codigo?: string;
  precio_declarado_unitario?: number;
  /** Alta precisión: añade 1 búsqueda de Google Lens con la foto. */
  precision?: 'rapida' | 'alta';
  /** Foto del producto en base64 (solo con precision='alta'). */
  imagen_base64?: string;
}

/** Coincidencia de Google Lens cruzada con la búsqueda web. */
export interface LensCoincidencia {
  titulo: string;
  fuente: string;
  url?: string;
  precio: number | null;
  moneda: 'USD' | 'PEN';
  /** 1 producto · 2 tienda · 3 solo Lens */
  nivel: number;
  confianza: 'alta' | 'media' | 'baja';
}

export interface ReferenceResponse {
  ok: boolean;
  referencial: true;
  mercado: Market;
  consulta: string;
  consulta_enviada: string;
  rango: RangeSummary | null;
  moneda: 'PEN' | 'USD' | null;
  rangos: { PEN: RangeSummary | null; USD: RangeSummary | null };
  fuentes: string[];
  resultados_ignorados: number;
  cupo?: { usadas: number; limite: number; restantes: number };
  precision?: 'rapida' | 'alta';
  lens?: {
    usado: boolean;
    motivo: string | null;
    coincidencias: number;
    productos: LensCoincidencia[];
    rango: RangeSummary | null;
  } | null;
  cupo_lens?: { usadas: number; limite: number; restantes: number };
  comparacion?: {
    precio_declarado_usd: number;
    precio_mercado_us_usd: number;
    ratio_pct: number;
    nota: string;
  } | null;
  aviso: string;
}
