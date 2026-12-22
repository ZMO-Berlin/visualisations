#!/usr/bin/env python3
"""Turn the crawled publication register into the dashboard's dataset.

Reads ``raw_data/publications.json`` (written by ``scrape_publications.py``)
and writes ``publications_dashboard/data/``:

  * ``publications.json`` — one slim record per publication, with author,
    journal, publisher and series names consolidated so the same entity is one
    entry in every chart;
  * ``meta.json`` — the source, the document types in filter order, and the
    counts the app shows before it has aggregated anything;
  * ``families.json`` — volume–chapter relationships;
  * ``people.json``, ``themes.json``, ``openalex.json``, ``regions.json``,
    ``subjects.json`` — the enrichment layers (zmo.de people pages, the
    thematic map, OpenAlex, places studied, GND subject headings), built by
    ``dashboard_extras.py`` from whichever of their inputs exist.

Fields the dashboard does not use — abstracts, cover images, ISBNs, the
chapter/volume links — stay in ``raw_data`` rather than being shipped to every
visitor.

The register is maintained by hand, so the same journal or person appears under
several spellings. Three rules run automatically:

  1. spellings that differ only by case, accents, punctuation, spacing or a
     leading article are one entity;
  2. an author's given name that is a prefix of exactly one longer form — an
     initial, or a name without its middle name — belongs to that form;
  3. an author cell holding several "Surname, Given" pairs is several authors.

Anything past that needs to know the field — no rule can tell a typo from a
different journal — so it lives in the hand-curated ``aliases.json``.

Usage:
    python data_prep/generate_publication_data.py
    python data_prep/generate_publication_data.py --report-merges
"""

from __future__ import annotations

import argparse
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path
from urllib.parse import urlparse

from families import build_families
from names import AuthorCells, NameIndex, merge_key
from output import atomic_json, identity

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parent

DEFAULT_INPUT = SCRIPT_DIR / "raw_data" / "publications.json"
DEFAULT_ALIASES = SCRIPT_DIR / "aliases.json"
DEFAULT_LABELS = SCRIPT_DIR / "theme_labels.json"
DEFAULT_OUTPUT_DIR = REPO_ROOT / "publications_dashboard" / "data"

# Fields the dashboard actually reads. Everything else stays in raw_data — the
# publisher's own link, for one, is recorded for half the register and would add
# ~90 KB to a file every visitor downloads, for a second outbound link next to
# the DOI that nothing in the UI shows.
RECORD_FIELDS = (
    "slug", "url", "title", "subtitle", "authors", "type",
    "year", "journal", "publisher", "series", "doi",
)
# Added after consolidation by dashboard_extras.annotate, in this order: the
# detected language, the theme, the places named (Wikidata ids), a book's GND
# headings, and what OpenAlex says (id, open-access status and a free copy's
# URL). Each is omitted when there is nothing to say.
ENRICHED_FIELDS = ("lang", "theme", "places", "gnd", "openalex", "oa", "oaUrl")

# Venue fields that get the same consolidation, and the section of aliases.json
# each one reads.
VENUE_FIELDS = {"journal": "journals", "publisher": "publishers", "series": "series"}

class VenueIndex:
    """Folds spellings of one journal, publisher or series into the commonest.

    Unlike names there is no structure to exploit, so this is purely the
    normalisation key plus the curated aliases. The form kept is the one the
    register uses most often — ties going to the longer, then the
    alphabetically first, so the output does not depend on iteration order.
    """

    def __init__(self, aliases: dict[str, str] | None = None) -> None:
        self.aliases = {merge_key(key): value for key, value in (aliases or {}).items()}
        self.variants: defaultdict[str, Counter[str]] = defaultdict(Counter)
        self.canonical: dict[str, str] = {}
        # Curated aliases are applied before counting, so the variant never
        # becomes a surface form of its own. Recording them here is what keeps
        # them visible to --report-merges instead of silently disappearing.
        self.applied: defaultdict[str, set[str]] = defaultdict(set)

    def add(self, value: str) -> str:
        target = self.aliases.get(merge_key(value), value)
        if target != value:
            self.applied[merge_key(target)].add(value)
        self.variants[merge_key(target)][target] += 1
        return merge_key(target)

    def resolve(self) -> None:
        for key, counts in self.variants.items():
            # Most used, then longest, then alphabetically first — the last two
            # only to make the choice deterministic when the register uses two
            # spellings equally often.
            self.canonical[key] = sorted(
                counts, key=lambda name: (-counts[name], -len(name), name)
            )[0]

    def display(self, key: str) -> str:
        return self.canonical[key]

    def merges(self) -> list[tuple[str, list[str]]]:
        folded = []
        for key, counts in self.variants.items():
            variants = {name for name in counts if name != self.canonical[key]}
            variants |= self.applied.get(key, set()) - {self.canonical[key]}
            if variants:
                folded.append((self.canonical[key], sorted(variants)))
        return sorted(folded)


