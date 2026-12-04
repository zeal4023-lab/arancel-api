"""
Alta precisión por imagen: Google Lens (vía SerpApi).

Flujo opt-in (el usuario elige "alta precisión" en la app):
  1. La app envía la foto del producto ya recortada (base64, <= 500 KB).
  2. El backend la sube a SerpApi /image -> image_id (la subida es gratis).
  3. UNA búsqueda engine=google_lens (type=products) con ese image_id.
  4. Se extraen coincidencias con precio y se filtran por dominio
     (mismo criterio que Brave: _DOMINIOS_CN / _DOMINIOS_US / .pe).
  5. Se cruzan con los resultados de Brave en 3 niveles:
       1 producto  -> misma tienda y títulos parecidos  (confianza alta)
       2 tienda    -> misma tienda                      (confianza media)
       3 solo lens -> sin respaldo de Brave             (confianza baja)
  6. Los precios de Lens se suman al MISMO segmento de mercado y se
     resumen juntos; nunca se mezclan segmentos ni monedas.

Qué NO hace:
  - No guarda la imagen ni los resultados: subida transitoria, se descarta.
  - No gasta cuota de Brave: usa la cuota propia de SerpApi (LENS_*).
  - No decide el valor en aduana: solo aporta evidencia de precio.
"""
from __future__ import annotations

import json
import logging
import re
import urllib.error
import urllib.parse
import urllib.request
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation
from typing import Protocol

from .reference import (
    ReferenceLimitReached,
    ReferenceUnavailable,
    ResultadoBusqueda,
    _aceptar,
    _host_limpio,
    resumir,
)

log = logging.getLogger(__name__)

_LIMA = timezone(timedelta(hours=-5))
CENT = Decimal("0.01")

# Límite duro de SerpApi para la subida de imágenes.
LENS_MAX_BYTES = 500 * 1024


class LensUnavailable(ReferenceUnavailable):
    """Lens no está disponible (falta clave, red, formato)."""


class LensLimitReached(ReferenceLimitReached):
    """Se agotó el cupo mensual de Lens."""


# ---------------------------------------------------------------------------
# Proveedor
# ---------------------------------------------------------------------------

@dataclass
class CoincidenciaLens:
    """Una coincidencia visual de Lens con precio opcional."""

    titulo: str
    url: str
    fuente: str          # nombre del sitio según Lens ("AliExpress", ...)
    precio: Decimal | None = None
    moneda: str = "USD"
    # Se anotan al cruzar con Brave (cruzar_con_brave).
    nivel: int = 3
    confianza: str = "baja"


class ProveedorLens(Protocol):
    def buscar_con_imagen(self, imagen: bytes, consulta: str) -> list[dict]: ...


class NullLensProvider:
    def buscar_con_imagen(self, imagen: bytes, consulta: str) -> list[dict]:
        raise LensUnavailable("La búsqueda por imagen no está configurada.")


