/**
 * Máquina de estados del flujo de captura.
 *
 * Regla del producto:
 *   - Se puede tomar una segunda foto SOLO si la IA no reconoció el objeto
 *     (es_identificable=false, descripción vacía o confianza < 0.45)
 *     Y el usuario todavía no escribió/editió una descripción.
 *   - Máximo 2 fotos por búsqueda.
 */
import { useCallback, useMemo, useRef, useState } from 'react';
import { classify, describeImage } from './api';
import {
  ClassificationResponse,
  EMPTY_CONTEXT,
  Phase,
  ProductContext,
  VisionResult,
} from './types';

const MIN_VISION_CONFIDENCE = 0.45;
const MAX_ATTEMPTS = 2;

function isUnrecognized(vision: VisionResult | null): boolean {
  if (!vision) return true;
  if (!vision.es_identificable) return true;
  if (!vision.descripcion || vision.descripcion.trim().length < 10) return true;
  return vision.nivel_confianza < MIN_VISION_CONFIDENCE;
}

export function useClassifier() {
  const [phase, setPhase] = useState<Phase>('capturing');
  const [attempts, setAttempts] = useState(0);
  const [vision, setVision] = useState<VisionResult | null>(null);
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [description, setDescription] = useState('');
  const [userEdited, setUserEdited] = useState(false);
  const [context, setContext] = useState<ProductContext>(EMPTY_CONTEXT);
  const [result, setResult] = useState<ClassificationResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);

  const canRetry = useMemo(
    () => phase === 'review' && attempts < MAX_ATTEMPTS && !userEdited
      && isUnrecognized(vision),
    [phase, attempts, userEdited, vision],
  );

  const captureAndDescribe = useCallback(async (croppedUri: string) => {
    if (busy.current) return;
    busy.current = true;
    setPhase('describing');
    setError(null);
    setPhotoUri(croppedUri);
    setAttempts((n) => Math.min(n + 1, MAX_ATTEMPTS));

    try {
      const v = await describeImage(croppedUri);
      setVision(v);
      // La descripción SIEMPRE tiene valor: la de la IA (o vacía si falló,
      // para que el usuario la complete). Nunca se pisa lo que escribió.
      if (!userEdited) setDescription(v.descripcion ?? '');
      setPhase('review');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error de red');
      setPhase('error');
    } finally {
      busy.current = false;
    }
  }, [userEdited]);

  const editDescription = useCallback((text: string) => {
    setDescription(text);
    setUserEdited(true);
  }, []);

  const submit = useCallback(async () => {
    if (busy.current) return;
    if (!description.trim()) {
      setError('Escribe una descripción del producto para continuar.');
      return;
    }
    busy.current = true;
    setPhase('classifying');
    setError(null);
    try {
      const r = await classify({
        descripcion_ia: vision?.descripcion ?? '',
        descripcion_usuario: description.trim(),
        contexto: {
          uso_previsto: context.uso_previsto || undefined,
          origen: context.origen || undefined,
          destino: context.destino || undefined,
          cantidad_peso: context.cantidad_peso || undefined,
        },
      }) as ClassificationResponse;
      setResult(r);
      setPhase('result');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error al clasificar');
      setPhase('error');
    } finally {
      busy.current = false;
    }
  }, [description, vision, context]);

  const reset = useCallback(() => {
    setPhase('capturing');
    setAttempts(0);
    setVision(null);
    setPhotoUri(null);
    setDescription('');
    setUserEdited(false);
    setContext(EMPTY_CONTEXT);
    setResult(null);
    setError(null);
  }, []);

  const removePhotoAndRetry = useCallback(() => {
    // No consume intento: solo vuelve a la cámara si aún hay intentos.
    if (attempts < MAX_ATTEMPTS) setPhase('capturing');
  }, [attempts]);

  return {
    phase, attempts, maxAttempts: MAX_ATTEMPTS, vision, photoUri, description,
    userEdited, context, result, error, canRetry,
    captureAndDescribe, editDescription, setContext, submit, reset,
    removePhotoAndRetry,
    setPhase,
  };
}
