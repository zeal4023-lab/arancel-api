/**
 * Construcción de consultas de búsqueda de precios.
 *
 * El problema que resuelve: la descripción arancelaria ("dispositivo de
 * entrada informático") no sirve para buscar en una tienda. Tampoco basta con
 * el nombre formal: en Perú se dice "mouse", no "ratón".
 *
 * Reglas:
 *   1. Sinónimo regional (ratón -> mouse; traducción para EE. UU.).
 *   2. Se descartan conectores ("de", "con", "para") para no gastar palabras.
 *   3. Material solo si discrimina (vidrio sí, plástico no).
 *   4. Atributo que mueve el precio (bluetooth, inalámbrico, 30 ml).
 *   5. Variantes para que el usuario elija con un toque.
 */
import type { Market, VisionResult } from './types';

/**
 * Términos formales -> cómo se busca realmente en cada mercado.
 * Solo se listan los que cambian; para EE. UU. es la traducción.
 */
const REGIONAL: Array<{ patron: RegExp; pe?: string; us?: string }> = [
  { patron: /\brat[oó]n(es)?\b/gi, pe: 'mouse', us: 'mouse' },
  { patron: /\bmouse\b/gi, pe: 'mouse', us: 'mouse' },
  { patron: /\bcomputadora port[aá]til\b/gi, pe: 'laptop', us: 'laptop' },
  { patron: /\bcomputadora\b/gi, pe: 'computadora', us: 'computer' },
  { patron: /\bordenador\b/gi, pe: 'computadora', us: 'computer' },
  { patron: /\bport[aá]til\b/gi, pe: 'laptop', us: 'laptop' },
  { patron: /\btel[eé]fono celular\b/gi, pe: 'celular', us: 'cell phone' },
  { patron: /\bcelular\b/gi, pe: 'celular', us: 'cell phone' },
  { patron: /\baud[ií]fonos?\b/gi, pe: 'audífonos', us: 'headphones' },
  { patron: /\bauriculares?\b/gi, pe: 'audífonos', us: 'headphones' },
  { patron: /\bteclado\b/gi, pe: 'teclado', us: 'keyboard' },
  { patron: /\bcargador\b/gi, pe: 'cargador', us: 'charger' },
  { patron: /\btelevisor\b/gi, pe: 'televisor', us: 'tv' },
  { patron: /\bpantalla\b/gi, pe: 'pantalla', us: 'screen' },
  { patron: /\blicuadora\b/gi, pe: 'licuadora', us: 'blender' },
  { patron: /\brefrigeradora\b/gi, pe: 'refrigeradora', us: 'refrigerator' },
  { patron: /\bnevera\b/gi, pe: 'refrigeradora', us: 'refrigerator' },
  { patron: /\btermo\b/gi, pe: 'termo', us: 'thermos' },
  { patron: /\bbotella\b/gi, pe: 'botella', us: 'bottle' },
  { patron: /\bcamiseta\b/gi, pe: 'camiseta', us: 't-shirt' },
  { patron: /\bpolera\b/gi, pe: 'polera', us: 'hoodie' },
  { patron: /\bzapatillas?\b/gi, pe: 'zapatillas', us: 'sneakers' },
  { patron: /\bzapatos?\b/gi, pe: 'zapatos', us: 'shoes' },
  { patron: /\bmochila\b/gi, pe: 'mochila', us: 'backpack' },
  { patron: /\bjuguete\b/gi, pe: 'juguete', us: 'toy' },
  { patron: /\bpelota\b/gi, pe: 'pelota', us: 'ball' },
  { patron: /\bbal[oó]n\b/gi, pe: 'balón', us: 'ball' },
  { patron: /\breloj\b/gi, pe: 'reloj', us: 'watch' },
  { patron: /\bl[aá]mpara\b/gi, pe: 'lámpara', us: 'lamp' },
  { patron: /\bmesa\b/gi, pe: 'mesa', us: 'table' },
  { patron: /\bsilla\b/gi, pe: 'silla', us: 'chair' },
  { patron: /\bolla\b/gi, pe: 'olla', us: 'pot' },
  { patron: /\bsart[eé]n\b/gi, pe: 'sartén', us: 'pan' },
  { patron: /\bcuchillo\b/gi, pe: 'cuchillo', us: 'knife' },
  { patron: /\bvaso\b/gi, pe: 'vaso', us: 'glass' },
  { patron: /\bplato\b/gi, pe: 'plato', us: 'plate' },
  { patron: /\bperfume\b/gi, pe: 'perfume', us: 'perfume' },
  { patron: /\bcrema\b/gi, pe: 'crema', us: 'cream' },
  { patron: /\bcepillo\b/gi, pe: 'cepillo', us: 'brush' },
  { patron: /\btoalla\b/gi, pe: 'toalla', us: 'towel' },
  { patron: /\bpañal(es)?\b/gi, pe: 'pañal', us: 'diaper' },
  { patron: /\bespejo\b/gi, pe: 'espejo', us: 'mirror' },
  { patron: /\bcortina\b/gi, pe: 'cortina', us: 'curtain' },
  { patron: /\balmohada\b/gi, pe: 'almohada', us: 'pillow' },
  { patron: /\bvidrio\b/gi, pe: 'vidrio', us: 'glass' },
  { patron: /\bcuero\b/gi, pe: 'cuero', us: 'leather' },
  { patron: /\bmadera\b/gi, pe: 'madera', us: 'wood' },
  { patron: /\bacero\b/gi, pe: 'acero', us: 'steel' },
  { patron: /\balgod[oó]n\b/gi, pe: 'algodón', us: 'cotton' },
  { patron: /\bgotero\b/gi, pe: 'gotero', us: 'dropper' },
  { patron: /\btapa\b/gi, pe: 'tapa', us: 'cap' },
  { patron: /\bcaja\b/gi, pe: 'caja', us: 'box' },
  { patron: /\bbolsa\b/gi, pe: 'bolsa', us: 'bag' },
  { patron: /\bcable\b/gi, pe: 'cable', us: 'cable' },
  { patron: /\bcorrea\b/gi, pe: 'correa', us: 'strap' },
  { patron: /\bfunda\b/gi, pe: 'funda', us: 'case' },
  // Atributos técnicos frecuentes (vienen de atributos_precio).
  { patron: /\binal[aá]mbric[oa]s?\b/gi, pe: 'inalámbrico', us: 'wireless' },
  { patron: /\b[oó]ptic[oa]s?\b/gi, pe: 'óptico', us: 'optical' },
  { patron: /\brecargable\b/gi, pe: 'recargable', us: 'rechargeable' },
  { patron: /\bel[eé]ctric[oa]s?\b/gi, pe: 'eléctrico', us: 'electric' },
  { patron: /\bmanual\b/gi, pe: 'manual', us: 'manual' },
  { patron: /\bpl[aá]stic[oa]s?\b/gi, pe: 'plástico', us: 'plastic' },
  { patron: /\bbluetooth\b/gi, pe: 'bluetooth', us: 'bluetooth' },
  { patron: /\busb\b/gi, pe: 'usb', us: 'usb' },
  { patron: /\bwifi\b/gi, pe: 'wifi', us: 'wifi' },
];