class LensProvider:
    """Cliente de SerpApi: sube la imagen y busca con google_lens."""

    URL_IMAGE = "https://serpapi.com/image"
    URL_SEARCH = "https://serpapi.com/search.json"

    def __init__(self, api_key: str, timeout: float = 25.0) -> None:
        if not api_key:
            raise LensUnavailable("Falta SERPAPI_KEY.")
        self._key = api_key
        self._timeout = max(5.0, timeout)

    # -- subida de la imagen (gratis, no consume búsquedas) ------------------

    def _subir(self, imagen: bytes) -> str:
        frontera = f"----arancel{uuid.uuid4().hex}"
        cuerpo = b"".join([
            f"--{frontera}\r\n".encode(),
            b'Content-Disposition: form-data; name="api_key"\r\n\r\n',
            f"{self._key}\r\n".encode(),
            f"--{frontera}\r\n".encode(),
            b'Content-Disposition: form-data; name="image"; '
            b'filename="producto.jpg"\r\n',
            b"Content-Type: image/jpeg\r\n\r\n",
            imagen,
            f"\r\n--{frontera}--\r\n".encode(),
        ])
        req = urllib.request.Request(
            self.URL_IMAGE,
            data=cuerpo,
            headers={
                "Content-Type": f"multipart/form-data; boundary={frontera}",
                "User-Agent": "arancel-api-lens/1.0",
            },
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=self._timeout) as resp:
                data = json.loads(resp.read().decode("utf-8", "replace"))
        except urllib.error.HTTPError as exc:
            detalle = exc.read().decode("utf-8", "replace")[:200]
            raise LensUnavailable(f"SerpApi rechazó la imagen ({exc.code}): {detalle}") from None
        except Exception as exc:  # red, DNS, timeout
            raise LensUnavailable(f"No se pudo subir la imagen a SerpApi: {exc}") from None
        image_id = (data.get("image_id") or "").strip()
        if not image_id:
            raise LensUnavailable("SerpApi no devolvió image_id.")
        return image_id

    # -- búsqueda (1 búsqueda de Lens por operación) -------------------------

    def buscar_con_imagen(self, imagen: bytes, consulta: str) -> list[dict]:
        image_id = self._subir(imagen)
        # SerpApi retiro type=products (400 "discontinued"). El reemplazo
        # documentado es visual_matches: trae precios de tiendas y admite
        # `q` para afinar la busqueda con el texto que ya conocemos.
        params = {
            "engine": "google_lens",
            "type": "visual_matches",
            "q": consulta,
            "image_id": image_id,
            "hl": "en",
            "api_key": self._key,
        }
        url = f"{self.URL_SEARCH}?{urllib.parse.urlencode(params)}"
        req = urllib.request.Request(
            url, headers={"User-Agent": "arancel-api-lens/1.0"}
        )
        try:
            with urllib.request.urlopen(req, timeout=self._timeout) as resp:
                data = json.loads(resp.read().decode("utf-8", "replace"))
        except urllib.error.HTTPError as exc:
            detalle = exc.read().decode("utf-8", "replace")[:200]
            if exc.code == 401:
                raise LensUnavailable("SERPAPI_KEY inválida (401).") from None
            if exc.code == 429:
                raise LensLimitReached(
                    "SerpApi alcanzó su límite mensual de búsquedas."
                ) from None
            raise LensUnavailable(f"Google Lens falló ({exc.code}): {detalle}") from None
        except Exception as exc:  # red, DNS, timeout
            raise LensUnavailable(f"No se pudo consultar Lens: {exc}") from None

        error = data.get("error")
        if error:
            raise LensUnavailable(f"Google Lens: {str(error)[:200]}")
        return data


# ---------------------------------------------------------------------------
# Instancia global (se construye la primera vez que hay clave)
# ---------------------------------------------------------------------------

_LENS: ProveedorLens | None = None


def get_lens_provider() -> ProveedorLens:
    global _LENS
    if _LENS is None:
        _LENS = NullLensProvider()
    return _LENS


def set_lens_provider(proveedor: ProveedorLens | None) -> None:
    global _LENS
    _LENS = proveedor if proveedor is not None else NullLensProvider()


# ---------------------------------------------------------------------------
# Cupo mensual de Lens (independiente del de Brave)
# ---------------------------------------------------------------------------

_lens_dia: str = ""
_lens_usadas: int = 0
_lens_ultimo_error: str | None = None


def _clave_mes() -> str:
    return datetime.now(timezone.utc).astimezone(_LIMA).strftime("%Y-%m")


def estado_cupo_lens(limite: int) -> dict:
    global _lens_dia, _lens_usadas
    if _clave_mes() != _lens_dia:
        _lens_dia = _clave_mes()
        _lens_usadas = 0
    return {
        "periodo": _lens_dia,
        "usadas": _lens_usadas,
        "limite": limite,
        "restantes": max(0, limite - _lens_usadas),
        "ultimo_error": _lens_ultimo_error,
    }


def _consumir_cupo_lens(limite: int) -> None:
    """Cuenta ANTES de llamar: si falla, SerpApi igual pudo facturar."""
    global _lens_dia, _lens_usadas
    if _clave_mes() != _lens_dia:
        _lens_dia = _clave_mes()
        _lens_usadas = 0
    if limite > 0 and _lens_usadas >= limite:
        raise LensLimitReached(
            f"Se alcanzó el límite mensual de {limite} búsquedas por imagen."
        )
    _lens_usadas += 1


