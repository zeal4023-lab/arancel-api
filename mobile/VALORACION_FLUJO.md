# Flujo de valoración en la APK (F3)

Pantalla opcional que, desde el resultado de clasificación, estima el valor en
aduana y los tributos.

## Regla de oro

La valoración es un **flujo paralelo**. No toca `capturing → … → result`:

```
capturing → describing → review → classifying → result
                                                    │
                                    [botón opcional]│
                                                    ▼
                                                 choose
                                       ┌───────────┴───────────┐
                                 "Tengo factura"        "No tengo factura"
                                       │                       │
                                  método 1                método 4
                                  (invoice)               (estimate)
                                       │                       │
                                       └──────── valuing ──────┘
                                                    │
                                            valuation_result
                                                    │
                                            valuation_error (reintenta)
```

Si la valoración falla, el usuario sigue viendo su código. Nunca se pierde la
clasificación.

## Dos caminos

| Opción | Método | Qué pide |
|---|---|---|
| **Tengo la factura** | 1 — valor de transacción | Precio FOB, cantidad, flete, seguro |
| **No tengo factura** | 4 — valor deductivo | Precio de venta en Perú, margen |

En el camino 4 hay un botón **Buscar precios** que consulta tiendas:

- **Perú** → el precio alimenta el método 4 (precio de reventa local).
- **EE. UU.** → referencial en USD para juzgar el FOB, **no** para el método 4.

### Cómo se arma la consulta

**No** se usa la descripción arancelaria. Se usa la **visión**, que ya trae el
nombre comercial, y se ajusta al vocabulario real de cada mercado:

```
descripción fusionada:  "1, dispositivo de entrada informático, con..."
visión (objeto):        "ratón de computadora"
consulta enviada (PE):  "mouse computadora bluetooth"
```

Reglas (`src/lib/busqueda.ts`):

1. **Sinónimo regional**: ratón → mouse, computadora portátil → laptop…
   Para EE. UU. se traduce (mouse computer, t-shirt cotton, bottle glass).
2. **Atributos de precio**: si el backend envía `atributos_precio`
   (`conexion`, `tipo`, `capacidad`, `potencia`, `tamano`, `material_visible`),
   mandan sobre la heurística. Ej: `mouse inalámbrico bluetooth`.
3. **Se descartan conectores** ("de", "con", "para"): no aportan y gastan
   palabras del límite.
4. **Material solo si discrimina**: `vidrio` sí, `plástico` no (casi todo es
   plástico).
5. **Máximo 6 palabras / 90 caracteres**, sin repetir términos.

`atributos_precio` se activa con `VISION_ATRIBUTOS_V2=true` en el backend. Es
aditivo: con el flag apagado, `/v1/describe` responde exactamente igual que
antes. Si algo se degrada, se apaga y se redeploya.

Además se ofrecen **hasta 2 variantes** como chips, para corregir con un toque
sin reescribir:

```
[ mouse bluetooth ]  [ mouse computadora ]
```

Al cambiar de mercado, la consulta se recalcula sola **salvo** que el usuario
ya la haya editado o elegido una variante.

El rango se muestra con mediana, mínimo, máximo y las tiendas de origen. Un
toque en "Usar S/ 89,00" rellena el precio.

## ¿Cuándo aparece el botón?

Solo si se cumplen **las dos** condiciones:

1. `GET /healthz` devuelve `valuation: true`.
2. El resultado es una **línea nacional de 10 dígitos** (`nivel === 'subpartida_nacional'`).

Si el backend tiene `VALUATION_ENABLED=false`, el botón **no existe** y la app
se comporta igual que antes.

Si el primer `/healthz` falla (Render dormido), se reintenta cuando la
clasificación ya funcionó: en ese momento el backend está despierto.

## Archivos

| Archivo | Qué hace |
|---|---|
| `src/lib/useValuation.ts` | Máquina de estados: `choose → invoice/estimate → valuing → result` |
| `src/screens/ValuationScreen.tsx` | Selector, ambos formularios y ambos resultados |
| `src/lib/api.ts` | `getHealth`, `calculateValuation`, `calculateDeductive`, `searchReference` |
| `src/lib/types.ts` | Contratos de los tres endpoints |
| `src/screens/ResultScreen.tsx` | Botón opcional |
| `App.tsx` | Consulta de capacidades, montaje del flujo y botón "atrás" |

## Cómo probarlo

1. Clasifica un producto → pulsa **Calcular valor y tributos**.
2. Elige un camino.
3. En "No tengo factura", pulsa **Buscar precios** y espera el rango.

La búsqueda consume 1 crédito de Brave de los 990 mensuales.

## Tipo de cambio

Cuando la moneda es **soles**, ambos formularios muestran un campo
**Tipo de cambio (opcional)** con la etiqueta `PEN/USD`.

- **Vacío** → se usa el tipo de cambio de mercado (`open.er-api.com`, con
  respaldo local si falla).
- **Con valor** → manda ese número. Es lo correcto para una DAM: SUNAT aplica
  su propio tipo de cambio de venta del día de numeración.

El resultado muestra siempre **qué tipo de cambio se usó y de dónde salió**
(`manual`, `open.er-api.com` o respaldo), para que la cifra sea auditable.

Comprobado:

| Tipo de cambio | CIF |
|---|---|
| mercado (3.42988) | US$ 32.96 |
| 3.75 manual | US$ 30.15 |
| 3.50 manual | US$ 32.30 |

## Limitaciones conocidas
- Una sola línea (serie). Las DAM con varias series requieren F1.1.
- Incoterms: FOB, CIF y EXW.
- No incluye ISC, antidumping, salvaguardias ni percepción del IGV.
- El ad valorem es la tasa general (MFN); si hay acuerdo comercial, se avisa
  pero no se aplica la preferencia.
- Mercados de búsqueda: Perú y EE. UU.

