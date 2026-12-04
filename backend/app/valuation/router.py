"""
Router de valoración. Totalmente aditivo: no altera endpoints existentes.

Si VALUATION_ENABLED=false, `/calculate` responde 503 controlado y el resto
de la API sigue funcionando igual. Cualquier excepción del módulo se captura
y se devuelve como error JSON; nunca se propaga al clasificador.
"""
from __future__ import annotations

import base64
import binascii
import logging
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse

from ..config import settings
from .calculator import calcular
from .deductive import calcular_deductivo
from .fx import FxUnavailable, get_usd_pen
from .lens import (
    LensLimitReached,
    LensProvider,
    LensUnavailable,
    NullLensProvider,
    consultar_lens,
    estado_cupo_lens,
    get_lens_provider,
    mejor_titulo,
    set_lens_provider,
)
from .reference import (
    BraveProvider,
    NullProvider,
    ReferenceLimitReached,
    ReferenceUnavailable,
    ResultadoBusqueda,
    buscar_brave,
    consultar_referencia,
    estado_cupo,
    get_provider,
    set_provider,
)
from .schemas import DeductiveRequest, ReferenceRequest, ValuationRequest

log = logging.getLogger(__name__)

router = APIRouter(prefix="/v1/valuation", tags=["valuation"])

_LIMA = timezone(timedelta(hours=-5))

NOMBRE_SECTOR = {"US": "tiendas de EE. UU.", "CN": "marketplaces chinos", "PE": "tiendas peruanas"}

METODOS = [
    {
        "numero": 1,
        "nombre": "Valor de transacción",
        "implementado": True,
        "requiere": ["precio", "cantidad", "ajustes del Art. 8"],
        "grado": "estricto",
    },
    {
        "numero": 2,
        "nombre": "Mercancías idénticas",
        "implementado": False,
        "requiere": ["importaciones previas valoradas del mismo modelo"],
        "grado": "aproximado",
    },
    {
        "numero": 3,
        "nombre": "Mercancías similares",
        "implementado": False,
        "requiere": ["comparables equivalentes en función y origen"],
        "grado": "aproximado",
    },
    {
        "numero": 4,
        "nombre": "Valor deductivo",
        "implementado": True,
        "requiere": ["precio de venta en Perú", "margen y gastos internos"],
        "grado": "aproximado",
    },
    {
        "numero": 5,
        "nombre": "Valor reconstruido",
        "implementado": False,
        "requiere": ["costos de producción en origen"],
        "grado": "estimado",
    },
    {
        "numero": 6,
        "nombre": "Último recurso",
        "implementado": False,
        "requiere": ["criterio razonable documentado"],
        "grado": "estimado",
    },
]


def _hoy_lima() -> date:
    return datetime.now(timezone.utc).astimezone(_LIMA).date()


def _error(status: int, codigo: str, mensaje: str) -> JSONResponse:
    return JSONResponse(
        status_code=status,
        content={
            "ok": False,
            "api_version": settings.valuation_api_version,
            "error": {"codigo": codigo, "mensaje": mensaje},
        },
    )


@router.get("/methods")
def metodos() -> dict:
    """Catálogo de métodos. Funciona aunque la valoración esté apagada."""
    return {
        "ok": True,
        "api_version": settings.valuation_api_version,
        "enabled": settings.valuation_enabled,
        "metodos": METODOS,
    }