def reiniciar_cupo_lens() -> None:
    global _lens_dia, _lens_usadas, _lens_ultimo_error
    _lens_dia = ""
    _lens_usadas = 0
    _lens_ultimo_error = None


# ---------------------------------------------------------------------------
# Parseo de resultados
# ---------------------------------------------------------------------------

_PATRON_PRECIO = re.compile(r"(?:US\s*\$|USD\s*|\$|S/)\s*([0-9][0-9.,]*)")


def _a_decimal(texto: str) -> Decimal | None:
    limpio = (texto or "").replace(",", "").strip()
    if not limpio:
        return None
    try:
        valor = Decimal(limpio)
    except InvalidOperation:
        return None
    return valor if valor > 0 else None


def _precio_de_coincidencia(m: dict) -> tuple[Decimal | None, str]:
    """SerpApi trae price.extracted_value (numérico) o price.value ('$10.99')."""
    precio = m.get("price") or {}
    moneda = str(precio.get("currency") or "").upper()
    if precio.get("extracted_value") is not None:
        try:
            return Decimal(str(precio["extracted_value"])), moneda or "USD"
        except InvalidOperation:
            pass
    crudo = str(precio.get("value") or "").strip()
    if crudo:
        if "S/" in crudo or "PEN" in moneda or "PEN" in crudo.upper():
            v = _a_decimal(crudo.replace("S/", "").replace("PEN", ""))
            if v is not None:
                return v, "PEN"
        v = _a_decimal(crudo.replace("US$", "").replace("$", ""))
        if v is not None:
            return v, "USD"
    # Último recurso: buscar precio dentro del título.
    m2 = _PATRON_PRECIO.search(str(m.get("title") or ""))
    if m2:
        v = _a_decimal(m2.group(1))
        if v is not None:
            return v, "PEN" if m2.group(0).startswith("S/") else "USD"
    return None, moneda or "USD"


def extraer_coincidencias(data: dict, mercado: str) -> list[CoincidenciaLens]:
    """
    Convierte la respuesta de Lens en coincidencias filtradas por dominio.

    Lens ignora el parámetro country (issue SerpApi #3317), así que el
    filtro de mercado es el mismo de Brave: dominios del segmento.
    """
    bruto: list[dict] = []
    for clave in ("visual_matches", "shopping_results", "products"):
        valor = data.get(clave)
        if isinstance(valor, list):
            bruto.extend(v for v in valor if isinstance(v, dict))

    salida: list[CoincidenciaLens] = []
    vistos: set[str] = set()
    for m in bruto:
        url = str(m.get("link") or "").strip()
        if not url or not _aceptar(url, mercado):
            continue
        host = _host_limpio(url)
        precio, moneda = _precio_de_coincidencia(m)
        if precio is None:
            continue  # sin precio no aporta a la valoración
        # Fuera de Perú solo interesa el dólar (misma regla que Brave).
        if mercado in ("US", "CN") and moneda != "USD":
            continue
        clave_unica = f"{host}|{precio}"
        if clave_unica in vistos:
            continue
        vistos.add(clave_unica)
        salida.append(CoincidenciaLens(
            titulo=str(m.get("title") or "")[:120],
            url=url,
            fuente=host,
            precio=precio,
            moneda=moneda,
        ))
    return salida


# ---------------------------------------------------------------------------
# Intersección Lens ∩ Brave (3 niveles)
# ---------------------------------------------------------------------------

def _tokens(texto: str) -> set[str]:
    return set(re.findall(r"[a-z0-9]+", texto.lower()))


# Subdominios regionales/idioma que NO cambian de tienda:
# es.aliexpress.com y aliexpress.com son el mismo vendedor.
_SUBDOMINIOS = {
    "es", "de", "fr", "it", "pt", "nl", "ru", "ko", "ja", "zh", "ar", "tr",
    "mx", "br", "us", "uk", "ca", "au", "in", "www", "m", "mobile",
}


def _tienda(url: str) -> str:
    """Host sin subdominio regional: es.aliexpress.com -> aliexpress.com."""
    host = _host_limpio(url)
    partes = host.split(".")
    if len(partes) >= 3 and partes[0] in _SUBDOMINIOS:
        return ".".join(partes[1:])
    return host


