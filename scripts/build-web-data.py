#!/usr/bin/env python3
"""Build a compact, local Pokédex index from the vendored PokéAPI CSVs."""

import csv
import json
import sys
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SNAPSHOT = ROOT / 'data' / 'pokeapi'


def rows(table):
    with (SNAPSHOT / 'csv' / f'{table}.csv').open(encoding='utf-8', newline='') as file:
        yield from csv.DictReader(file)


def build_index():
    names = defaultdict(dict)
    languages = {row['id']: row['identifier'] for row in rows('languages')}
    locales = {'en': 'en', 'ja': 'ja', 'ko': 'ko', 'zh-hans': 'zh', 'zh-hant': 'zh-Hant'}
    for row in rows('pokemon_species_names'):
        locale = locales.get(languages[row['local_language_id']])
        if locale:
            names[row['pokemon_species_id']][locale] = row['name']

    type_names = {row['id']: row['identifier'] for row in rows('types')}
    types = defaultdict(list)
    for row in rows('pokemon_types'):
        types[row['pokemon_id']].append((int(row['slot']), type_names[row['type_id']]))

    varieties = defaultdict(list)
    for row in rows('pokemon'):
        varieties[row['species_id']].append({
            'id': int(row['id']), 'slug': row['identifier'],
            'default': row['is_default'] == '1',
            'types': [name for _, name in sorted(types[row['id']])],
            'height': int(row['height']), 'weight': int(row['weight']),
        })

    forms = defaultdict(list)
    for row in rows('pokemon_forms'):
        forms[int(row['pokemon_id'])].append({
            'id': int(row['id']), 'slug': row['identifier'],
            'default': row['is_default'] == '1', 'battleOnly': row['is_battle_only'] == '1',
        })

    species = []
    for row in rows('pokemon_species'):
        key = row['id']
        entries = varieties[key]
        for variety in entries:
            variety['forms'] = forms[variety['id']]
        species.append({
            'id': int(key), 'slug': row['identifier'], 'generation': int(row['generation_id']),
            'names': names[key], 'varieties': entries,
        })
    if not species:
        raise ValueError('Pokédex source table is empty')
    return sorted(species, key=lambda entry: entry['id'])


def main():
    output = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'web' / 'generated'
    output.mkdir(parents=True, exist_ok=True)
    manifest = SNAPSHOT / 'manifest.json'
    if not manifest.is_file():
        raise SystemExit('PokéAPI snapshot was not found. Run: python3 scripts/sync-pokeapi.py')
    data = {'source': json.loads(manifest.read_text())['source_commit'], 'species': build_index()}
    (output / 'pokedex.json').write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
    print(f"Indexed {len(data['species'])} species.")


if __name__ == '__main__':
    main()
