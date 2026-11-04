"""Public-data parsing and caching, offline: every parser runs on small fixtures
shaped like the live responses (probed 2026-11-01)."""

import pandas as pd
import pytest
from publicdata import access, acs, cache, geo, partd, places
from publicdata.catalog import SOURCES, cite
from publicdata.states import state


def test_state_lookup():
    assert state("tx").fips == "48"
    assert state("Louisiana").abbr == "LA"
    with pytest.raises(ValueError):
        state("Atlantis")


def test_every_source_cites_publisher_and_vintage():
    for source in SOURCES.values():
        assert source.publisher and source.vintage and source.url.startswith("https://")
    assert cite("places")[0]["vintage"] == "2025 release"


def test_places_shape():
    rows = [
        {"zcta5": "75001", "totalpopulation": "16528", "totalpop18plus": "14513", "diabetes_crudeprev": "7.3"},
        {"zcta5": "501", "totalpopulation": "10", "totalpop18plus": "8", "diabetes_crudeprev": ""},
    ]
    frame = places._shape(rows)
    assert list(frame["zcta"]) == ["75001", "00501"]
    assert frame.loc[0, "diabetes_pct"] == 7.3
    assert pd.isna(frame.loc[1, "diabetes_pct"])
    assert "obesity_pct" in frame.columns  # absent from the response, still a column


def test_acs_shape_masks_sentinels_and_sums_age_bands():
    header = [*acs.DETAILED, acs.ZCTA_GEO]
    values = {c: "0" for c in acs.DETAILED} | {"B01001_001E": "1000", "B19013_001E": "-666666666"}
    for c in acs.AGE_45_64:
        values[c] = "25"  # 10 cells × 25 = 250 of 1,000
    values |= {"C16001_001E": "900", "C16001_003E": "450"}
    detailed = [header, [*(values[c] for c in acs.DETAILED), "78501"]]
    subject = [[*acs.SUBJECT, acs.ZCTA_GEO], ["21.5", "38.0", "78501"]]
    row = acs._shape(detailed, subject).iloc[0]
    assert row["zcta"] == "78501"
    assert row["age_45_64_pct"] == 25.0
    assert row["spanish_at_home_pct"] == 50.0
    assert pd.isna(row["median_income"])  # the API's "not available" sentinel
    assert row["uninsured_pct"] == 21.5 and row["medicaid_pct"] == 38.0


def test_acs_requires_a_key(monkeypatch):
    monkeypatch.delenv("CENSUS_API_KEY", raising=False)
    with pytest.raises(RuntimeError, match="CENSUS_API_KEY"):
        acs._key()


def test_partd_filters_use_the_in_operator():
    params = partd._filters("TX", partd.drug_class("GLP-1").generics)
    assert ("filter[g][condition][operator]", "IN") in params
    assert ("filter[g][condition][value][]", "Tirzepatide") in params
    assert ("filter[st][condition][value]", "TX") in params


def _claim(npi, generic, brand, claims, benes=""):
    return {
        "Prscrbr_NPI": npi,
        "Prscrbr_Last_Org_Name": "Doe",
        "Prscrbr_First_Name": "Ann",
        "Prscrbr_City": "Austin",
        "Prscrbr_Type": "Endocrinology",
        "Brnd_Name": brand,
        "Gnrc_Name": generic,
        "Tot_Clms": str(claims),
        "Tot_30day_Fills": "1",
        "Tot_Drug_Cst": "10",
        "Tot_Benes": benes,
        "GE65_Tot_Clms": "",
    }


