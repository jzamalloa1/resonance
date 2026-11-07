import type { ChartData, ChartSpec } from "./spec";

/**
 * One example of every chart kind, with made-up but plausible rows: the
 * styleboard gallery and scripts/verify-charts.ts draw them. Seeded, so
 * every render is the same.
 */

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

function weeks(n: number, start = "2025-11-03"): string[] {
  const t0 = new Date(`${start}T00:00:00Z`).getTime();
  return Array.from({ length: n }, (_, i) => new Date(t0 + i * 7 * 86400000).toISOString().slice(0, 10));
}

export interface Sample {
  spec: ChartSpec;
  data: ChartData;
  sources?: string[];
}

function trend(): Sample {
  const r = rng(7);
  const dates = weeks(30);
  const rows: unknown[][] = dates.map((d, i) => {
    const base = 180 + i * 6 + Math.sin(i / 3) * 14 + r() * 10;
    return i < 24
      ? [d, Math.round(base), null, null, null]
      : [d, null, Math.round(base), Math.round(base * 0.9), Math.round(base * 1.1)];
  });
  rows[23][2] = rows[23][1];
  rows[23][3] = rows[23][1];
  rows[23][4] = rows[23][1];
  return {
    spec: {
      kind: "line",
      title: "Velarin new prescriptions per week, Texas",
      subtitle: "Six-week forecast with an 80% interval",
      x: "week",
      y: ["nbrx", "forecast"],
      dashed: ["forecast"],
      band: { lower: "lower", upper: "upper", label: "80% interval" },
      split: dates[23],
      labels: { nbrx: "NBRx", forecast: "Forecast" },
      sources: ["brand"],
    },
    data: { columns: ["week", "nbrx", "forecast", "lower", "upper"], rows },
  };
}

function counties(): Sample {
  const names = [
    "Harris",
    "Dallas",
    "Bexar",
    "Tarrant",
    "Hidalgo",
    "Travis",
    "El Paso",
    "Cameron",
    "Collin",
    "Fort Bend",
  ];
  const r = rng(3);
  return {
    spec: {
      kind: "bar",
      orientation: "horizontal",
      title: "Untapped prescribers by county",
      subtitle: "High GLP-1 class volume, no Velarin yet",
      x: "county",
      y: "untapped",
      sort: "desc",
      highlight: ["Hidalgo", "Cameron"],
      sources: ["partd", "brand"],
    },
    data: { columns: ["county", "untapped"], rows: names.map((n) => [n, Math.round(20 + r() * 140)]) },
  };
}

function specialty(): Sample {
  const groups = ["Endocrinology", "Family medicine", "Internal medicine", "Nurse practitioner", "Cardiology"];
  const r = rng(11);
  return {
    spec: {
      kind: "bar",
      title: "Share of GLP-1 class by specialty",
      x: "specialty",
      y: ["velarin", "competitors"],
      units: { velarin: "share", competitors: "share" },
      labels: { velarin: "Velarin", competitors: "Other GLP-1s" },
      sources: ["partd", "brand"],
    },
    data: {
      columns: ["specialty", "velarin", "competitors"],
      rows: groups.map((g) => {
        const v = 0.05 + r() * 0.2;
        return [g, Math.round(v * 1000) / 1000, Math.round((0.3 + r() * 0.4) * 1000) / 1000];
      }),
    },
  };
}

function quadrant(): Sample {
  const r = rng(42);
  const rows: unknown[][] = [];
  for (let i = 0; i < 420; i++) {
    const need = 6 + r() * 14 + (r() > 0.85 ? 4 : 0);
    const res = Math.max(10, 60 + (need - 12) * 4 + (r() - 0.5) * 120);
    rows.push([
      String(75000 + i * 7).padStart(5, "0"),
      `ZIP ${75000 + i * 7}`,
      Math.round(need * 10) / 10,
      Math.round(res),
      Math.round(200 + r() * 3000),
    ]);
  }
  return {
    spec: {
      kind: "quadrant",
      title: "Need vs. resonance by ZIP area",
      subtitle: "Bottom right: high need, Velarin not landing yet",
      x: "diabetes_pct",
      y: "resonance_index",
      size: "diabetic_adults",
      key: "zcta",
      link: "zcta",
      label: "name",
      quadrant: { y: 100 },
      labels: {
        diabetes_pct: "Diagnosed diabetes",
        resonance_index: "Resonance",
        diabetic_adults: "Adults with diabetes",
      },
      units: { diabetes_pct: "%", resonance_index: "index" },
      sources: ["places", "brand"],
    },
    data: { columns: ["zcta", "name", "diabetes_pct", "resonance_index", "diabetic_adults"], rows },
  };
}