/** Materiales que sí cambian el precio. "Plástico" no discrimina: casi todo es plástico. */
const MATERIALES_DISTINTIVOS = new Set([
  'vidrio', 'cristal', 'cuero', 'madera', 'acero', 'acero inoxidable',
  'aluminio', 'cerámica', 'ceramica', 'algodón', 'algodon', 'lino', 'seda',
  'lana', 'mármol', 'marmol', 'metal', 'silicona', 'cartón', 'carton',
  'papel', 'corcho', 'bambú', 'bambu', 'porcelana', 'titanio',
]);

/** Atributos que separan rangos de precio. */
const ATRIBUTOS_CLAVE = [
  'bluetooth', 'inalámbrico', 'inalambrico', 'inalámbrica', 'inalambrica',
  'wireless', 'wifi', 'usb', 'recargable', 'led', 'táctil', 'tactil',
  '4k', 'impermeable', 'inteligente', 'smart', 'gaming', 'vegano',
];

/** Medidas y potencias que definen el producto (30 ml, 1.5 L, 1200 W). */
const MEDIDA = /\b\d+([.,]\d+)?\s*(ml|lt?|litros?|kg|g|gr|w|v|cm|mm|pulgadas?)\b/i;

/** Conectores y palabras vacías: no aportan a una búsqueda. */
const VACIAS = new Set([
  'de', 'del', 'la', 'el', 'los', 'las', 'un', 'una', 'unos', 'unas',
  'con', 'para', 'por', 'al', 'a', 'y', 'en', 'su', 'sus', 'tipo', 'clase',
  'unidad', 'unidades', 'pieza', 'piezas', 'articulo', 'producto', 'productos',
  'otro', 'otros', 'demas', 'sin',
]);

