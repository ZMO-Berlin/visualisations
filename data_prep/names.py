"""Personal names as the register writes them, reduced to one form per person.

Shared by the dashboard generator, the link to zmo.de people pages
(``people.py``) and the OpenAlex matching (``enrich_openalex.py``).
"""

from __future__ import annotations

import re
import unicodedata
from collections import Counter, defaultdict

# Trailing noise in an author cell: an editorship marker, a parenthetical role
# note, or "et al." in any of the spellings the register uses.
AUTHOR_NOISE = re.compile(
    r"\s*(\(.*?\)|\[.*?\]|,?\s*et\.?\s?al\.?|,?\s*u\.\s?a\.|,?\s*eds?\.?\)?)\s*$",
    re.IGNORECASE,
)

# Leading articles, dropped when comparing two spellings of a venue so that
# "The Journal of African History" and "Journal of African History" are one.
LEADING_ARTICLE = re.compile(r"^(the|le|la|les|der|die|das|el|al)\s+")

# Name particles that belong to the surname rather than the given names, so
# "Ludwig von Beethoven" yields "von Beethoven" and not "Beethoven".
PARTICLES = {
    "af", "al", "av", "bin", "ben", "bint", "da", "das", "de", "del", "della",
    "der", "di", "do", "dos", "du", "el", "ibn", "la", "le", "van", "von",
    "ter", "ten", "zu",
}

NOISE = {"et al.", "et al", "u.a.", "and others"}

# "X and Y" in one cell. Only a joiner between two personal names, see
# split_joined(): "Saudi Commission for Tourism and Antiquities" is one name.
JOINER = re.compile(r"\s+(?:and|und|&)\s+")


def fold(text: str) -> str:
    """Lowercase and strip accents, for comparing two spellings of a name."""
    decomposed = unicodedata.normalize("NFKD", text.lower())
    return "".join(char for char in decomposed if not unicodedata.combining(char))


def merge_key(value: str) -> str:
    """The key two spellings of one entity share.

    Case, accents, punctuation, spacing and a leading article are all discarded,
    so "I.B.Tauris" and "I.B. Tauris" collapse, as do "de Gruyter" and
    "De Gruyter".

    Letters of any script are kept. Reducing to ASCII would key every Arabic or
    Cyrillic name to the empty string and fuse them all into one entity — which
    an early version of this did, merging a Russian publisher with an Arabic
    one.
    """
    folded = fold(value)
    cleaned = " ".join("".join(c if c.isalnum() else " " for c in folded).split())
    return LEADING_ARTICLE.sub("", cleaned) or folded.strip()


def split_joined(name: str) -> list[str]:
    """Two people joined by "and" as two names; anything else unchanged.

    Both halves must look like a person in the same way — "Surname, Given" on
    each side, or two or more words without a comma on each side. A body whose
    name contains "and" fails that test, or is listed under "organisations" in
    aliases.json, which is consulted before this is.
    """
    halves = [half.strip() for half in JOINER.split(strip_noise(name))]
    if len(halves) < 2 or not all(halves):
        return [name]
    paired = all(half.count(",") == 1 and all(p.strip() for p in half.split(",")) for half in halves)
    plain = all("," not in half and len(half.split()) >= 2 for half in halves)
    return halves if paired or plain else [name]


def split_authors(cell: str) -> list[str]:
    """Split one author cell into names.

    The register separates authors with semicolons, but a handful of records use
    commas instead — "Bromber, Katrin, Steiner, Christian" is two people, not
    one person with a four-part name. A comma is also the separator *inside* a
    name, so the only safe reading is by shape: an even number of at least four
    parts is that many "Surname, Given" pairs. "and" between two whole names
    separates them as well.
    """
    names: list[str] = []

    for part in cell.split(";"):
        pieces = [piece.strip() for piece in part.split(",") if piece.strip()]

        if len(pieces) >= 4 and len(pieces) % 2 == 0:
            names.extend(
                f"{pieces[index]}, {pieces[index + 1]}"
                for index in range(0, len(pieces), 2)
            )
        elif part.strip():
            names.extend(split_joined(part.strip()))

    return names


def strip_noise(name: str) -> str:
    """Remove trailing role markers and "et al.", however many are stacked."""
    previous = None
    current = name.strip().strip(",;")

    while current != previous:
        previous = current
        current = AUTHOR_NOISE.sub("", current).strip().strip(",;")

    return current


def canonical_name(raw: str) -> tuple[str, str] | None:
    """Return one name as ``(surname, given)``, or None if it is not a name.

    The register is inconsistent about order — "Kresse, Kai" and
    "Birgitte Holst" both occur, sometimes for the same person — so a name
    without a comma is read as "Given Surname" and turned around.
    """
    name = strip_noise(raw)
    if not name or fold(name) in NOISE:
        return None

    if "," in name:
        surname, _, given = name.partition(",")
        return surname.strip(), given.strip()

    tokens = name.split()
    if len(tokens) == 1:
        return tokens[0], ""

    for index in range(1, len(tokens)):
        if fold(tokens[index]).strip(".") in PARTICLES:
            return " ".join(tokens[index:]), " ".join(tokens[:index])
    return tokens[-1], " ".join(tokens[:-1])


def name_key(surname: str, given: str) -> str:
    return f"{merge_key(surname)}|{merge_key(given)}"


