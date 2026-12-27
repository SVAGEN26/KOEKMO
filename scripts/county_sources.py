"""Which shared county archives a municipality's figures come from."""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def county_sources(code):
    """The data/municipalities/<county>-sources.json whose county archive covers the municipality; {} when none does."""
    for path in sorted((ROOT / 'data/municipalities').glob('*-sources.json')):
        sources = json.loads(path.read_text())
        if code in json.loads((ROOT / sources['archive'] / 'manifest.json').read_text())['municipalities']:
            return sources
    return {}
