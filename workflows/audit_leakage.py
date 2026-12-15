"""Offline split audit; reports evidence without certifying absence of homology."""
import argparse
import csv
import itertools
import json
from collections import Counter, defaultdict
from pathlib import Path


def audit(manifest, excluded=(), align=False):
    rows = list(csv.DictReader(manifest.open()))
    rows = [r for r in rows if not (r['split'] == 'train' and r['protein_id'] in excluded)]
    report = {'manifest': str(manifest), 'counts': dict(Counter(r['split'] for r in rows))}
    duplicates = {}
    for field in ('protein_id', 'sequence', 'target_cif', 'prediction_cif', 'embeddings_npz'):
        groups = defaultdict(list)
        for row in rows:
            groups[row[field]].append(row)
        duplicates[field] = [[(r['protein_id'], r['split']) for r in group]
                             for group in groups.values()
                             if len({r['split'] for r in group}) > 1]
    report['cross_split_duplicates'] = duplicates
    templates, missing = [], []
    for row in rows:
        path = Path(row['prediction_cif']).parent / (row['protein_id'] + '_data.json')
        if not path.exists():
            missing.append(row['protein_id'])
            continue
        data = json.loads(path.read_text())
        for chain in data.get('sequences', []):
            for template in chain.get('protein', {}).get('templates', []):
                import gemmi
                block = gemmi.cif.read_string(template['mmcif']).sole_block()
                entry = block.find_value('_entry.id') or block.name
                if entry.lower() == row['protein_id'].lower():
                    templates.append({'protein_id': row['protein_id'], 'split': row['split'], 'template': entry})
    report['self_templates'] = templates
    report['template_metadata_missing'] = missing
    if align:
        from Bio.Align import PairwiseAligner
        aligner = PairwiseAligner(mode='global', match_score=2, mismatch_score=-1,
                                  open_gap_score=-5, extend_gap_score=-0.5)
        hits = []
        for left, right in itertools.combinations(rows, 2):
            if left['split'] == right['split']:
                continue
            a, b = left['sequence'], right['sequence']
            if min(len(a), len(b)) / max(len(a), len(b)) < .8:
                continue
            alignment = aligner.align(a, b)[0]
            indices = alignment.indices
            pairs = [(i, j) for i, j in zip(*indices) if i >= 0 and j >= 0]
            coverage = len(pairs) / max(len(a), len(b))
            identity = sum(a[i] == b[j] for i, j in pairs) / max(len(pairs), 1)
            if coverage >= .8 and identity >= .3:
                hits.append({'left': left['protein_id'], 'left_split': left['split'],
                             'right': right['protein_id'], 'right_split': right['split'],
                             'identity': identity, 'coverage': coverage})
        report['global_alignment_screen_30pct_80pct'] = hits
        report['homology_limit'] = 'Global alignment screen; not an exhaustive local/domain homology search.'
    return report


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('manifest', type=Path)
    parser.add_argument('--exclude-train', nargs='*', default=[])
    parser.add_argument('--align', action='store_true')
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    result = audit(args.manifest, args.exclude_train, args.align)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, indent=2) + '\n')
    print(json.dumps({k: v for k, v in result.items() if k not in ('global_alignment_screen_30pct_80pct',)}, indent=2))
    print('Homology flags:', len(result['global_alignment_screen_30pct_80pct']) if args.align else 'not screened')
