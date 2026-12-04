/**
 * Estado de la valoración con 1 o 2 fotos.
 *
 * Reutiliza los endpoints que ya están desplegados:
 *   - /v1/describe            → texto de la etiqueta y descripción del producto
 *   - /v1/valuation/reference → precios de referencia en tiendas
 *
 * Modos:
 *   etiqueta : solo foto de la etiqueta (se lee el texto visible)
 *   producto : solo foto del producto (descripción + atributos)
 *   ambas    : las dos fotos (el texto de la etiqueta manda en la búsqueda)
 *
 * `active` controla si la pantalla de valoración está encima del resultado.
 * La clasificación arancelaria (useClassifier) queda intacta por fuera.
 */

import { useCallback, useRef, useState } from 'react';
import * as ImageManipulator from 'expo-image-manipulator';
import * as FileSystem from 'expo-file-system/legacy';
import type { Market, ReferenceResponse, VisionResult } from './types';
import { construirConsultas } from './busqueda';
import { describeImage, searchReference } from './api';

export type ModoValoracion = 'etiqueta' | 'producto' | 'ambas';
export type PasoValoracion = 'idle' | 'procesando' | 'resultado' | 'error';

const MAX_CONSULTA = 160;

function limpiarTexto(texto: string | null | undefined): string {
  if (!texto) return '';
  return String(texto)
    .replace(/\s+/g, ' ')
    .replace(/^[\s,;:.\-]+|[\s,;:.\-]+$/g, '')
    .trim();
}

/** Palabras que no identifican el producto y solo ensucian la búsqueda. */
const GENERICOS = new Set([
  'etiqueta', 'etiquetas', 'label', 'producto', 'productos', 'objeto',
  'object', 'envase', 'empaque', 'packaging', 'caja', 'box', 'foto',
]);

function esGenerico(texto: string): boolean {
  const palabras = texto.toLowerCase().split(/\s+/).filter(Boolean);
  return palabras.length > 0 && palabras.every((p) => GENERICOS.has(p));
}

/** Une partes sin repetir palabras y sin genéricos, recortado a 90 caracteres. */
function unirPartes(partes: Array<string | null | undefined>): string {
  const salida: string[] = [];
  const vistos = new Set<string>();
  for (const parte of partes) {
    const limpio = limpiarTexto(parte);
    if (!limpio || esGenerico(limpio)) continue;
    for (const palabra of limpio.split(/\s+/)) {
      const clave = palabra.toLowerCase();
      if (vistos.has(clave)) continue;
      vistos.add(clave);
      salida.push(palabra);
    }
  }
  return salida.join(' ').slice(0, 90);
}

/** Texto leído de la etiqueta: marca, modelo, medidas, etc. */
function consultaEtiqueta(vision: VisionResult | null): string {
  const visible = limpiarTexto(vision?.atributos?.texto_visible);
  if (visible) return visible.slice(0, 90);
  return limpiarTexto(vision?.objeto).slice(0, 60);
}

/** Consulta del producto a partir de su descripción y atributos de precio. */
function consultaProducto(
  vision: VisionResult | null,
  fallback: string,
  mercado: Market,
): string {
  return construirConsultas(vision, fallback, mercado).principal;
}

