"""Shapes and drive times for the map stage.

- **ZIP-area shapes per state**: the Census 1:500k ZCTA file (66 MB, once),
  the state's ZCTAs picked through the ZCTA-to-county file (as the agent does),
  then simplified as a *coverage* so neighbors keep sharing edges (no slivers),
  and coordinates rounded to 4 decimals (about 11 m).
- **Counties with diabetes prevalence**: the national backdrop (Census 1:20M
  counties joined to CDC PLACES county estimates).
- **Drive times** from Valhalla on OpenStreetMap (FOSSGIS's public server, fair
  use): drive-time areas around a point, and minutes to a few destinations.

Everything is cached on disk (agent/publicdata/cache.py), so each file is
downloaded once and each drive-time question asked once.
"""

from __future__ import annotations

import asyncio
import hashlib
import io
import json
import os
import zipfile
from typing import Any

import numpy as np
import shapefile
import shapely
from publicdata import cache
from publicdata.catalog import SOURCES
from publicdata.geo import state_zctas
from publicdata.http import client, download, get, no_report
from publicdata.states import state as resolve_state
from shapely.geometry import shape

#: Coverage simplification tolerance, in degrees (about 300 m).
ZCTA_TOLERANCE = 0.003
COUNTY_TOLERANCE = 0.01
MINUTES = (15, 30, 45, 60)
#: Valhalla's public server refuses matrix legs over 150 km.
MAX_LEG_KM = 140
MAX_TARGETS = 25


def valhalla_url() -> str:
    return (os.environ.get("VALHALLA_URL") or SOURCES["valhalla"].url).rstrip("/")


def _reader(raw: bytes) -> shapefile.Reader:
    archive = zipfile.ZipFile(io.BytesIO(raw))
    names = {n.rsplit(".", 1)[-1]: n for n in archive.namelist()}
    return shapefile.Reader(**{part: io.BytesIO(archive.read(names[part])) for part in ("shp", "dbf", "shx")})


def _feature_collection(ids: list[str], geoms: np.ndarray, props: list[dict[str, Any]]) -> bytes:
    features = [
        {"type": "Feature", "id": i, "properties": p, "geometry": g.__geo_interface__}
        for i, g, p in zip(ids, geoms, props, strict=True)
        if g is not None and not g.is_empty
    ]
    return json.dumps({"type": "FeatureCollection", "features": features}, separators=(",", ":")).encode()


def _simplified(geoms: list[Any], tolerance: float, digits: int) -> np.ndarray:
    simple = shapely.coverage_simplify(np.array(geoms, dtype=object), tolerance)
    return shapely.transform(simple, lambda coords: np.round(coords, digits))


def zcta_shapes_from(raw: bytes, zctas: set[str]) -> bytes:
    """A state's ZCTA shapes as GeoJSON (feature id and ``zcta`` property = the ZCTA)."""
    reader = _reader(raw)
    picked = [i for i, rec in enumerate(reader.iterRecords(fields=["ZCTA5CE20"])) if rec[0] in zctas]
    ids = [reader.record(i)["ZCTA5CE20"] for i in picked]
    geoms = [shape(reader.shape(i).__geo_interface__) for i in picked]
    return _feature_collection(ids, _simplified(geoms, ZCTA_TOLERANCE, 4), [{"zcta": z} for z in ids])


def county_shapes_from(raw: bytes, diabetes: dict[str, float]) -> bytes:
    """Every county as GeoJSON with ``geoid``, ``name``, ``state`` and ``diabetes_pct``."""
    reader = _reader(raw)
    ids, geoms, props = [], [], []
    for rec in reader.iterShapeRecords():
        geoid = rec.record["GEOID"]
        ids.append(geoid)
        geoms.append(shape(rec.shape.__geo_interface__))
        props.append(
            {
                "geoid": geoid,
                "name": rec.record["NAMELSAD"],
                "state": rec.record["STUSPS"],
                "diabetes_pct": diabetes.get(geoid),
            }
        )
    return _feature_collection(ids, _simplified(geoms, COUNTY_TOLERANCE, 3), props)