@router.post("/calculate")
def calcular_valoracion(body: ValuationRequest, request: Request):
    if not settings.valuation_enabled:
        return _error(
            503,
            "VALUATION_DISABLED",
            "La valoración está desactivada (VALUATION_ENABLED=false).",
        )

    if str(body.api_version).split(".")[0] != "1":
        return _error(
            409,
            "API_VERSION_NO_SOPORTADA",
            f"api_version {body.api_version!r} no soportada; usa 1.x.",
        )

    try:
        servicio = request.app.state.service
        nodo = servicio.get_code(body.codigo)
        if nodo is None:
            return _error(
                404,
                "CODIGO_NO_ENCONTRADO",
                f"El código {body.codigo!r} no existe en el catálogo.",
            )
        if not getattr(nodo, "is_leaf", False):
            return _error(
                400,
                "CODIGO_NO_CLASIFICABLE",
                "Se requiere una línea nacional de 10 dígitos (hoja).",
            )

        fx = None
        if body.moneda == "PEN":
            try:
                fx = get_usd_pen(
                    body.tipo_cambio,
                    timeout=settings.valuation_fx_timeout_s,
                    ttl_h=settings.valuation_fx_cache_h,
                )
            except FxUnavailable as exc:
                return _error(503, "FX_NO_DISPONIBLE", str(exc))

        resultado = calcular(
            nodo=nodo,
            cantidad=body.cantidad,
            precio_unitario=body.precio_unitario,
            moneda=body.moneda,
            condicion=body.condicion,
            ajustes=body.ajustes.model_dump(),
            fx=fx,
            fecha=body.fecha_calculo or _hoy_lima(),
            descripcion=body.descripcion,
            origen=body.origen,
        )
        return resultado

    except ValueError as exc:
        return _error(422, "ENTRADA_INVALIDA", str(exc))
    except Exception as exc:  # nunca debe tumbar la API
        log.exception("Fallo inesperado en valoración: %s", exc)
        return _error(
            500,
            "ERROR_INTERNO",
            "La valoración falló; el resto de la API sigue disponible.",
        )


@router.post("/deductive")
def valoracion_deductiva(body: DeductiveRequest, request: Request):
    """
    Método 4: valor deductivo a partir del precio de venta en Perú.

    Devuelve el valor en aduana implícito y, si se envía un precio declarado,
    lo compara para avisar si está muy por debajo (riesgo de observación).
    """
    if not settings.valuation_enabled:
        return _error(
            503,
            "VALUATION_DISABLED",
            "La valoración está desactivada (VALUATION_ENABLED=false).",
        )

    if str(body.api_version).split(".")[0] != "1":
        return _error(
            409,
            "API_VERSION_NO_SOPORTADA",
            f"api_version {body.api_version!r} no soportada; usa 1.x.",
        )

    try:
        servicio = request.app.state.service
        nodo = servicio.get_code(body.codigo)
        if nodo is None:
            return _error(
                404,
                "CODIGO_NO_ENCONTRADO",
                f"El código {body.codigo!r} no existe en el catálogo.",
            )
        if not getattr(nodo, "is_leaf", False):
            return _error(
                400,
                "CODIGO_NO_CLASIFICABLE",
                "Se requiere una línea nacional de 10 dígitos (hoja).",
            )

        fx = None
        if body.moneda == "PEN":
            try:
                fx = get_usd_pen(
                    body.tipo_cambio,
                    timeout=settings.valuation_fx_timeout_s,
                    ttl_h=settings.valuation_fx_cache_h,
                )
            except FxUnavailable as exc:
                return _error(503, "FX_NO_DISPONIBLE", str(exc))

        return calcular_deductivo(
            nodo=nodo,
            cantidad=body.cantidad,
            precio_venta_unitario=body.precio_venta_unitario,
            moneda=body.moneda,
            incluye_igv=body.incluye_igv,
            margen_pct=body.margen_pct,
            gastos_internos=body.gastos_internos,
            igv_acreditable=body.igv_acreditable,
            fx=fx,
            fecha=body.fecha_calculo or _hoy_lima(),
            descripcion=body.descripcion,
            origen=body.origen,
            precio_declarado_unitario=body.precio_declarado_unitario,
        )

    except ValueError as exc:
        return _error(422, "ENTRADA_INVALIDA", str(exc))
    except Exception as exc:  # nunca debe tumbar la API
        log.exception("Fallo inesperado en valor deductivo: %s", exc)
        return _error(
            500,
            "ERROR_INTERNO",
            "El valor deductivo falló; el resto de la API sigue disponible.",
        )


