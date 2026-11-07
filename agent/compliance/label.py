"""LabelGuard's checker: text that points outreach outside the product's label.

The label comes from the user's memories: a hard constraint of type ``label``
(compliance/constraints.py) gives the indication and the youngest approved
age. The checker is a lexicon, not a model: deterministic, instant and the same
everywhere it runs — the lead's middleware (middleware/label_guard.py), the
draft tool, and the bridge's ``/label-check`` behind the MLR card's live check.

What it finds:

- **age**: people under the label's minimum age ("teens", "pediatric",
  "ages 12-17", "under 18");
- **indication**: conditions outside a type 2 diabetes label (type 1,
  prediabetes, gestational diabetes, weight loss alone, PCOS, fatty liver);
- **claim**: wording MLR would need substantiated ("cures", "no side
  effects", "safer than"). Claims warn; they never block.

A mention negated earlier in its sentence ("not for children", "excluding
pediatric clinics") is fair balance, not promotion, and passes. In ``prose``
mode (the agent's own replies) a sentence is only checked when it is about
outreach — "18% of residents are under 18" describes an area, "invite teens to
screenings" targets them. In ``material`` mode every sentence counts.
"""

from __future__ import annotations

import re
from collections.abc import Iterable, Mapping
from dataclasses import asdict, dataclass
from typing import Any, Literal

Mode = Literal["prose", "material"]


@dataclass(frozen=True)
class Label:
    indication: str
    min_age: int | None = 18
    product: str | None = None

    @property
    def type2(self) -> bool:
        text = self.indication.lower()
        return bool(re.search(r"type\s*(2|ii|two)\b|\bt2d", text))

    def summary(self) -> str:
        who = f"adults {self.min_age}+" if self.min_age else "patients"
        name = f"{self.product}: " if self.product else ""
        return f"{name}{who} with {self.indication}"


@dataclass(frozen=True)
class Finding:
    kind: Literal["age", "indication", "claim"]
    severity: Literal["block", "warn"]
    term: str
    reason: str
    excerpt: str
    start: int
    end: int
    field: str | None = None

    def as_dict(self) -> dict[str, Any]:
        return asdict(self)


def labels_from(rules: Iterable[Mapping[str, Any]]) -> list[Label]:
    """The label rules among a user's constraint rules."""
    out: list[Label] = []
    for rule in rules:
        if rule.get("type") != "label" or not rule.get("indication"):
            continue
        age = rule.get("min_age")
        out.append(
            Label(
                indication=str(rule["indication"]),
                min_age=int(age) if isinstance(age, int | float) and age > 0 else None,
                product=str(rule["product"]) if rule.get("product") else None,
            )
        )
    return out


# ---------------------------------------------------------------- lexicon

_NEGATION = re.compile(
    r"\b(not|never|no|non|nor|avoid\w*|exclud\w*|except\w*|without|off[- ]label|outside|"
    r"isn['’]t|aren['’]t|don['’]t|doesn['’]t|won['’]t|can['’]t|cannot|shouldn['’]t|"
    r"rather than|instead of|skip\w*|remov\w*|filter\w* out|other than|neither|contraindicated)\b",
    re.IGNORECASE,
)

_OUTREACH = re.compile(
    r"\b(target\w*|reach\w*|outreach|focus\w*|campaign\w*|promot\w*|recommend\w*|prioriti[sz]\w*|"
    r"engag\w*|invit\w*|screen\w*|enrol\w*|educat\w*|market\w*|advertis\w*|messag\w*|detail\w*|"
    r"sampl\w*|events?|partner\w*|visit\w*|call on|approach\w*|recruit\w*|prescrib\w*|switch\w*|"
    r"start\w* (?:on|them on)|offer\w*|materials?|flyers?|posters?|ads?)\b",
    re.IGNORECASE,
)

