"""The English text of the research units, as the word cloud counts it.

The unit pages under ``/en/`` are not always in English: since November 2026
several project descriptions there have been in German, and "und", "die" and
"der" became some of the commonest terms at ZMO. The scraper still stores what
the page says; the paragraphs are sorted out here, so the word counts and the
source passages leave out the same text.

A paragraph is left out only when the function words of another language
clearly dominate it (``languages.function_word_language``). A name, a heading or
an address decides nothing and stays.
"""
from __future__ import annotations

import re

from languages import FUNCTION_WORDS, function_word_language

CORPUS_LANGUAGE = 'en'
# Function words of the site's other languages that are not English words too.
# "die" is one, but an English text uses it rarely enough for the limit below.
FOREIGN_WORDS = (
    set(' '.join(FUNCTION_WORDS[code] for code in ('de', 'fr')).split())
    - set(FUNCTION_WORDS['en'].split())
)
# A share of a unit's counted terms. The English corpus stays well under it
# (names such as "von Oppen"); one German project description goes over.
FOREIGN_LIMIT = 0.005


def blocks(text: str) -> list[str]:
    """The paragraphs and headings of a unit file, in order."""
    return [block.strip() for block in re.split(r'\n\s*\n', text) if block.strip()]


def foreign_language(block: str) -> str | None:
    """The language of a block that is clearly not in English, else None."""
    code = function_word_language(block)
    return None if code == CORPUS_LANGUAGE else code


def english_text(text: str) -> tuple[str, list[str]]:
    """The English blocks as one text, and the blocks left out."""
    kept, omitted = [], []
    for block in blocks(text):
        (omitted if foreign_language(block) else kept).append(block)
    return '\n\n'.join(kept), omitted


def check_language(name: str, counts) -> None:
    """Refuse counts in which another language's function words are common.

    The filter works paragraph by paragraph; this reads its result. It stops a
    refresh rather than publishing "und" as a research theme again.
    """
    total = sum(counts.values())
    foreign = {word: counts[word] for word in sorted(FOREIGN_WORDS) if counts[word]}
    if total and sum(foreign.values()) / total > FOREIGN_LIMIT:
        raise ValueError(f'{name}: text in another language reached the corpus: {foreign}')