export function useValuation(fallbackDescripcion = '') {
  const [active, setActive] = useState(false);
  const [step, setStep] = useState<PasoValoracion>('idle');
  const [modo, setModo] = useState<ModoValoracion>('producto');
  const [error, setError] = useState<string | null>(null);
  // China (USD) es el mercado por defecto: precio de reventa en dólares,
  // menos distorsionado que el retail peruano con IGV.
  const [market, setMarket] = useState<Market>('CN');

  const [visionEtiqueta, setVisionEtiqueta] = useState<VisionResult | null>(null);
  const [visionProducto, setVisionProducto] = useState<VisionResult | null>(null);
  const [consulta, setConsulta] = useState('');
  const [reference, setReference] = useState<ReferenceResponse | null>(null);
  // Alta precisión: la última foto del producto (para reenviarla a Lens)
  // y el estado del re-intento con foto.
  const [fotoProducto, setFotoProducto] = useState<string | null>(null);
  const [lensOcupado, setLensOcupado] = useState(false);
  const [lensError, setLensError] = useState<string | null>(null);

  // Evita respuestas viejas si el usuario reintenta rápido.
  const reqId = useRef(0);

  const limpiar = useCallback(() => {
    setStep('idle');
    setError(null);
    setConsulta('');
    setReference(null);
    setVisionEtiqueta(null);
    setVisionProducto(null);
    setFotoProducto(null);
    setLensError(null);
    setLensOcupado(false);
  }, []);

  const open = useCallback(() => {
    limpiar();
    setActive(true);
  }, [limpiar]);

  const close = useCallback(() => {
    setActive(false);
    limpiar();
  }, [limpiar]);

  const reintentar = useCallback(() => {
    limpiar();
  }, [limpiar]);

  /** Procesa las fotos disponibles y busca precios de referencia. */
  const procesar = useCallback(async (
    etiquetaUri?: string,
    productoUri?: string,
    modoElegido: ModoValoracion = 'producto',
  ) => {
    if (!etiquetaUri && !productoUri) {
      setError('Toma al menos una foto para continuar.');
      setStep('error');
      return;
    }

    const miId = ++reqId.current;
    setModo(modoElegido);
    setStep('procesando');
    setError(null);
    setReference(null);
    setVisionEtiqueta(null);
    setVisionProducto(null);
    // La foto del producto queda disponible para el re-intento de alta
    // precisión con Google Lens.
    setFotoProducto(productoUri ?? null);
    setLensError(null);

    try {
      const [vEtiqueta, vProducto] = await Promise.all([
        etiquetaUri ? describeImage(etiquetaUri) : Promise.resolve(null),
        productoUri ? describeImage(productoUri) : Promise.resolve(null),
      ]);

      if (miId !== reqId.current) return; // respuesta obsoleta

      setVisionEtiqueta(vEtiqueta);
      setVisionProducto(vProducto);

      const textoEtiqueta = consultaEtiqueta(vEtiqueta);
      const textoProducto = consultaProducto(
        vProducto,
        fallbackDescripcion,
        market,
      );

      // La consulta depende del modo:
      //  - etiqueta : objeto visible + texto de la etiqueta (sin la descripción
      //               arancelaria, que solo añade ruido a la búsqueda).
      //  - producto : descripción visual + atributos.
      //  - ambas    : texto de la etiqueta + descripción visual.
      let query: string;
      if (modoElegido === 'etiqueta') {
        query = unirPartes([vEtiqueta?.objeto, textoEtiqueta])
          || limpiarTexto(fallbackDescripcion).slice(0, 90);
      } else if (modoElegido === 'producto') {
        query = textoProducto || limpiarTexto(fallbackDescripcion).slice(0, 90);
      } else {
        query = unirPartes([textoEtiqueta, textoProducto])
          || limpiarTexto(fallbackDescripcion).slice(0, 90);
      }
      query = query.slice(0, MAX_CONSULTA);

      if (query.length < 3) {
        throw new Error(
          'No se pudo leer información del producto. Acércalo y vuelve a intentarlo.',
        );
      }

      setConsulta(query);
      const ref = await searchReference({ consulta: query, mercado: market });
      if (miId !== reqId.current) return;

      setReference(ref);
      setStep('resultado');
    } catch (e) {
      if (miId !== reqId.current) return;
      setError(
        e instanceof Error
          ? e.message
          : 'No se pudo estimar el valor. Inténtalo de nuevo.',
      );
      setStep('error');
    }
  }, [fallbackDescripcion, market]);

  /**
   * Alta precisión (opt-in): repite la búsqueda de referencia con la foto
   * del producto. Cuesta 1 búsqueda de Google Lens (cupo aparte y escaso),
   * por eso es un botón explícito y no el camino por defecto.
   */
  const altaPrecision = useCallback(async () => {
    if (!fotoProducto || lensOcupado) return;
    setLensOcupado(true);
    setLensError(null);
    try {
      // SerpApi exige <= 500 KB: se re-comprime a 720 px (60-120 KB típico).
      const chica = await ImageManipulator.manipulateAsync(
        fotoProducto,
        [{ resize: { width: 720 } }],
        { compress: 0.55, format: ImageManipulator.SaveFormat.JPEG },
      );
      const base64 = await FileSystem.readAsStringAsync(chica.uri, {
        encoding: FileSystem.EncodingType.Base64,
      });
      const ref = await searchReference({
        consulta,
        mercado: market,
        precision: 'alta',
        imagen_base64: base64,
      });
      setReference(ref);
      setStep('resultado');
    } catch (e) {
      setLensError(
        e instanceof Error
          ? e.message
          : 'No se pudo buscar con la foto. Inténtalo de nuevo.',
      );
    } finally {
      setLensOcupado(false);
    }
  }, [consulta, fotoProducto, lensOcupado, market]);

  return {
    active,
    step,
    modo,
    error,
    market,
    consulta,
    reference,
    visionEtiqueta,
    visionProducto,
    fotoProducto,
    lensOcupado,
    lensError,
    open,
    close,
    reintentar,
    procesar,
    altaPrecision,
    setMarket,
  };
}

export type ValuationState = ReturnType<typeof useValuation>;