def _similitud(a: str, b: str) -> float:
    ta, tb = _tokens(a), _tokens(b)
    if not ta or not tb:
        return 0.0
    inter = len(ta & tb)
    return inter / (len(ta) + len(tb) - inter)


def cruzar_con_brave(
    coincidencias: list[CoincidenciaLens],
    brave: list[ResultadoBusqueda],
) -> None:
    """
    Anota nivel y confianza en cada coincidencia, en su lugar:
      nivel 1 'producto' (misma tienda + títulos parecidos) -> alta
      nivel 2 'tienda'   (misma tienda)                     -> media
      nivel 3 'solo-lens' (sin respaldo de Brave)           -> baja
    """
    por_host: dict[str, list[ResultadoBusqueda]] = {}
    for r in brave:
        por_host.setdefault(_tienda(r.url), []).append(r)

    for c in coincidencias:
        c.nivel = 3
        c.confianza = "baja"
        candidatos = por_host.get(_tienda(c.url), [])
        if not candidatos:
            continue
        c.nivel = 2
        c.confianza = "media"
        if any(_similitud(c.titulo, r.titulo) >= 0.4 for r in candidatos):
            c.nivel = 1
            c.confianza = "alta"


# ---------------------------------------------------------------------------
# Operación completa: imagen -> coincidencias anotadas
# ---------------------------------------------------------------------------

def consultar_lens(
    imagen: bytes,
    consulta: str,
    mercado: str,
    limite_mensual: int,
    brave_resultados: list[ResultadoBusqueda] | None = None,
) -> dict:
    """
    Ejecuta 1 búsqueda de Lens para la imagen y devuelve un resumen.

    Devuelve:
      { usado, productos: [...], rango, fuentes, aviso }
    Nunca lanza por fallo de red: esos casos devuelven usado=False con
    motivo, para que la valoración siga con la búsqueda web normal.
    Solo lanza LensLimitReached (cupo agotado -> 429).
    """
    global _lens_ultimo_error
    imagen = (imagen or b"").strip(b"\x00 ")
    if len(imagen) < 512:
        raise LensUnavailable("La imagen está vacía o es demasiado pequeña.")
    if len(imagen) > LENS_MAX_BYTES:
        raise LensUnavailable(
            "La imagen supera el límite de 500 KB de SerpApi."
        )

    _consumir_cupo_lens(limite_mensual)
    proveedor = get_lens_provider()
    try:
        data = proveedor.buscar_con_imagen(imagen, consulta)
    except LensLimitReached as exc:
        _lens_ultimo_error = str(exc)
        raise
    except LensUnavailable as exc:
        _lens_ultimo_error = str(exc)
        log.warning("Lens no disponible: %s", exc)
        return {"usado": False, "motivo": str(exc), "productos": [], "rango": None}

    coincidencias = extraer_coincidencias(data, mercado)
    if brave_resultados:
        cruzar_con_brave(coincidencias, brave_resultados)

    precios = [
        c.precio for c in coincidencias
        if c.precio is not None and c.moneda == ("PEN" if mercado == "PE" else "USD")
    ]
    productos = [
        {
            "titulo": c.titulo,
            "fuente": c.fuente,
            "url": c.url,
            "precio": float(c.precio.quantize(CENT)) if c.precio else None,
            "moneda": c.moneda,
            "nivel": c.nivel,
            "confianza": c.confianza,
        }
        for c in coincidencias
    ][:8]

    _lens_ultimo_error = None
    return {
        "usado": True,
        "motivo": None,
        "coincidencias": len(coincidencias),
        "productos": productos,
        "rango": resumir(precios),
        "fuentes": sorted({c.fuente for c in coincidencias})[:5],
    }


def mejor_titulo(lens_info: dict) -> str | None:
    """
    Título de la mejor coincidencia (nivel 1 > 2 > 3) para afinar la
    segunda consulta de Brave.
    """
    productos = lens_info.get("productos") or []
    for nivel in (1, 2, 3):
        for p in productos:
            if p.get("nivel") == nivel and p.get("titulo"):
                return p["titulo"][:80]
    return None