def build_dataset(records: list[dict], aliases: dict) -> tuple[list[dict], NameIndex, dict]:
    """Consolidate names and venues, then reduce each record to what is shipped."""
    names = NameIndex(aliases.get("authors"))
    cells = AuthorCells(aliases)
    venues = {
        field: VenueIndex(aliases.get(section))
        for field, section in VENUE_FIELDS.items()
    }

    staged: list[tuple[dict, list[str], dict[str, str]]] = []

    for record in records:
        keys = [names.add(*parsed) for parsed in cells.names(record)]

        venue_keys = {
            field: venues[field].add(record[field])
            for field in VENUE_FIELDS
            if record.get(field)
        }
        staged.append((record, keys, venue_keys))

    names.resolve()
    for slug in cells.outdated:
        print(f"note: the register's authors of {slug} have changed; review its entry "
              "under authorLists in aliases.json")
    for index in venues.values():
        index.resolve()

    dataset = []
    for record, keys, venue_keys in staged:
        # dict.fromkeys keeps first-seen order while dropping the duplicate a
        # merge can introduce ("Sinha, N." and "Sinha, Nitin" on one record).
        slim = {
            "slug": record["slug"],
            "url": record["url"],
            "title": record.get("title", ""),
            "subtitle": record.get("subtitle", ""),
            "authors": list(dict.fromkeys(names.display(key) for key in keys)),
            "type": record.get("document_type", ""),
            "year": record.get("year"),
            "journal": "",
            "publisher": "",
            "series": "",
            "doi": record.get("doi", ""),
        }
        for field, key in venue_keys.items():
            slim[field] = venues[field].display(key)

        dataset.append({
            key: slim[key] for key in RECORD_FIELDS
            if slim[key] not in ("", [], None)
        })

    return dataset, names, venues


def build_meta(dataset: list[dict], source: str, document_types: list[str], coverage: dict | None = None) -> dict:
    years = sorted(record["year"] for record in dataset if record.get("year"))
    authors = {name for record in dataset for name in record.get("authors", [])}
    types = Counter(record.get("type", "") for record in dataset)
    per_year = Counter(years)

    return {
        "source": source,
        "schemaVersion": 2,
        "datasetId": identity(dataset),
        # Filter order, then whatever the crawl found that the filter does not
        # list, so a new type appears in the UI rather than vanishing.
        "documentTypes": [label for label in document_types if types[label]]
        + sorted(label for label in types if label and label not in document_types),
        "counts": {
            "publications": len(dataset),
            "authors": len(authors),
            "untyped": types[""],
            "withoutYear": sum(1 for record in dataset if not record.get("year")),
        },
        "years": {"min": years[0], "max": years[-1]} if years else None,
        # One count per year across the whole span, gaps included as zero. The
        # landing page draws its preview of the dashboard from this: without it
        # that page would have to fetch the megabyte of publications.json to
        # show a chart the size of a postage stamp, or the shape would be drawn
        # by hand and be a picture of nothing.
        "perYear": [
            {"year": year, "count": per_year[year]}
            for year in range(years[0], years[-1] + 1)
        ]
        if years
        else [],
        # What the enrichment layers cover, stated beside each of their views.
        "coverage": coverage or {},
    }


def read_aliases(path: Path) -> dict:
    """Load the curated merges, tolerating an absent file."""
    if not path.is_file():
        print(f"note: {path.name} not found; using the automatic rules only")
        return {}

    payload = json.loads(path.read_text(encoding="utf-8"))
    return {key: value for key, value in payload.items() if not key.startswith("_")}