function radar(): Sample {
  return {
    spec: {
      kind: "radar",
      title: "ZIP 78501 against the top-resonating areas",
      label: "area",
      dims: ["diabetes_pct", "age_45_64_pct", "endos_within_30mi", "class_openness", "uninsured_pct"],
      labels: {
        diabetes_pct: "Diabetes %",
        age_45_64_pct: "Age 45–64 %",
        endos_within_30mi: "Endocrinologists",
        class_openness: "Class openness",
        uninsured_pct: "Uninsured %",
      },
      sources: ["places", "acs", "partd"],
    },
    data: {
      columns: ["area", "diabetes_pct", "age_45_64_pct", "endos_within_30mi", "class_openness", "uninsured_pct"],
      rows: [
        ["ZIP 78501", 17.2, 23.1, 9, 0.61, 27],
        ["Top-resonating median", 12.4, 26.8, 31, 0.74, 14],
      ],
    },
  };
}

function parallel(): Sample {
  const r = rng(5);
  const rows: unknown[][] = Array.from({ length: 40 }, (_, i) => [
    String(77000 + i * 13),
    Math.round((8 + r() * 12) * 10) / 10,
    Math.round(r() * 40),
    Math.round(r() * 100) / 100,
    Math.round(40 + r() * 140),
  ]);
  return {
    spec: {
      kind: "parallel",
      title: "Focus areas across the drivers",
      key: "zcta",
      link: "zcta",
      dims: ["diabetes_pct", "endos_within_30mi", "class_openness", "resonance_index"],
      highlight: ["77013", "77026"],
      labels: {
        diabetes_pct: "Diabetes %",
        endos_within_30mi: "Endos ≤30 mi",
        class_openness: "Openness",
        resonance_index: "Resonance",
      },
    },
    data: { columns: ["zcta", "diabetes_pct", "endos_within_30mi", "class_openness", "resonance_index"], rows },
  };
}

function funnel(): Sample {
  return {
    spec: {
      kind: "sankey",
      title: "Hub enrollments to starts, last 26 weeks",
      source: "from",
      target: "to",
      value: "patients",
      sources: ["brand"],
    },
    data: {
      columns: ["from", "to", "patients"],
      rows: [
        ["Enrolled", "Benefits verified", 4210],
        ["Enrolled", "Abandoned", 610],
        ["Benefits verified", "Approved", 3120],
        ["Benefits verified", "Denied", 480],
        ["Approved", "Started", 2640],
        ["Approved", "Abandoned", 480],
      ],
    },
  };
}

function treemap(): Sample {
  const r = rng(9);
  const rows: unknown[][] = [];
  for (const [g, names] of [
    ["Endocrinology", ["Houston", "Dallas", "San Antonio"]],
    ["Primary care", ["Houston", "Dallas", "San Antonio", "Austin", "RGV"]],
    ["Nurse practitioners", ["Houston", "RGV", "El Paso"]],
  ] as const) {
    for (const n of names) rows.push([g, `${n}`, Math.round(200 + r() * 1800)]);
  }
  return {
    spec: {
      kind: "treemap",
      title: "Class claims by specialty and metro",
      series: "specialty",
      label: "metro",
      value: "claims",
      sources: ["partd"],
    },
    data: { columns: ["specialty", "metro", "claims"], rows },
  };
}

function heatmap(): Sample {
  const r = rng(13);
  const regions = ["Houston", "DFW", "San Antonio", "Austin", "RGV", "El Paso"];
  const dates = weeks(12, "2026-08-03");
  const rows: unknown[][] = [];
  for (const d of dates) for (const g of regions) rows.push([d, g, Math.round(r() * 60 + 10)]);
  return {
    spec: {
      kind: "heatmap",
      title: "Rep calls per week by region",
      x: "week",
      y: "region",
      value: "calls",
      sources: ["brand"],
    },
    data: { columns: ["week", "region", "calls"], rows },
  };
}

function table(): Sample {
  return {
    spec: {
      kind: "table",
      title: "Top five untapped areas",
      dims: ["zcta", "county", "opportunity_pct", "diabetic_adults"],
      labels: { zcta: "ZIP", opportunity_pct: "Opportunity", diabetic_adults: "Adults with diabetes" },
      units: { opportunity_pct: "index" },
    },
    data: {
      columns: ["zcta", "county", "opportunity_pct", "diabetic_adults"],
      rows: [
        ["78501", "Hidalgo", 98, 6120],
        ["77026", "Harris", 97, 2830],
        ["78520", "Cameron", 96, 7410],
        ["79905", "El Paso", 94, 2210],
        ["77013", "Harris", 93, 1980],
      ],
    },
  };
}

export const SAMPLES: Sample[] = [
  trend(),
  counties(),
  specialty(),
  quadrant(),
  radar(),
  parallel(),
  funnel(),
  treemap(),
  heatmap(),
  table(),
];
