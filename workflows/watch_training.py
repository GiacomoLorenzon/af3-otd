"""Read-only terminal monitor for a running training job.

The position is the last persisted checkpoint, not a live optimizer counter.
Ctrl-C exits this monitor without interrupting training.
"""
import argparse
import csv
from datetime import datetime
from pathlib import Path
import time
from zoneinfo import ZoneInfo

import numpy as np
from flax import serialization
from rich.console import Console, Group
from rich.live import Live
from rich.panel import Panel
from rich.table import Table

DEFAULT_RUN = Path('runs/sparse_transformer_noencoders_h384_e128_e60_lr1e3_5e4_1e4_s0')


def _parameter_leaves(value):
    if isinstance(value, dict):
        for item in value.values():
            yield from _parameter_leaves(item)
    elif isinstance(value, (tuple, list)):
        for item in value:
            yield from _parameter_leaves(item)
    else:
        yield value


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--run-dir', type=Path, default=DEFAULT_RUN)
    parser.add_argument('--interval', type=float, default=5.)
    parser.add_argument('--once', action='store_true')
    args = parser.parse_args()
    if args.interval <= 0:
        parser.error('interval must be positive')
    console = Console()
    checkpoint = args.run_dir / 'training_state.msgpack'
    manifest = list(csv.DictReader((args.run_dir / 'manifest.csv').open()))
    import json
    config = json.loads((args.run_dir / 'training_config.json').read_text())
    excluded = set(config.get('excluded_training_ids', []))
    count = sum(r['split'] == 'train' and r['protein_id'] not in excluded for r in manifest)
    cached_stamp, state = None, None
    parameter_count = config.get('parameter_count')

    def render():
        nonlocal cached_stamp, state, parameter_count
        if checkpoint.exists():
            stamp = checkpoint.stat().st_mtime_ns
            if stamp != cached_stamp:
                state = serialization.msgpack_restore(checkpoint.read_bytes())
                if parameter_count is None:
                    parameter_count = sum(np.asarray(v).size for v in _parameter_leaves(state['parameters']))
                # Drop parameter and optimizer arrays: the monitor needs metrics only.
                state = {k: state[k] for k in ('epoch', 'next_position', 'training')}
                cached_stamp = stamp
        text = f'[bold]{args.run_dir.name}[/bold]\n'
        if parameter_count is not None:
            text += f"Parametri: {parameter_count:,} ({parameter_count / 1e6:.2f} M)\n"
        if state is None:
            text += 'In attesa del primo checkpoint.'
        else:
            epoch, position = int(state['epoch']), int(state['next_position'])
            updated = datetime.fromtimestamp(cached_stamp / 1e9, ZoneInfo('Europe/Rome'))
            age = max(0, time.time() - cached_stamp / 1e9)
            if epoch > config['epochs']:
                text += f"Training: {config['epochs']}/{config['epochs']} epoche completate.\n"
            else:
                text += f"Ultimo checkpoint: epoca {epoch}/{config['epochs']}, proteine {position}/{count} ({position/count:.1%})\n"
            text += f"Salvato alle {updated:%H:%M:%S} Europe/Rome · {age:.0f} s fa\n"
            records = state['training']
            if isinstance(records, dict):
                records = [records[k] for k in sorted(records, key=int)]
            if records:
                window = records[-min(128, len(records)):]
                mean = lambda key: float(np.mean([r[key] for r in window]))
                text += (f"Ultimi {len(window)} aggiornamenti salvati: loss {mean('scoring_objective'):.5f}"
                         f" · C-N MAE {mean('peptide_cn_mae'):.3f} Å"
                         f" · spread {mean('rms_spread'):.3f} Å\n")
            text += '[dim]Posizione salvata ogni 128 aggiornamenti; durante la valutazione può restare ferma.[/dim]'
        table = Table(title='Epoche completate — loss; geometria/spread sulla validazione')
        for name in ['Epoca', 'LR', 'Train K16', 'Probe K64', 'Val K64', 'C-N Å', 'Spread Å']:
            table.add_column(name, justify='right')
        log = args.run_dir / 'train_log.csv'
        rows = list(csv.DictReader(log.open())) if log.exists() else []
        for r in rows[-10:]:
            if not r.get('epoch') or not r.get('validation_scoring_objective'):
                continue
            def value(key, fmt='.5f'):
                return format(float(r[key]), fmt) if r.get(key) else '—'
            table.add_row(r['epoch'], value('learning_rate', '.1e'),
                          value('scoring_objective'), value('training_probe_scoring_objective'),
                          value('validation_scoring_objective'), value('validation_peptide_cn_mae', '.3f'),
                          value('validation_rms_spread', '.3f'))
        best_path = args.run_dir / 'best_validation.json'
        best_text = 'Miglior checkpoint: disponibile dopo la prima validazione.'
        if best_path.exists():
            best = json.loads(best_path.read_text())
            best_text = f"Miglior validazione: epoca {best['epoch']}, loss {best['validation_scoring_objective']:.5f}"
        return Group(Panel(text, title='Training OTD'), table, best_text,
                     '[dim]Ctrl-C chiude il monitor; il training continua.[/dim]')

    if args.once:
        console.print(render())
        return
    try:
        with Live(render(), console=console, auto_refresh=False) as live:
            while True:
                time.sleep(args.interval)
                live.update(render(), refresh=True)
    except KeyboardInterrupt:
        pass


if __name__ == '__main__':
    main()