@router.post("/reference")
def referencia_precios(body: ReferenceRequest, request: Request):
    """
    Precios de referencia desde búsqueda web (Brave) + estimación opcional.

    Es referencial: alimenta el método 4 con un precio de venta plausible.
    Nunca se presenta como valor en aduana ni como prueba documental.
    """
    if not settings.valuation_enabled:
        return _error(
            503,
            "VALUATION_DISABLED",
            "La valoración está desactivada (VALUATION_ENABLED=false).",
        )
    if not settings.reference_search_enabled:
        return _error(
            503,
            "REFERENCE_DISABLED",
            "La búsqueda de precios está desactivada "
            "(REFERENCE_SEARCH_ENABLED=false).",
        )
    if str(body.api_version).split(".")[0] != "1":
        return _error(
            409,
            "API_VERSION_NO_SOPORTADA",
            f"api_version {body.api_version!r} no soportada; usa 1.x.",
        )

    # El proveedor se construye la primera vez que hay clave configurada.
    if isinstance(get_provider(), NullProvider):
        if not settings.brave_api_key:
            return _error(
                503,
                "REFERENCE_UNAVAILABLE",
                "Falta configurar BRAVE_API_KEY en el servidor.",
            )
        set_provider(BraveProvider(
            settings.brave_api_key,
            timeout=settings.reference_timeout_s,
        ))

    # --- Alta precisión (opt-in): 1 Lens + 2 Brave -------------------------
    # Lens primero: sus resultados afilan la segunda búsqueda de Brave y
    # suman precios al MISMO segmento de mercado.
    lens_info: dict | None = None
    resultados_extra: list[ResultadoBusqueda] | None = None
    consulta_secundaria: str | None = None
    if body.precision == "alta":
        if not settings.serpapi_key:
            return _error(
                503,
                "LENS_UNAVAILABLE",
                "Falta configurar SERPAPI_KEY en el servidor.",
            )
        try:
            imagen = base64.b64decode(body.imagen_base64 or "", validate=True)
        except (binascii.Error, ValueError):
            return _error(
                422,
                "IMAGEN_INVALIDA",
                "imagen_base64 no es un base64 válido.",
            )
        if len(imagen) > 500 * 1024:
            return _error(
                413,
                "IMAGEN_MUY_GRANDE",
                "La imagen supera el límite de 500 KB de SerpApi; la app "
                "debe reenviarla comprimida.",
            )
        if isinstance(get_lens_provider(), NullLensProvider):
            set_lens_provider(LensProvider(
                settings.serpapi_key,
                timeout=settings.lens_timeout_s,
            ))
        try:
            # Brave #1 (queda en caché para consultar_referencia): permite
            # anotar el nivel de cruce Lens ∩ Brave.
            try:
                brave_previo = buscar_brave(
                    body.consulta,
                    settings.reference_count,
                    body.mercado,
                )
            except Exception as exc:  # noqa: BLE001
                log.warning("Brave previo falló; Lens corre sin cruce: %s", exc)
                brave_previo = None
            lens_info = consultar_lens(
                imagen,
                body.consulta,
                body.mercado,
                settings.lens_monthly_limit,
                brave_resultados=brave_previo,
            )
        except LensLimitReached as exc:
            return _error(429, "LENS_LIMIT_REACHED", str(exc))
        except (LensUnavailable, ReferenceUnavailable) as exc:
            # Degrada con elegancia: la valoración sigue solo con web.
            lens_info = {
                "usado": False, "motivo": str(exc),
                "productos": [], "rango": None,
            }
        except Exception as exc:  # noqa: BLE001
            log.exception("Fallo inesperado en Lens: %s", exc)
            lens_info = {
                "usado": False, "motivo": "Fallo inesperado en la búsqueda por imagen.",
                "productos": [], "rango": None,
            }
        if lens_info.get("usado") and lens_info.get("productos"):
            # Solo se fusionan con el rango del mercado pedido si Lens
            # encontró precios EN ese mercado. Si identificó el producto
            # pero la oferta está en otro segmento (p. ej. US cuando se
            # pidió CN), se reporta aparte con su nota — nunca se mezclan.
            if (lens_info.get("sector") or "") == body.mercado:
                resultados_extra = [
                    ResultadoBusqueda(
                        titulo=p.get("titulo") or "",
                        descripcion=(
                            f"US ${p['precio']:.2f}"
                            if p.get("moneda") == "USD" and p.get("precio")
                            else f"S/ {p['precio']:.2f}"
                            if p.get("precio")
                            else ""
                        ),
                        url=p.get("url") or "",
                    )
                    for p in lens_info["productos"]
                    if p.get("url")
                ]
            titulo = mejor_titulo(lens_info)
            if titulo:
                consulta_secundaria = titulo

    try:
        resultado = consultar_referencia(
            body.consulta,
            cantidad=settings.reference_count,
            limite_mensual=settings.reference_monthly_limit,
            mercado=body.mercado,
            resultados_extra=resultados_extra,
            consulta_secundaria=consulta_secundaria,
        )
    except ReferenceLimitReached as exc:
        return _error(429, "REFERENCE_LIMIT_REACHED", str(exc))
    except ReferenceUnavailable as exc:
        return _error(503, "REFERENCE_UNAVAILABLE", str(exc))
    except Exception as exc:  # noqa: BLE001
        log.exception("Fallo inesperado en precios de referencia: %s", exc)
        return _error(
            500,
            "ERROR_INTERNO",
            "La búsqueda de precios falló; el resto de la API sigue disponible.",
        )

    resultado["api_version"] = settings.valuation_api_version
    resultado["cupo"] = estado_cupo(settings.reference_monthly_limit)
    resultado["precision"] = "alta" if body.precision == "alta" else "rapida"
    if body.precision == "alta":
        # Resumen público de Lens: dominio, sector, nivel de cruce y precio.
        # Sin URLs de tracking ni thumbnails (no se almacenan ni se exponen).
        resultado["lens"] = {
            "usado": bool(lens_info and lens_info.get("usado")),
            "motivo": (lens_info or {}).get("motivo"),
            "sector": (lens_info or {}).get("sector"),
            "coincidencias": (lens_info or {}).get("coincidencias", 0),
            "diagnostico": (lens_info or {}).get("diagnostico"),
            "productos": (lens_info or {}).get("productos", []),
            "rango": (lens_info or {}).get("rango"),
        }
        resultado["cupo_lens"] = estado_cupo_lens(settings.lens_monthly_limit)
        if lens_info.get("usado") and lens_info.get("productos"):
            niveles = [p.get("nivel") for p in lens_info["productos"]]
            if 1 in niveles:
                resultado["aviso"] = (
                    "Alta precisión: la foto coincide con ofertas de la "
                    "misma tienda y producto que la búsqueda web. " + resultado["aviso"]
                )
            elif 2 in niveles:
                resultado["aviso"] = (
                    "La foto coincide con la misma tienda que la búsqueda "
                    "web. " + resultado["aviso"]
                )
            # Lens identificó el producto pero su oferta está en otro
            # segmento (p. ej. tiendas de EE. UU. cuando se pidió China):
            # el rango de Lens se muestra aparte, con nota explícita.
            sector_lens = (lens_info or {}).get("sector") or ""
            if sector_lens and sector_lens != body.mercado:
                rango_lens = (lens_info or {}).get("rango")
                if rango_lens:
                    resultado["aviso"] = (
                        f"Google Lens identificó el producto: su precio de "
                        f"reventa en {NOMBRE_SECTOR.get(sector_lens, sector_lens)} "
                        f"es US$ {rango_lens['mediana']:.2f} "
                        f"(US$ {rango_lens['min']:.2f}–{rango_lens['max']:.2f}, "
                        f"{rango_lens['muestras']} precios). " + resultado["aviso"]
                    )
                else:
                    con_precio = sum(
                        1 for p in lens_info.get("productos", [])
                        if p.get("precio") is not None
                    )
                    resultado["aviso"] = (
                        f"Google Lens identificó el producto y halló "
                        f"{con_precio} precio(s) en "
                        f"{NOMBRE_SECTOR.get(sector_lens, sector_lens)}, "
                        f"insuficientes para un rango sólido (se exigen al "
                        f"menos 2). " + resultado["aviso"]
                    )
    resultado["estimacion_aduanera"] = None

    # Estimación con método 4 usando el precio mediano.
    # Solo con mercado PE: el método 4 exige precio de reventa EN PERÚ. Un
    # precio de Amazon no sirve para deducir el valor en aduana.
    rango = resultado.get("rango")
    if body.codigo and rango and body.mercado == "PE":
        try:
            nodo = request.app.state.service.get_code(body.codigo)
            if nodo is not None and getattr(nodo, "is_leaf", False):
                moneda_precio = resultado.get("moneda") or "PEN"
                fx = None
                if moneda_precio == "PEN":
                    fx = get_usd_pen(
                        body.tipo_cambio,
                        timeout=settings.valuation_fx_timeout_s,
                        ttl_h=settings.valuation_fx_cache_h,
                    )
                est = calcular_deductivo(
                    nodo=nodo,
                    cantidad=body.cantidad,
                    precio_venta_unitario=Decimal(str(rango["mediana"])),
                    moneda=moneda_precio,
                    incluye_igv=body.incluye_igv,
                    margen_pct=body.margen_pct,
                    gastos_internos=Decimal("0"),
                    igv_acreditable=True,
                    fx=fx,
                    fecha=_hoy_lima(),
                    origen=body.origen,
                    precio_declarado_unitario=body.precio_declarado_unitario,
                )
                resultado["estimacion_aduanera"] = {
                    "metodo": 4,
                    "precio_venta_usado": rango["mediana"],
                    "moneda_precio_venta": moneda_precio,
                    "valor_deducido_unitario_usd": est["valor_deducido"]["unitario_usd"],
                    "valor_deducido_total_usd": est["valor_deducido"]["total_usd"],
                    "tributos": est["equivalente"]["tributos"],
                    "avisos": est["avisos"],
                }
        except (FxUnavailable, ValueError) as exc:
            resultado["aviso_estimacion"] = f"No se pudo estimar el valor: {exc}"
        except Exception as exc:  # noqa: BLE001
            # La referencia sigue siendo útil aunque falle la estimación.
            log.warning("Fallo la estimación desde referencia: %s", exc)
            resultado["aviso_estimacion"] = "No se pudo estimar el valor en aduana."

    # Mercado US: el precio es de referencia para juzgar el FOB declarado.
    if body.mercado == "US" and rango and body.precio_declarado_unitario:
        try:
            declarado = Decimal(str(body.precio_declarado_unitario))
            mediana = Decimal(str(rango["mediana"]))
            if mediana > 0:
                ratio = (declarado / mediana * 100).quantize(Decimal("0.01"))
                resultado["comparacion"] = {
                    "precio_declarado_usd": float(declarado),
                    "precio_mercado_us_usd": float(mediana),
                    "ratio_pct": float(ratio),
                    "nota": (
                        "Comparación contra precio de mercado en EE. UU. Si el "
                        "FOB declarado es una fracción pequeña del precio de "
                        "venta, puede ser normal (margen, flete, tributos); si "
                        "es casi igual o mayor, revisa los datos."
                    ),
                }
        except Exception as exc:  # noqa: BLE001
            log.warning("Fallo la comparación de referencia US: %s", exc)

    return resultado


