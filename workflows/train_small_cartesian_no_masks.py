"""Direct atom displacements, no learned attention masks, ES only."""
from dataclasses import replace
from pathlib import Path
from af3_otd.training.run import train
from workflows.train_small_torsion_global_local import TORSION_GLOBAL_LOCAL_RUN

CARTESIAN_NO_MASKS_RUN = replace(
    TORSION_GLOBAL_LOCAL_RUN,
    output_dir=Path("runs/small_cartesian_global16_local8_no_masks_es_e50_lr1e5_s0"),
    model=replace(TORSION_GLOBAL_LOCAL_RUN.model,
                  backbone_decoder="cartesian", learned_attention_masks=False),
)

if __name__ == "__main__":
    train(CARTESIAN_NO_MASKS_RUN)
