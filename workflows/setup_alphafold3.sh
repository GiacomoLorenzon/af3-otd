#!/usr/bin/env bash
set -euo pipefail
AF3_REF="${AF3_REF:-main}"
mkdir -p external
if [[ ! -d external/alphafold3/.git ]]; then
  git clone https://github.com/google-deepmind/alphafold3.git external/alphafold3
fi
git -C external/alphafold3 fetch --tags origin
git -C external/alphafold3 checkout "$AF3_REF"
docker build -t alphafold3 -f external/alphafold3/docker/Dockerfile external/alphafold3