async def zcta_shapes(state: str) -> bytes:
    st = resolve_state(state)

    async def build() -> bytes:
        async with client() as http:
            raw = await cache.blob(
                "census-cb-zcta-2020-500k",
                lambda: download(http, SOURCES["zcta_shapes"].url, no_report, "ZCTA shapes"),
            )
        zctas = set((await state_zctas(st.abbr))["zcta"])
        return await asyncio.to_thread(zcta_shapes_from, raw, zctas)

    return await cache.blob(f"map-zcta-shapes-{st.abbr}-v1", build)


async def _county_diabetes() -> dict[str, float]:
    async with client() as http:
        response = await get(
            http,
            f"{SOURCES['places_county'].url}.json",
            params={
                "$select": "locationid,data_value",
                "measureid": "DIABETES",
                "datavaluetypeid": "CrdPrv",
                "$limit": 5000,
            },
        )
    return {r["locationid"]: float(r["data_value"]) for r in response.json() if r.get("data_value")}


async def county_shapes() -> bytes:
    async def build() -> bytes:
        async with client() as http:
            raw = await cache.blob(
                "census-cb-county-2024-20m",
                lambda: download(http, SOURCES["county_shapes"].url, no_report, "county shapes"),
            )
        return await asyncio.to_thread(county_shapes_from, raw, await _county_diabetes())

    return await cache.blob("map-county-shapes-v1", build)


# ---------------------------------------------------------------- drive times


def _key(*parts: Any) -> str:
    return hashlib.sha256(json.dumps(parts, sort_keys=True).encode()).hexdigest()[:20]


def isochrone_request(lat: float, lon: float) -> dict[str, Any]:
    return {
        "locations": [{"lat": lat, "lon": lon}],
        "costing": "auto",
        "contours": [{"time": m} for m in MINUTES],
        "polygons": True,
        "denoise": 0.5,
        "generalize": 150,
    }


async def isochrones(lat: float, lon: float) -> bytes:
    """Areas reachable by car within 15, 30, 45 and 60 minutes (GeoJSON, ``minutes`` property)."""
    lat, lon = round(lat, 4), round(lon, 4)

    async def fetch() -> bytes:
        async with client() as http:
            # POST: the server reads a "+" in a GET query string literally.
            response = await http.post(f"{valhalla_url()}/isochrone", json=isochrone_request(lat, lon))
        response.raise_for_status()
        collection = response.json()
        for feature in collection.get("features") or []:
            props = feature.get("properties") or {}
            feature["properties"] = {"minutes": int(props.get("contour") or 0)}
        return json.dumps(collection, separators=(",", ":")).encode()

    return await cache.blob(f"valhalla-isochrone-{_key(lat, lon)}", fetch)


def _km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    p1, p2 = np.radians(lat1), np.radians(lat2)
    a = np.sin((p2 - p1) / 2) ** 2 + np.cos(p1) * np.cos(p2) * np.sin(np.radians(lon2 - lon1) / 2) ** 2
    return float(2 * 6371 * np.arcsin(np.sqrt(min(1.0, a))))


async def drive_times(origin: dict[str, float], targets: list[dict[str, Any]]) -> dict[str, float | None]:
    """Minutes by car from ``origin`` to each target (``{id, lat, lon}``); None when out of reach."""
    targets = targets[:MAX_TARGETS]
    reachable = [t for t in targets if _km(origin["lat"], origin["lon"], t["lat"], t["lon"]) <= MAX_LEG_KM]
    out: dict[str, float | None] = {str(t["id"]): None for t in targets}
    if not reachable:
        return out
    body = {
        "sources": [{"lat": origin["lat"], "lon": origin["lon"]}],
        "targets": [{"lat": t["lat"], "lon": t["lon"]} for t in reachable],
        "costing": "auto",
    }

    async def fetch() -> bytes:
        async with client() as http:
            response = await http.post(f"{valhalla_url()}/sources_to_targets", json=body)
        response.raise_for_status()
        return response.content

    raw = await cache.blob(f"valhalla-matrix-{_key(body)}", fetch)
    legs = (json.loads(raw).get("sources_to_targets") or [[]])[0]
    for target, leg in zip(reachable, legs, strict=False):
        seconds = (leg or {}).get("time")
        out[str(target["id"])] = round(seconds / 60, 1) if seconds is not None else None
    return out
