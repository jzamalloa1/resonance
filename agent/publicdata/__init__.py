"""Public data, fetched in the agent process.

The LangSmith sandbox can reach package registries only (docs/SPIKES.md, e),
so every public source is downloaded here, cached on disk, and handed to the
sandbox as files by the fetch tools (tools/publicdata.py). The demo-pack
generator (data/demo/) builds on the same functions.

Modules: ``places`` (CDC PLACES), ``acs`` (Census), ``partd`` (CMS Part D),
``access`` (HRSA shortage areas, CDC SVI), ``geo`` (ZCTA ↔ county, centroids).
``catalog`` names each source with its vintage.
"""