_AGE_WORDS = re.compile(
    r"\b(pa?ediatrics?|pa?ediatricians?|children|child|childhood|kids?|adolescen(?:ts?|ce)|teen(?:agers?|s)?|"
    r"youths?|minors|juveniles?|infants?|toddlers?|school[- ]age[d]?|"
    r"(?:high|middle|elementary|primary)[- ]school(?:ers|s| students)?)\b",
    re.IGNORECASE,
)
#: A number after "under" is an age unless a unit follows it ("under 15 minutes").
_NOT_AGE_UNIT = (
    r"(?![\d,%]|\.\d)(?!\s*(?:%|percent|min\w*|mi\b|miles?|hours?|hrs?|km|kilomet\w*|days?|weeks?|months?|"
    r"dollars?|k\b|thousand|people|patients|prescri\w*|claims|areas?|zips?|clinics?|doctors?|endo\w*|"
    r"visits?|calls?|sites?|counties|percentile))"
)
_UNDER = re.compile(
    r"\b(?:under|below|younger than|less than)\s+(?:the\s+)?(?:age\s+(?:of\s+)?)?(\d{1,2})\b" + _NOT_AGE_UNIT, re.I
)
_RANGE = re.compile(r"\b(?:ages?|aged)\s+(\d{1,2})\s*(?:-|–|—|to|through)\s*(\d{1,2})\b", re.IGNORECASE)
_YEAR_OLDS = re.compile(r"\b(\d{1,2})(?:\s*(?:-|–|to)\s*(\d{1,2}))?[- ]years?[- ]olds?\b", re.IGNORECASE)
_AND_UP = re.compile(r"\b(?:ages?|aged)\s+(\d{1,2})\s*(?:\+|and (?:up|older|over))", re.IGNORECASE)

_T2D_OFF_LABEL: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"\btype\s*(?:1|one|I)\s+diabet\w*|\bT1DM?\b|\bjuvenile diabetes\b", re.I), "type 1 diabetes"),
    (re.compile(r"\bpre-?diabet\w*", re.I), "prediabetes"),
    (re.compile(r"\bgestational diabet\w*", re.I), "gestational diabetes"),
    (
        re.compile(
            r"\b(?:weight[- ]loss|weight management|los(?:e|ing) weight|slimming|anti-?obesity|"
            r"obesity (?:treatment|drug|medication|therapy)|treat(?:s|ing)? obesity|for obesity)\b",
            re.I,
        ),
        "weight loss on its own",
    ),
    (
        re.compile(r"\b(?:prevent(?:s|ing|ion of)?|delay(?:s|ing)? (?:the )?onset of)\s+(?:type 2 )?diabetes\b", re.I),
        "preventing diabetes",
    ),
    (re.compile(r"\b(?:PCOS|polycystic ovar\w*)\b", re.I), "PCOS"),
    (re.compile(r"\b(?:NASH|MASH|NAFLD|MASLD|fatty liver)\b", re.I), "fatty liver disease"),
]

_CLAIMS: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"\bcur(?:e|es|ed|ing)\b", re.I), "a cure claim"),
    (re.compile(r"\brevers(?:e|es|ing|al of)\s+(?:your |type 2 )?diabetes\b", re.I), "a reversal claim"),
    (re.compile(r"\bno side[- ]effects?\b|\b(?:completely|totally|100%|perfectly) safe\b", re.I), "a safety claim"),
    (re.compile(r"\b(?:safer|better|more effective|stronger) than\b", re.I), "a comparative claim"),
    (re.compile(r"\bguarantee[ds]?\b|\bmiracle\b|\bbreakthrough\b|\bclinically proven\b", re.I), "an absolute claim"),
    (re.compile(r"(?<!\w)#1\b|\bnumber one\b|\bbest\b(?! practices?)", re.I), "a superlative"),
]

_SENTENCE_END = re.compile(r"[.!?;\n]")


