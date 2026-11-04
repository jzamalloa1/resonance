"""ChartSpec: how the agent describes a chart (the Python twin of web/src/lib/charts/spec.ts).

The agent names the columns and the chart's job; the rows come from a table in
the sandbox that ``render_chart`` reads, suppresses and publishes as an
artifact. Both twins are checked against tests/fixtures/chart-specs.json.
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

Kind = Literal[
    "bar", "line", "area", "scatter", "quadrant", "radar", "parallel", "sankey", "treemap", "heatmap", "table"
]
Column = Field(min_length=1, max_length=80)


class Band(BaseModel):
    model_config = ConfigDict(extra="forbid")
    lower: str = Column
    upper: str = Column
    label: str | None = Field(default=None, max_length=60)


class Quadrant(BaseModel):
    model_config = ConfigDict(extra="forbid")
    x: float | None = Field(default=None, description="Where the x axis splits (default: the median)")
    y: float | None = Field(default=None, description="Where the y axis splits (default: the median)")
    labels: tuple[str, str, str, str] | None = Field(
        default=None, description="Corner labels: top-left, top-right, bottom-left, bottom-right"
    )
    focus: Literal["tl", "tr", "bl", "br"] | None = Field(default=None, description="The quadrant to emphasize")


class ChartSpec(BaseModel):
    """A chart: its kind, title and which columns play which part."""

    model_config = ConfigDict(extra="forbid")

    kind: Kind = Field(
        description=(
            "bar (compare categories), line/area (change over time), scatter, quadrant (two measures split "
            "into four groups), radar (a few entities across 3+ measures), parallel (many entities across "
            "measures), sankey (flows), treemap (part-to-whole), heatmap (two categories × a value), table"
        )
    )
    title: str = Field(min_length=1, max_length=120, description="What the chart shows, in plain words")
    subtitle: str | None = Field(default=None, max_length=200)
    x: str | None = Field(default=None, description="Category, time or numeric column on the horizontal axis")
    y: str | list[str] | None = Field(default=None, description="Measure column, or several (one series each)")
    series: str | None = Field(default=None, description="Long format: the column whose values name the series")
    size: str | None = Field(default=None, description="Bubble size column (scatter, quadrant)")
    key: str | None = Field(default=None, description="An id per row (ZCTA or NPI), to link points to the map")
    link: Literal["zcta", "npi"] | None = Field(default=None, description="What `key` holds")
    label: str | None = Field(default=None, description="A display name per row")
    value: str | None = Field(default=None, description="The measure of a sankey link, treemap leaf or heatmap cell")
    source: str | None = Field(default=None, description="Sankey: the from-node column")
    target: str | None = Field(default=None, description="Sankey: the to-node column")
    dims: list[str] | None = Field(default=None, max_length=12, description="Radar/parallel axes; table columns")
    band: Band | None = Field(default=None, description="Line/area: an uncertainty band between two columns")
    split: str | float | None = Field(default=None, description="Line/area: the x value where the forecast starts")
    dashed: list[str] | None = Field(default=None, max_length=8, description="Line/area: columns drawn dashed")
    quadrant: Quadrant | None = None
    orientation: Literal["vertical", "horizontal"] | None = None
    stacked: bool | None = None
    highlight: list[str] | None = Field(default=None, max_length=50, description="Categories or keys to emphasize")
    sort: Literal["asc", "desc"] | None = None
    limit: int | None = Field(default=None, ge=1, le=5000)
    labels: dict[str, str] | None = Field(default=None, description="Display names by column")
    units: dict[str, str] | None = Field(
        default=None, description='Units by column: "%", "share" (0-1 shown as %), "$", "index", or a short unit'
    )
    note: str | None = Field(default=None, max_length=300, description="A footnote: method, caveats")
    sources: list[str] | None = Field(default=None, max_length=12, description="Catalog ids, e.g. ['places', 'brand']")


REQUIRED: dict[str, tuple[str, ...]] = {
    "bar": ("x", "y"),
    "line": ("x", "y"),
    "area": ("x", "y"),
    "scatter": ("x", "y"),
    "quadrant": ("x", "y"),
    "radar": ("dims", "label"),
    "parallel": ("dims",),
    "sankey": ("source", "target", "value"),
    "treemap": ("label", "value"),
    "heatmap": ("x", "y", "value"),
    "table": (),
}


def ys(spec: ChartSpec) -> list[str]:
    return [] if spec.y is None else [spec.y] if isinstance(spec.y, str) else list(spec.y)


def columns_of(spec: ChartSpec) -> list[str]:
    """Every column the spec names, in a stable order."""
    out: list[str] = []
    singles = [spec.x, spec.series, spec.size, spec.key, spec.label, spec.value, spec.source, spec.target]
    for c in [*singles, *ys(spec), *(spec.dims or []), *(spec.dashed or [])]:
        if c and c not in out:
            out.append(c)
    if spec.band:
        out += [c for c in (spec.band.lower, spec.band.upper) if c not in out]
    return out


def check_spec(spec: ChartSpec, columns: list[str]) -> list[str]:
    """Problems that would stop the spec from drawing a table with these columns (empty when it can)."""
    problems = [f'{spec.kind} needs "{f}"' for f in REQUIRED[spec.kind] if getattr(spec, f) is None]
    if spec.kind == "radar" and len(spec.dims or []) < 3:
        problems.append("radar needs at least 3 dims")
    if spec.kind == "parallel" and len(spec.dims or []) < 2:
        problems.append("parallel needs at least 2 dims")
    have = set(columns)
    problems += [f'no column "{c}"' for c in columns_of(spec) if c not in have]
    if spec.series and len(ys(spec)) > 1:
        problems.append('use either several "y" columns or "series", not both')
    return problems
