#!/usr/bin/env bash
set -euo pipefail
: "${AF3_MODEL_DIR:?Set AF3_MODEL_DIR to parameters obtained directly from Google}"
: "${AF3_DATABASE_DIR:?Set AF3_DATABASE_DIR to the official AF3 databases}"
INPUT_DIR="${1:-data/af3_inputs}"
OUTPUT_DIR="${2:-data/af3_outputs}"
mkdir -p "$OUTPUT_DIR"
DOCKER_ARGS=(--rm --gpus all)
if [[ "${AF3_DOCKER_DETACH:-false}" == "true" ]]; then
  DOCKER_ARGS+=(-d --name "${AF3_CONTAINER_NAME:-af3-inference}")
fi
docker run "${DOCKER_ARGS[@]}" \
  --user "$(id -u):$(id -g)" \
  --env XLA_PYTHON_CLIENT_PREALLOCATE="${AF3_XLA_PREALLOCATE:-false}" \
  --volume "$(realpath "$INPUT_DIR"):/data/af_input:ro" \
  --volume "$(realpath "$OUTPUT_DIR"):/data/af_output" \
  --volume "$(realpath "$AF3_MODEL_DIR"):/data/models:ro" \
  --volume "$(realpath "$AF3_DATABASE_DIR"):/data/public_databases:ro" \
  alphafold3 python run_alphafold.py \
    --input_dir=/data/af_input \
    --output_dir=/data/af_output \
    --model_dir=/data/models \
    --db_dir=/data/public_databases \
    --save_embeddings=true \
    --save_distogram=true
