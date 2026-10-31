"""CUDA toolkit selection that must run before importing JAX."""

from __future__ import annotations

import os
import sys
from pathlib import Path


def configure_cuda_toolkit(*, require_fresh_jax=False):
    """Prefer the virtualenv CUDA toolkit over an older system installation."""
    matches = sorted(
        (Path(sys.prefix) / "lib").glob(
            "python*/site-packages/nvidia/cuda_nvcc/bin/ptxas"
        )
    )
    if not matches:
        return None
    toolkit = matches[-1].parent.parent
    binary_directory = str(toolkit / "bin")
    path = os.environ.get("PATH", "").split(os.pathsep)
    configured = bool(path and path[0] == binary_directory)
    if require_fresh_jax and "jax" in sys.modules and not configured:
        raise RuntimeError(
            "JAX was imported before the virtualenv CUDA toolkit was selected. "
            "Restart the notebook kernel, then run all cells from the top."
        )
    os.environ["PATH"] = os.pathsep.join(
        [binary_directory, *(value for value in path if value != binary_directory)]
    )
    flag = f"--xla_gpu_cuda_data_dir={toolkit}"
    flags = os.environ.get("XLA_FLAGS", "").split()
    if not any(value.startswith("--xla_gpu_cuda_data_dir=") for value in flags):
        os.environ["XLA_FLAGS"] = " ".join((*flags, flag))
    return toolkit