def write_json(path: Path, payload) -> None:
    atomic_json(path, payload, indent=1)


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description=__doc__,
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument(
        "--input", type=Path, default=DEFAULT_INPUT,
        help="crawled register (default: data_prep/raw_data/publications.json)",
    )
    parser.add_argument(
        "--aliases", type=Path, default=DEFAULT_ALIASES,
        help="curated spelling merges (default: data_prep/aliases.json)",
    )
    parser.add_argument(
        "--output-dir", type=Path, default=DEFAULT_OUTPUT_DIR,
        help=f"where to write the JSON (default: {DEFAULT_OUTPUT_DIR.relative_to(REPO_ROOT)})",
    )
    parser.add_argument(
        "--labels", type=Path, default=DEFAULT_LABELS,
        help="theme labels (default: data_prep/theme_labels.json)",
    )
    parser.add_argument(
        "--report-merges", action="store_true",
        help="list every spelling that was folded into another",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="replace")

    args = parse_args(argv)

    if not args.input.is_file():
        print(
            f"error: {args.input} not found; run scrape_publications.py first",
            file=sys.stderr,
        )
        return 1

    payload = json.loads(args.input.read_text(encoding="utf-8"))
    records = payload.get("publications") or []
    if not records:
        print(f"error: no publications in {args.input}", file=sys.stderr)
        return 1

    dataset, names, venues = build_dataset(records, read_aliases(args.aliases))
    if len({r['slug'] for r in dataset}) != len(dataset):
        raise ValueError('Duplicate publication slugs')
    for record in dataset:
        if urlparse(record['url']).scheme not in ('https', 'http'):
            raise ValueError('Unsafe publication URL')
        if record.get('year') is not None and (not isinstance(record['year'], int) or not 1000 <= record['year'] <= 9999):
            raise ValueError('Invalid publication year')
    import dashboard_extras as extras_module
    extras = extras_module.load(args.input.parent, args.labels)
    extras_module.annotate(dataset, records, extras)
    people = extras_module.people_file(dataset, extras)
    meta = build_meta(
        dataset,
        source=payload.get("source", ""),
        document_types=payload.get("document_types", []),
        coverage=extras_module.coverage(dataset, people, extras),
    )
    themes = extras_module.themes_file(dataset, extras, meta["datasetId"])
    openalex = extras_module.openalex_file(dataset, extras, meta["datasetId"])
    regions = extras_module.regions_file(dataset, extras, meta["datasetId"], people)
    subjects = extras_module.subjects_file(dataset, extras, meta["datasetId"])

    if args.report_merges:
        print("\nauthors")
        for variant, target in names.merges():
            print(f"  {variant!r} -> {target!r}")
        for field, section in VENUE_FIELDS.items():
            print(f"\n{section}")
            for target, variants in venues[field].merges():
                print(f"  {', '.join(repr(v) for v in variants)} -> {target!r}")
        print()

    write_json(args.output_dir / "families.json", build_families(records))
    write_json(args.output_dir / "publications.json", dataset)
    write_json(args.output_dir / "meta.json", meta)
    write_json(args.output_dir / "people.json", people)
    for name, layer in (("themes.json", themes), ("openalex.json", openalex),
                        ("regions.json", regions), ("subjects.json", subjects)):
        if layer is not None:
            write_json(args.output_dir / name, layer)

    counts = meta["counts"]
    merged = len(names.merges()) + sum(len(venues[field].merges()) for field in VENUE_FIELDS)
    print(
        f"{counts['publications']} publication(s), {counts['authors']} author(s), "
        f"{merged} spelling(s) consolidated"
    )
    for field, section in VENUE_FIELDS.items():
        distinct = len(venues[field].canonical)
        print(f"  {section}: {distinct} distinct after {len(venues[field].merges())} merge(s)")
    if meta["years"]:
        print(f"years {meta['years']['min']}–{meta['years']['max']}, "
              f"{counts['withoutYear']} without one, {counts['untyped']} without a type")
    reach = meta["coverage"]
    print(f"{reach['zmoAuthors']} author(s) linked to zmo.de, {reach['openalex']} record(s) in OpenAlex, "
          f"{reach['themed']} with a theme, {reach['withPlace']} naming a place, "
          f"{reach['withHeadings']} with GND headings")
    print(f"wrote {args.output_dir / 'publications.json'} and its companion files")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