def _sentence(text: str, start: int, end: int) -> tuple[int, int]:
    left = max((m.end() for m in _SENTENCE_END.finditer(text, 0, start)), default=0)
    right = _SENTENCE_END.search(text, end)
    return left, right.start() if right else len(text)


def _excerpt(text: str, start: int, end: int) -> str:
    a, b = _sentence(text, start, end)
    a, b = max(a, start - 90), min(b, end + 90)
    out = text[a:b].strip()
    return ("…" if a > 0 and text[a - 1] not in ".!?;\n" else "") + out


def _negated(text: str, start: int) -> bool:
    a, _ = _sentence(text, start, start)
    return bool(_NEGATION.search(text[max(a, start - 70) : start]))


def _about_outreach(text: str, start: int, end: int) -> bool:
    a, b = _sentence(text, start, end)
    return bool(_OUTREACH.search(text[a:b]))


def _age_hits(text: str, min_age: int) -> Iterable[tuple[re.Match[str], str]]:
    for m in _AGE_WORDS.finditer(text):
        yield m, f"“{m.group(0)}” are under the label's {min_age}+"
    for m in _UNDER.finditer(text):
        if int(m.group(1)) <= min_age:
            yield m, f"“{m.group(0)}” is below the label's {min_age}+"
    for m in _RANGE.finditer(text):
        if int(m.group(1)) < min_age:
            yield m, f"“{m.group(0)}” reaches below the label's {min_age}+"
    for m in _YEAR_OLDS.finditer(text):
        if int(m.group(1)) < min_age:
            yield m, f"“{m.group(0)}” are under the label's {min_age}+"
    for m in _AND_UP.finditer(text):
        if int(m.group(1)) < min_age:
            yield m, f"“{m.group(0)}” starts below the label's {min_age}+"


def check(
    text: str,
    labels: Iterable[Label],
    *,
    mode: Mode = "prose",
    field: str | None = None,
    claims: bool | None = None,
) -> list[Finding]:
    """Off-label mentions (and, for materials, claims to substantiate) in ``text``."""
    if not text:
        return []
    labels = list(labels)
    found: list[Finding] = []
    taken: list[tuple[int, int]] = []

    def add(m: re.Match[str], kind: str, severity: str, reason: str) -> None:
        start, end = m.span()
        if any(start < b and end > a for a, b in taken):
            return
        taken.append((start, end))
        found.append(
            Finding(kind, severity, m.group(0), reason, _excerpt(text, start, end), start, end, field)  # type: ignore[arg-type]
        )

    def relevant(m: re.Match[str]) -> bool:
        if _negated(text, m.start()):
            return False
        return mode == "material" or _about_outreach(text, m.start(), m.end())

    for label in labels:
        if label.min_age:
            for m, reason in _age_hits(text, label.min_age):
                if relevant(m):
                    add(m, "age", "block", reason)
        if label.type2:
            for pattern, what in _T2D_OFF_LABEL:
                for m in pattern.finditer(text):
                    if relevant(m):
                        add(m, "indication", "block", f"{what} is outside the label ({label.summary()})")
    if claims if claims is not None else mode == "material":
        for pattern, what in _CLAIMS:
            for m in pattern.finditer(text):
                add(m, "claim", "warn", f"{what}: MLR will ask for substantiation")
    return sorted(found, key=lambda f: f.start)


def check_fields(fields: Mapping[str, Any], labels: Iterable[Label], *, mode: Mode = "material") -> list[Finding]:
    """``check`` over several named text fields (lists are joined line by line)."""
    labels = list(labels)
    out: list[Finding] = []
    for name, value in fields.items():
        if isinstance(value, list):
            value = "\n".join(str(v) for v in value)
        if isinstance(value, str):
            out.extend(check(value, labels, mode=mode, field=name))
    return out


def blocking(findings: Iterable[Finding]) -> list[Finding]:
    return [f for f in findings if f.severity == "block"]
