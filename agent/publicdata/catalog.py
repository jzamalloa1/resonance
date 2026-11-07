"""The public datasets Resonance uses, with publisher and vintage.

One entry per source. Fetch tools cite these ids in their results, the data
room lists them, and provenance chips show ``name · vintage``. Every URL was
probed on 2026-11-01 (docs/DATA-SOURCES.md).
"""

from __future__ import annotations

from dataclasses import asdict, dataclass


@dataclass(frozen=True)
class Source:
    id: str
    name: str
    publisher: str
    vintage: str
    geography: str
    url: str
    note: str = ""

    def cite(self) -> str:
        return f"{self.publisher} {self.name} ({self.vintage})"

    def as_dict(self) -> dict[str, str]:
        return asdict(self)


SOURCES: dict[str, Source] = {
    s.id: s
    for s in [
        Source(
            id="places",
            name="PLACES: Local Data for Better Health",
            publisher="CDC",
            vintage="2025 release",
            geography="ZCTA",
            url="https://data.cdc.gov/resource/kee5-23sr",
            note="Model-based estimates of adult health measures (crude prevalence, %).",
        ),
        Source(
            id="acs",
            name="American Community Survey 5-year estimates",
            publisher="U.S. Census Bureau",
            vintage="2020-2024",
            geography="ZCTA",
            url="https://api.census.gov/data/2024/acs/acs5",
            note="Age, income, language spoken at home, insurance coverage.",
        ),
        Source(
            id="partd",
            name="Medicare Part D Prescribers by Provider and Drug",
            publisher="CMS",
            vintage="2024",
            geography="prescriber (NPI)",
            url="https://data.cms.gov/data-api/v1/dataset/9552739e-3d05-4c1b-8eff-ecabf391e2e5/data",
            note="Medicare Part D claims per prescriber and drug; counts under 11 are suppressed by CMS.",
        ),
        Source(
            id="partd_provider",
            name="Medicare Part D Prescribers by Provider",
            publisher="CMS",
            vintage="2024",
            geography="prescriber (NPI)",
            url="https://data.cms.gov/data-api/v1/dataset/14d8e8a9-7e9b-4370-a044-bf97c46b4b44/data",
            note="Practice ZIP code and rural-urban (RUCA) code per prescriber.",
        ),
        Source(
            id="hpsa",
            name="Health Professional Shortage Areas: Primary Care",
            publisher="HRSA",
            vintage="current designations",
            geography="county / census tract",
            url="https://data.hrsa.gov/DataDownload/DD_Files/BCD_HPSA_FCT_DET_PC.csv",
            note="Designated shortage areas, summarized per county.",
        ),
        Source(
            id="svi",
            name="Social Vulnerability Index",
            publisher="CDC/ATSDR",
            vintage="2022",
            geography="county",
            url="https://svi.cdc.gov/Documents/Data/2022/csv/states_counties/",
            note="Percentile ranks, 0 (least vulnerable) to 1 (most).",
        ),
        Source(
            id="gazetteer",
            name="ZCTA Gazetteer",
            publisher="U.S. Census Bureau",
            vintage="2024",
            geography="ZCTA",
            url="https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2024_Gazetteer/2024_Gaz_zcta_national.zip",
            note="Internal point (lat/lon) and land area per ZCTA.",
        ),
        Source(
            id="zcta_county",
            name="ZCTA to County Relationship File",
            publisher="U.S. Census Bureau",
            vintage="2020",
            geography="ZCTA x county",
            url="https://www2.census.gov/geo/docs/maps-data/data/rel2020/zcta520/tab20_zcta520_county20_natl.txt",
            note="Each ZCTA is assigned to the county holding most of its land.",
        ),
        Source(
            id="places_county",
            name="PLACES: Local Data for Better Health, County Data",
            publisher="CDC",
            vintage="2025 release",
            geography="county",
            url="https://data.cdc.gov/resource/swc5-untb",
            note="Diagnosed diabetes (crude %) per county: the map's national backdrop.",
        ),
        Source(
            id="zcta_shapes",
            name="Cartographic Boundary Files: ZIP Code Tabulation Areas, 1:500,000",
            publisher="U.S. Census Bureau",
            vintage="2020",
            geography="ZCTA",
            url="https://www2.census.gov/geo/tiger/GENZ2020/shp/cb_2020_us_zcta520_500k.zip",
            note="ZIP-area shapes, simplified for the map without gaps between neighbors.",
        ),
        Source(
            id="county_shapes",
            name="Cartographic Boundary Files: Counties, 1:20,000,000",
            publisher="U.S. Census Bureau",
            vintage="2024",
            geography="county",
            url="https://www2.census.gov/geo/tiger/GENZ2024/shp/cb_2024_us_county_20m.zip",
            note="County shapes for the national backdrop and state outlines.",
        ),
        Source(
            id="valhalla",
            name="Valhalla routing on OpenStreetMap",
            publisher="FOSSGIS e.V. / OpenStreetMap contributors",
            vintage="live",
            geography="road network",
            url="https://valhalla1.openstreetmap.de",
            note="Drive-time areas and times by car (public demo server, fair use; cached).",
        ),
    ]
}


def cite(*ids: str) -> list[dict[str, str]]:
    """Source records for a tool result's ``sources`` field."""
    return [SOURCES[i].as_dict() for i in ids]


if __name__ == "__main__":
    # The browser's copy (web/src/lib/generated/sources.json): `make generated`.
    import json

    print(json.dumps({i: {k: v for k, v in s.as_dict().items() if k != "note"} for i, s in SOURCES.items()}, indent=2))
