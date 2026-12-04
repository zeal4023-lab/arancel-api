import type {
  DeductiveInput,
  DeductiveResponse,
  ReferenceInput,
  ReferenceResponse,
  ValuationCapabilities,
  ValuationInput,
  ValuationResponse,
  VisionResult,
} from './types';

const BASE_URL = process.env.EXPO_PUBLIC_API_URL
  ?? 'https://arancel-api-q3o9.onrender.com';

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('Tiempo de espera agotado')), ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Sube la foto YA RECORTADA y obtiene la descripción de visión. */
export async function describeImage(uri: string): Promise<VisionResult> {
  const form = new FormData();
  form.append('image', {
    uri,
    name: 'capture.jpg',
    type: 'image/jpeg',
  } as unknown as Blob);

  const res = await withTimeout(
    fetch(`${BASE_URL}/v1/describe`, { method: 'POST', body: form }),
    60_000,
  );
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`No se pudo analizar la imagen (${res.status}). ${detail}`);
  }
  return res.json();
}

export interface ClassifyPayload {
  descripcion_ia: string;
  descripcion_usuario?: string;
  contexto?: {
    uso_previsto?: string;
    origen?: string;
    destino?: string;
    cantidad_peso?: string;
  };
}

export async function classify(payload: ClassifyPayload): Promise<unknown> {
  const res = await withTimeout(
    fetch(`${BASE_URL}/v1/classify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
    90_000,
  );
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`No se pudo clasificar (${res.status}). ${detail}`);
  }
  return res.json();
}

export function formatCode(codigo: string): string {
  const digits = codigo.replace(/\D/g, '');
  if (digits.length === 10) {
    return `${digits.slice(0, 4)}.${digits.slice(4, 6)}.${digits.slice(6, 8)}.${digits.slice(8)}`;
  }
  return codigo;
}

// ---------------------------------------------------------------------------
// Valoración (F1)
// ---------------------------------------------------------------------------

export interface HealthInfo {
  status?: string;
  valuation?: boolean;
  valuation_info?: ValuationCapabilities;
}

/**
 * Consulta las capacidades del backend. Si falla, asume "sin valoración":
 * la app debe seguir funcionando igual que antes.
 */
export async function getHealth(): Promise<HealthInfo> {
  try {
    // Margen amplio: en el plan gratuito el servicio tarda en despertar.
    const res = await withTimeout(fetch(`${BASE_URL}/healthz`), 30_000);
    if (!res.ok) return {};
    return (await res.json()) as HealthInfo;
  } catch {
    return {};
  }
}

/** Calcula valor en aduana y tributos con el método 1. */
export async function calculateValuation(
  input: ValuationInput,
): Promise<ValuationResponse> {
  const payload = {
    api_version: '1.1',
    codigo: input.codigo,
    descripcion: input.descripcion,
    origen: input.origen || undefined,
    cantidad: input.cantidad,
    precio_unitario: input.precio_unitario,
    moneda: input.moneda,
    condicion: input.condicion,
    ajustes: {
      flete: input.flete,
      seguro: input.seguro,
      otros: input.otros,
    },
    tipo_cambio: input.tipo_cambio && input.tipo_cambio > 0 ? input.tipo_cambio : undefined,
  };

  const res = await withTimeout(
    fetch(`${BASE_URL}/v1/valuation/calculate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
    45_000,
  );

  if (!res.ok) {
    let mensaje = `No se pudo calcular el valor (${res.status}).`;
    try {
      const body = await res.json();
      const detalle = body?.error?.mensaje;
      if (typeof detalle === 'string' && detalle) mensaje = detalle;
    } catch {
      // respuesta sin JSON: se queda el mensaje genérico
    }
    throw new Error(mensaje);
  }

  return (await res.json()) as ValuationResponse;
}

/** Método 4: valor en aduana a partir del precio de venta en Perú. */
export async function calculateDeductive(
  input: DeductiveInput,
): Promise<DeductiveResponse> {
  const payload = {
    api_version: '1.1',
    codigo: input.codigo,
    descripcion: input.descripcion,
    origen: input.origen || undefined,
    cantidad: input.cantidad,
    precio_venta_unitario: input.precio_venta_unitario,
    moneda: input.moneda,
    incluye_igv: input.incluye_igv,
    margen_pct: input.margen_pct,
    gastos_internos: input.gastos_internos,
    precio_declarado_unitario: input.precio_declarado_unitario,
    tipo_cambio: input.tipo_cambio && input.tipo_cambio > 0 ? input.tipo_cambio : undefined,
  };

  const res = await withTimeout(
    fetch(`${BASE_URL}/v1/valuation/deductive`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
    60_000,
  );

  if (!res.ok) {
    throw new Error(await mensajeDeError(res, 'No se pudo estimar el valor'));
  }
  return (await res.json()) as DeductiveResponse;
}

/** Precios de referencia desde tiendas peruanas o de EE. UU. */
export async function searchReference(
  input: ReferenceInput,
): Promise<ReferenceResponse> {
  const payload = {
    api_version: '1.1',
    consulta: input.consulta,
    mercado: input.mercado,
    codigo: input.codigo,
    precio_declarado_unitario: input.precio_declarado_unitario,
    // Alta precisión (opt-in): la foto solo viaja si el usuario lo pide.
    precision: input.precision ?? 'rapida',
    imagen_base64: input.imagen_base64 || undefined,
  };

  // Con foto el backend hace 1 Lens + 2 Brave: margen amplio.
  const res = await withTimeout(
    fetch(`${BASE_URL}/v1/valuation/reference`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
    input.precision === 'alta' ? 90_000 : 60_000,
  );

  if (!res.ok) {
    throw new Error(await mensajeDeError(res, 'No se pudieron buscar precios'));
  }
  return (await res.json()) as ReferenceResponse;
}

async function mensajeDeError(res: Response, porDefecto: string): Promise<string> {
  let mensaje = `${porDefecto} (${res.status}).`;
  try {
    const body = await res.json();
    const detalle = body?.error?.mensaje;
    if (typeof detalle === 'string' && detalle) mensaje = detalle;
  } catch {
    // respuesta sin JSON: se queda el mensaje genérico
  }
  return mensaje;
}

/**
 * Formatea un importe con el estilo de las DAM peruanas: coma de miles y
 * punto decimal. Se hace a mano para no depender de Intl en Hermes.
 */
export function formatMoney(valor: number, moneda: 'USD' | 'PEN' = 'USD'): string {
  const simbolo = moneda === 'PEN' ? 'S/' : 'US$';
  const negativo = valor < 0;
  const [entera, decimal] = Math.abs(valor).toFixed(2).split('.');
  const conMiles = entera.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${negativo ? '-' : ''}${simbolo} ${conMiles}.${decimal}`;
}

/** Convierte lo que escribe el usuario ("1.110,50" o "1110.50") a número. */
export function parseAmount(raw: string): number {
  const limpio = raw.trim().replace(/\s/g, '');
  if (!limpio) return 0;
  // Si hay coma y punto, la coma es de miles (1,110.50); si solo hay coma,
  // se asume decimal (14,15).
  const normalizado = limpio.includes(',') && limpio.includes('.')
    ? limpio.replace(/,/g, '')
    : limpio.replace(',', '.');
  const n = Number(normalizado);
  return Number.isFinite(n) ? n : NaN;
}