function sinAcentos(texto: string): string {
  return texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function limpiar(texto: string): string {
  return texto
    .replace(/^\s*\d+\s*[).,\-–]\s*/, '')
    .replace(/^[\s,;:.\-–]+/, '')
    .replace(/[.,;:]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Aplica los sinónimos regionales del mercado elegido. */
function regionalizar(texto: string, mercado: Market): string {
  let salida = texto;
  for (const regla of REGIONAL) {
    const reemplazo = mercado === 'PE' ? regla.pe : regla.us;
    if (!reemplazo) continue;
    salida = salida.replace(regla.patron, reemplazo);
  }
  return salida;
}

function palabrasClave(texto: string): string[] {
  return texto
    .split(/\s+/)
    .map((p) => p.replace(/^[,;:.]+/, '').replace(/[,;:.]+$/, ''))
    .filter(Boolean)
    .filter((p) => !VACIAS.has(sinAcentos(p.toLowerCase())));
}

/** Une partes quitando repetidos y palabras vacías, y recorta a `maxPalabras`. */
function unir(partes: Array<string | null | undefined>, maxPalabras: number): string {
  const salida: string[] = [];
  const vistos = new Set<string>();
  for (const parte of partes) {
    if (!parte) continue;
    for (const palabra of palabrasClave(parte)) {
      const clave = sinAcentos(palabra.toLowerCase());
      if (vistos.has(clave)) continue;
      vistos.add(clave);
      salida.push(palabra);
    }
  }
  return salida.slice(0, maxPalabras).join(' ').slice(0, 90);
}

function atributoClave(vision: VisionResult | null): string | null {
  if (!vision) return null;
  const atributos = vision.atributos || {};
  const texto = sinAcentos(
    [vision.objeto, atributos.funcion_principal, atributos.texto_visible]
      .filter(Boolean)
      .join(' ')
      .toLowerCase(),
  );
  for (const clave of ATRIBUTOS_CLAVE) {
    if (texto.includes(sinAcentos(clave))) return clave;
  }
  return null;
}

/**
 * Atributos que el backend ya clasificó para buscar precios
 * (VISION_ATRIBUTOS_V2). Si vienen, mandan sobre la heurística.
 * Orden: lo que más mueve el precio primero.
 */
const ORDEN_ATRIBUTOS_PRECIO = [
  'tipo', 'conexion', 'capacidad', 'tamano', 'potencia', 'material_visible',
];

function atributosDePrecio(vision: VisionResult | null, mercado: Market): string[] {
  const fuente = vision?.atributos_precio;
  if (!fuente || typeof fuente !== 'object') return [];
  const salida: string[] = [];
  for (const clave of ORDEN_ATRIBUTOS_PRECIO) {
    const valor = fuente[clave];
    if (!valor) continue;
    const limpio = limpiar(String(valor));
    if (!limpio) continue;
    const traducido = limpiar(regionalizar(limpio, mercado));
    if (traducido && !salida.includes(traducido)) salida.push(traducido);
    if (salida.length >= 2) break;
  }
  return salida;
}

function medida(vision: VisionResult | null): string | null {
  if (!vision) return null;
  const presentacion = vision.atributos?.presentacion;
  if (!presentacion) return null;
  const m = String(presentacion).match(MEDIDA);
  return m ? m[0].trim() : null;
}

function material(vision: VisionResult | null): string | null {
  if (!vision) return null;
  const materia = vision.atributos?.materia_constitutiva;
  if (!materia) return null;
  const valor = String(materia).trim().toLowerCase();
  if (!MATERIALES_DISTINTIVOS.has(valor)) return null;
  return valor;
}

export interface ConsultaSugerida {
  principal: string;
  variantes: string[];
}

/**
 * Devuelve la consulta principal y hasta 2 variantes para probar con un toque.
 * `fallback` se usa cuando la visión no reconoció el objeto.
 */
export function construirConsultas(
  vision: VisionResult | null,
  fallback: string,
  mercado: Market,
): ConsultaSugerida {
  const base = limpiar(String(vision?.objeto || fallback || ''));
  const objeto = limpiar(regionalizar(base, mercado));
  const med = medida(vision);
  const matBruto = material(vision);
  // El material viene en español desde la visión: también se regionaliza.
  const mat = matBruto ? limpiar(regionalizar(matBruto, mercado)) : null;

  // Si el backend ya entrega atributos para precio, mandan sobre la heurística.
  const dePrecio = atributosDePrecio(vision, mercado);
  const atributo = dePrecio.length ? null : atributoClave(vision);

  // Ej: "mouse inalámbrico bluetooth" / "botella vidrio gotero 30 ml"
  const principal = unir([objeto, dePrecio[0], med, mat, dePrecio[1], atributo], 6);

  const significantes = palabrasClave(objeto);
  const variantes: string[] = [];

  // Corta y directa: primera palabra + atributo ("mouse bluetooth").
  const corta = unir([significantes[0] ?? '', dePrecio[0] ?? '', atributo], 3);
  if (corta && corta !== principal) variantes.push(corta);

  // El objeto sin medida ni material ("mouse computadora").
  const soloObjeto = unir([objeto], 4);
  if (soloObjeto && soloObjeto !== principal && !variantes.includes(soloObjeto)) {
    variantes.push(soloObjeto);
  }

  // En EE. UU. la consulta original en español a veces funciona mejor.
  if (mercado !== 'PE') {
    const original = unir([limpiar(base)], 5);
    if (original && original !== principal && !variantes.includes(original)) {
      variantes.push(original);
    }
  }

  return {
    principal: principal || base,
    variantes: variantes.filter(Boolean).slice(0, 2),
  };
}