def extends(shorter: str, longer: str) -> bool:
    """True when ``longer`` is ``shorter`` with more given-name detail.

    Token by token, because a string prefix would make "Jo" a prefix of "John"
    and merge two different people. A token matches either exactly or as an
    initial of the fuller one: "s" extends to "samuli", "stefan" to "stefan b".
    """
    short_tokens = shorter.split()
    long_tokens = longer.split()

    if not short_tokens or len(short_tokens) > len(long_tokens) or short_tokens == long_tokens:
        return False

    return all(
        short == long or (len(short) == 1 and long.startswith(short))
        for short, long in zip(short_tokens, long_tokens)
    )


class AuthorCells:
    """Turns a record's author cells into (surname, given) pairs.

    Two curated sections of aliases.json come before the rules. "organisations"
    are names of bodies, never turned round into "Orient, Leibniz-Zentrum
    Moderner". "authorLists" replaces the cells of single records the register
    garbles beyond any rule ("Schmidt; Dierk" for one person). Each says which
    cells it was written for and applies only while the register still has
    them, so a correction at the source is never overwritten.
    """

    def __init__(self, aliases: dict) -> None:
        self.organisations = {
            merge_key(name): display for name, display in aliases.get("organisations", {}).items()
        }
        self.lists = {entry["slug"]: entry for entry in aliases.get("authorLists", [])}
        self.outdated: list[str] = []

    def cells(self, record: dict) -> list[str]:
        cells = record.get("authors", [])
        entry = self.lists.get(record["slug"])
        if not entry:
            return cells
        if entry["was"] != cells:
            self.outdated.append(record["slug"])
            return cells
        return entry["authors"]

    def organisation(self, raw: str) -> str | None:
        return self.organisations.get(merge_key(strip_noise(raw)))

    def names(self, record: dict) -> list[tuple[str, str]]:
        found = []
        for cell in self.cells(record):
            body = self.organisation(cell)
            if body:
                found.append((body, ""))
                continue
            for raw in split_authors(cell):
                body = self.organisation(raw)
                parsed = (body, "") if body else canonical_name(raw)
                if parsed:
                    found.append(parsed)
        return found


class NameIndex:
    """Collapses the register's spellings of a person into one display name.

    Three passes. The first counts every distinct (surname, given) pair. The
    second turns round a name entered the wrong way about: where the register
    has both "Liebau, Heike" and "Heike, Liebau", the rarer is the slip. Equally
    frequent ones are left for aliases.json. The third folds a shortened given
    name into the fuller one it must belong to — "Kirmse, Stefan" into "Kirmse,
    Stefan B.", "Schielke, S." into "Schielke, Samuli" — but **only when exactly
    one fuller name shares that surname and that prefix**. "Ahmed, M." cannot be
    assigned between a Mohammed and a Mahmoud without guessing, so it stays
    separate.
    """

    def __init__(self, aliases: dict[str, str] | None = None) -> None:
        self.aliases = {merge_key(key): value for key, value in (aliases or {}).items()}
        self.counts: Counter[str] = Counter()
        self.surface: dict[str, str] = {}
        self.by_surname: defaultdict[str, set[str]] = defaultdict(set)
        self.alias: dict[str, str] = {}
        # Curated aliases are applied before counting; recorded here so
        # --report-merges shows them rather than leaving them invisible.
        self.applied: dict[str, str] = {}

    def add(self, surname: str, given: str) -> str:
        display = f"{surname}, {given}".strip().strip(",")

        # A curated alias replaces the name before it is counted, so the variant
        # never becomes an entity of its own.
        target = self.aliases.get(merge_key(display))
        if target:
            parsed = canonical_name(target)
            if parsed:
                self.applied[display] = target
                surname, given = parsed
                display = f"{surname}, {given}".strip().strip(",")

        key = name_key(surname, given)
        self.counts[key] += 1
        # Keep the fullest spelling seen: "Kirmse, Stefan B." over "Kirmse, S."
        if len(display) > len(self.surface.get(key, "")):
            self.surface[key] = display
        self.by_surname[merge_key(surname)].add(key)
        return key

    def reversed_pairs(self) -> list[tuple[str, str]]:
        """(rarer, commoner) keys of one name entered in both orders."""
        pairs = []
        for key in sorted(self.counts):
            surname, _, given = key.partition("|")
            other = f"{given}|{surname}"
            if given and surname != given and other in self.counts and key < other:
                pairs.append(tuple(sorted((key, other), key=lambda k: self.counts[k])))
        return pairs

    def resolve(self) -> None:
        turned = {rare: common for rare, common in self.reversed_pairs()
                  if self.counts[rare] < self.counts[common]}
        self.alias.update(turned)

        for key in list(self.counts):
            surname, _, given = key.partition("|")
            if not given or key in turned:
                continue

            candidates = [
                other for other in self.by_surname[surname]
                if other != key and extends(given, other.partition("|")[2])
            ]
            if len(candidates) == 1:
                self.alias[key] = candidates[0]

        # One hop only: an alias chain would depend on dictionary order, and
        # every merge here is already a shorter form pointing at a longer one,
        # so a chain would mean the middle form had two fuller candidates — the
        # case the uniqueness test exists to refuse.
        self.alias = {
            key: target for key, target in self.alias.items()
            if target not in self.alias
        }

    def display(self, key: str) -> str:
        return self.surface[self.alias.get(key, key)]

    def merges(self) -> list[tuple[str, str]]:
        return sorted(
            [(self.surface[key], self.surface[target]) for key, target in self.alias.items()]
            + list(self.applied.items())
        )
