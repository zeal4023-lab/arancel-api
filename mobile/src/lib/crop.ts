/**
 * Mapeo del marco de encuadre (coordenadas de PANTALLA) al espacio de la
 * imagen que procesa expo-image-manipulator.
 *
 * Hechos que hay que respetar:
 *  1. La preview usa "cover": la imagen se escala por el mayor factor hasta
 *     cubrir la pantalla y se recortan los sobrantes (desplazamiento centrado).
 *  2. En retrato, el sensor suele entregar la foto en horizontal (landscape).
 *     expo-image-manipulator decodifica la imagen ya "enderezada" (aplica EXIF),
 *     así que el espacio de recorte es el de la foto mostrada: si el sensor
 *     viene en landscape y la preview en portrait, hay que intercambiar ejes.
 *  3. La cámara frontal está espejada: el marco debe reflejarse en X.
 *
 * IMPORTANTE: probar la matriz de orientaciones en dispositivos reales
 * (iOS/Android, portrait/landscape). Es el punto más frágil de la app.
 */

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CropResult {
  /** Coordenadas listas para ImageManipulator (originX/originY). */
  originX: number;
  originY: number;
  width: number;
  height: number;
  /** Dimensiones del espacio de la imagen orientada (para depuración). */
  orientedWidth: number;
  orientedHeight: number;
}

const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), max);

export function computeCropRect(params: {
  previewWidth: number;
  previewHeight: number;
  photoWidth: number;
  photoHeight: number;
  /** Marco en coordenadas de la preview (pt/píxeles lógicos). */
  frame: Rect;
  /** true si el sensor entrega la foto rotada respecto a la preview. */
  swapAxes?: boolean;
  /** true para cámara frontal. */
  mirrored?: boolean;
}): CropResult {
  const { previewWidth, previewHeight, frame, swapAxes = false, mirrored = false } = params;

  // Espacio de la imagen orientada (la que "ve" el manipulador).
  const imgW = swapAxes ? params.photoHeight : params.photoWidth;
  const imgH = swapAxes ? params.photoWidth : params.photoHeight;

  if (previewWidth <= 0 || previewHeight <= 0 || imgW <= 0 || imgH <= 0) {
    return { originX: 0, originY: 0, width: 0, height: 0, orientedWidth: imgW, orientedHeight: imgH };
  }

  // Escala "cover" + offsets del recorte centrado.
  const scale = Math.max(imgW / previewWidth, imgH / previewHeight);
  const renderedW = previewWidth * scale;
  const renderedH = previewHeight * scale;
  const offsetX = (imgW - renderedW) / 2;
  const offsetY = (imgH - renderedH) / 2;

  const rawX = mirrored
    ? imgW - (frame.x + frame.width) * scale - offsetX
    : frame.x * scale + offsetX;
  const rawY = frame.y * scale + offsetY;
  const rawW = frame.width * scale;
  const rawH = frame.height * scale;

  // Clamp para no salir de la imagen y garantizar tamaño > 0.
  const width = clamp(rawW, 1, imgW);
  const height = clamp(rawH, 1, imgH);
  const originX = clamp(rawX, 0, imgW - width);
  const originY = clamp(rawY, 0, imgH - height);

  return {
    originX: Math.round(originX),
    originY: Math.round(originY),
    width: Math.round(width),
    height: Math.round(height),
    orientedWidth: Math.round(imgW),
    orientedHeight: Math.round(imgH),
  };
}
