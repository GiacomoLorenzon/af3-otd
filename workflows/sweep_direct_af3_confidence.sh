#!/usr/bin/env bash
set -eu
export PYTHONPATH=src:. JAX_PLATFORMS=cuda
python=.venv313/bin/python
base=runs/direct_af3_signed_relative20_large_n2046_k24_e40_lr1e4_s0
for suffix in 040 080; do
    echo "$(date -Is) Starting confidence ${suffix}"
    run=${base}_confidence${suffix}
    if [[ ! -f "$run/train_log.csv" ]] || [[ $(tail -1 "$run/train_log.csv" | cut -d, -f1) != 40 ]]; then
        "$python" -u - "$suffix" <<'PY'
import sys
from workflows.train_direct_af3_confidence import BASE, replace, Path, train
suffix = sys.argv[1]
train(replace(BASE, output_dir=Path(f"{BASE.output_dir}_confidence{suffix}"),
              lambda_confidence=int(suffix)/100))
PY
    fi
    "$python" -u workflows/evaluate_test_checkpoint.py "$run" --samples 128 --split validation
done
"$python" workflows/select_direct_af3_confidence.py 005 010 020 040 080