def test_partd_by_prescriber_sums_the_class():
    long = partd._shape_claims(
        [
            _claim("1", "Semaglutide", "Ozempic", 120, "30"),
            _claim("1", "Tirzepatide", "Mounjaro", 40),
            _claim("2", "Dulaglutide", "Trulicity", 15, "12"),
        ]
    ).assign(zip5=["78701", "78701", "78702"])
    one = partd.by_prescriber(long).set_index("npi")
    assert one.loc["1", "class_claims"] == 160
    assert one.loc["1", "top_brand"] == "Ozempic"
    assert one.loc["1", "molecules"] == 2
    assert one.loc["1", "class_beneficiaries"] == 30  # the suppressed count stays out
    assert pd.isna(partd._shape_claims([_claim("3", "Exenatide", "Byetta", 11)]).loc[0, "beneficiaries"])


def test_crosswalk_picks_the_county_with_most_land():
    raw = (
        b"OID_ZCTA5_20|GEOID_ZCTA5_20|NAMELSAD_ZCTA5_20|AREALAND_ZCTA5_20|AREAWATER_ZCTA5_20|MTFCC_ZCTA5_20|"
        b"CLASSFP_ZCTA5_20|FUNCSTAT_ZCTA5_20|OID_COUNTY_20|GEOID_COUNTY_20|NAMELSAD_COUNTY_20|AREALAND_COUNTY_20|"
        b"AREAWATER_COUNTY_20|MTFCC_COUNTY_20|CLASSFP_COUNTY_20|FUNCSTAT_COUNTY_20|AREALAND_PART|AREAWATER_PART\n"
        b"|78501||||||||48215|Hidalgo County||||||900|0\n"
        b"|78501||||||||48061|Cameron County||||||100|0\n"
        b"||||||||1|01003|Baldwin County||||||5|0\n"
    )
    frame = geo._parse_crosswalk(raw)
    assert len(frame) == 1
    row = frame.iloc[0]
    assert (row["county_fips"], row["state_fips"], row["county_share"]) == ("48215", "48", 0.9)


def test_hpsa_keeps_designated_area_shortages_only():
    raw = (
        b"HPSA Status,Designation Type,HPSA Score,HPSA Component Type Description,Common State County FIPS Code\n"
        b"Designated,Geographic HPSA,14,Single County,48215\n"
        b"Designated,HPSA Population,19,Census Tract,48215\n"
        b"Withdrawn,Geographic HPSA,20,Single County,48061\n"
        b"Designated,Federally Qualified Health Center,25,Unknown,48141\n"
    )
    frame = access._parse_hpsa(raw).set_index("county_fips")
    assert list(frame.index) == ["48215"]
    assert bool(frame.loc["48215", "hpsa_whole_county"]) and frame.loc["48215", "hpsa_max_score"] == 19


async def test_cache_builds_once(tmp_path, monkeypatch):
    monkeypatch.setenv("RESONANCE_CACHE_DIR", str(tmp_path))
    calls = 0

    async def build():
        nonlocal calls
        calls += 1
        return pd.DataFrame({"zcta": ["75001"], "value": [1.5]})

    first, hit_first = await cache.frame("test/key", build)
    second, hit_second = await cache.frame("test/key", build)
    assert (hit_first, hit_second, calls) == (False, True, 1)
    pd.testing.assert_frame_equal(first, second)
    assert (tmp_path / "test-key.parquet").exists()


async def test_slow_cms_requests_send_a_heartbeat(monkeypatch):
    import asyncio
    from types import SimpleNamespace

    monkeypatch.setattr(partd, "HEARTBEAT", 0.05)

    async def slow_get(http, url, *, params=None, attempts=4):
        await asyncio.sleep(0.12)
        if url.endswith("/stats"):
            return SimpleNamespace(json=lambda: {"found_rows": 3})
        return SimpleNamespace(json=lambda: [{"Tot_Clms": "20"}] * 3)

    monkeypatch.setattr(partd, "get", slow_get)
    seen = []

    async def report(step, pct=None, detail=None):
        seen.append(detail)

    rows = await partd._paged("https://x/data", [], "Part D", report, count_claims=True)
    assert len(rows) == 3
    assert seen[0] == "asking CMS how many rows"
    assert any("waiting on CMS" in d for d in seen)
    assert seen[-1] == "page 1/1 · 0k claims"
