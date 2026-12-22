import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'data_prep'))
from corpus import check_language, english_text, foreign_language
from names import AuthorCells, NameIndex, extends, split_authors
from families import build_families
from output import atomic_json, identity
from check_refresh import check_sets
from vocabulary import build_vocabulary
from collections import Counter


class NameTests(unittest.TestCase):
    def test_initial_expansion(self):
        self.assertTrue(extends('s', 'samuli'))
        self.assertTrue(extends('s b', 'stefan b'))
        self.assertFalse(extends('jo', 'john'))
        self.assertFalse(extends('samuli', 's'))
        self.assertFalse(extends('s', 's'))

    def test_unique_candidate_only(self):
        index = NameIndex()
        for surname, given in [('Ahmed', 'M.'), ('Ahmed', 'Mohammed'), ('Ahmed', 'Mahmoud')]:
            index.add(surname, given)
        index.resolve()
        self.assertEqual(index.merges(), [])
        index = NameIndex()
        index.add('Schielke', 'S.')
        index.add('Schielke', 'Samuli')
        index.resolve()
        self.assertEqual(index.merges(), [('Schielke, S.', 'Schielke, Samuli')])


    def test_reversed_name_follows_the_commoner_order(self):
        index = NameIndex()
        for surname, given in [('Liebau', 'Heike'), ('Liebau', 'Heike'), ('Heike', 'Liebau')]:
            index.add(surname, given)
        index.resolve()
        self.assertEqual(index.display('heike|liebau'), 'Liebau, Heike')

    def test_reversed_name_without_a_majority_is_left_alone(self):
        index = NameIndex()
        index.add('Knott', 'Kim')
        index.add('Kim', 'Knott')
        index.resolve()
        self.assertEqual(index.merges(), [])

    def test_and_separates_two_people_but_not_a_name_containing_it(self):
        self.assertEqual(split_authors('Birgitte Holst and Anders Hastrup'), ['Birgitte Holst', 'Anders Hastrup'])
        self.assertEqual(split_authors('Erciyes, Jade and Akbulat, Emir'), ['Erciyes, Jade', 'Akbulat, Emir'])
        self.assertEqual(split_authors('Commission for Tourism and Antiquities (ED.)'),
                         ['Commission for Tourism and Antiquities (ED.)'])
        self.assertEqual(split_authors('Bromber, Katrin, Steiner, Christian'),
                         ['Bromber, Katrin', 'Steiner, Christian'])

    def test_organisations_and_curated_lists(self):
        cells = AuthorCells({'organisations': {'ZMO': 'Zentrum Moderner Orient'},
                             'authorLists': [{'slug': 'a', 'was': ['Schmidt', 'Dierk'], 'authors': ['Schmidt, Dierk']}]})
        self.assertEqual(cells.names({'slug': 'x', 'authors': ['ZMO (ED.)']}), [('Zentrum Moderner Orient', '')])
        self.assertEqual(cells.names({'slug': 'a', 'authors': ['Schmidt', 'Dierk']}), [('Schmidt', 'Dierk')])
        # The register has corrected the record: its own words win again.
        self.assertEqual(cells.names({'slug': 'a', 'authors': ['Schmidt, D.']}), [('Schmidt', 'D.')])
        self.assertEqual(cells.outdated, ['a'])

    def test_published_authors_have_no_reversed_or_unsplit_names(self):
        records = json.loads((ROOT / 'publications_dashboard/data/publications.json').read_text(encoding='utf-8'))
        names = {name for record in records for name in record.get('authors', [])}
        reversed_names = sorted(name for name in names if ', ' in name
                                and ', '.join(reversed(name.split(', ', 1))) in names)
        self.assertEqual(reversed_names, [], 'add the wrong order to "authors" in aliases.json')
        self.assertEqual(sorted(name for name in names if name.count(',') > 1), [])


class CorpusTests(unittest.TestCase):
    ENGLISH = 'The project traces how farmers in the region have adapted to the loss of their land.'
    GERMAN = 'Das Projekt untersucht, wie sich die Bauern in der Region an den Verlust ihres Landes angepasst haben.'

    def test_only_english_blocks_are_counted(self):
        text, omitted = english_text(f'PLANTH\n\n{self.ENGLISH}\n\n{self.GERMAN}\n')
        self.assertEqual(text, f'PLANTH\n\n{self.ENGLISH}')
        self.assertEqual(omitted, [self.GERMAN])

    def test_an_english_block_quoting_german_stays(self):
        self.assertIsNone(foreign_language(
            'The journal Die Welt des Islams, edited in Berlin, is one of the sources of the project.'))

    def test_counts_dominated_by_another_language_are_refused(self):
        check_language('unit', Counter(history=400, von=1))
        with self.assertRaisesRegex(ValueError, 'und'):
            check_language('unit', Counter(history=100, und=5))

    def test_committed_word_data_is_english(self):
        data = ROOT / 'units_wordcloud/data'
        for path in data.glob('*_word_frequencies.json'):
            check_language(path.stem, Counter({row['text']: row['size'] for row in json.loads(path.read_text(encoding='utf-8'))}))
        for passage in json.loads((data / 'vocabulary.json').read_text(encoding='utf-8'))['passages']:
            self.assertIsNone(foreign_language(passage['text']), passage['text'][:80])


class OutputTests(unittest.TestCase):
    def test_atomic_output_and_identity(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'data.json'
            atomic_json(path, {'a': 1})
            self.assertEqual(json.loads(path.read_text()), {'a': 1})
            self.assertEqual(list(Path(directory).glob('*.tmp')), [])
        self.assertEqual(identity({'a': 1, 'b': 2}), identity({'b': 2, 'a': 1}))

    def test_family_links_deduplicate_both_directions(self):
        records = [{'slug':'volume','title':'Volume','contributions':[{'slug':'chapter','title':'Chapter'}]},
                   {'slug':'chapter','title':'Chapter','published_in':{'slug':'volume','title':'Volume'}}]
        result = build_families(records)
        self.assertEqual(len(result), 1)
        self.assertEqual(len(result[0]['children']), 1)
        self.assertTrue(result[0]['parent']['registered'])

    def test_identity_guard_detects_replacement_despite_same_count(self):
        with self.assertRaises(ValueError):
            check_sets({'a','b'}, {'c','d'}, 'fixture')


class VocabularyTests(unittest.TestCase):
    def test_source_attribution_and_missing_heading_guard(self):
        class Processor:
            def process(self, text):
                return text.lower().split()
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            unit = {'stem': 'unit', 'label': 'Unit', 'url': 'https://www.zmo.de/unit',
                    'projects': [{'title': 'Project title', 'url': 'https://www.zmo.de/project'}]}
            (root / 'units.json').write_text(json.dumps({'units': [unit]}))
            (root / 'unit.txt').write_text('Unit description\n\nProject title\n\nHistory matters')
            data = build_vocabulary(root, {'unit': Counter(history=1, matters=1)}, Processor())
            self.assertEqual(data['passages'][-1]['url'], unit['projects'][0]['url'])
            self.assertEqual(data['units'][0]['tokens'], 2)
            (root / 'unit.txt').write_text('Unit description\n\nProject title\n\n' + CorpusTests.GERMAN)
            data = build_vocabulary(root, {'unit': Counter(history=1)}, Processor())
            self.assertEqual(data['units'][0]['omitted'], 1)
            self.assertEqual(len(data['passages']), 2)
            (root / 'unit.txt').write_text('Missing project boundary')
            with self.assertRaises(ValueError):
                build_vocabulary(root, {'unit': Counter(history=1)}, Processor())


if __name__ == '__main__':
    unittest.main()
