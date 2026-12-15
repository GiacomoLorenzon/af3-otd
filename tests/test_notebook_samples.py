import numpy as np
import pytest

from af3_otd.io.notebooks import prepare_test_samples
from af3_otd.io.notebooks import resolve_run_dir


def test_validation_samples_are_isolated_from_test(tmp_path):
    (tmp_path / 'manifest.csv').write_text('protein_id,split\nv,validation\nt,test\n')
    (tmp_path / 'best_validation_params.msgpack').write_bytes(b'')
    directory = tmp_path / 'validation_samples_best_validation'
    directory.mkdir()
    np.savez(directory / '00_v.npz', coordinate_samples=np.zeros((2, 3, 3)))
    paths = prepare_test_samples(
        tmp_path, num_samples=2, expected_proteins=1, generate_missing=False,
        checkpoint='best_validation', split='validation',
    )
    assert paths == [directory / '00_v.npz']
    with pytest.raises(FileNotFoundError):
        prepare_test_samples(
            tmp_path, num_samples=2, expected_proteins=1, generate_missing=False,
            checkpoint='best_validation', split='test',
        )


def test_latest_run_uses_validation_weights_and_rejects_log_names(tmp_path):
    import os
    for name in ('older','newer'):
        directory=tmp_path/name
        directory.mkdir()
        for file in ('training_config.json','manifest.csv','best_validation_params.msgpack'):
            (directory/file).write_text('')
    os.utime(tmp_path/'older'/'best_validation_params.msgpack',ns=(1,1))
    os.utime(tmp_path/'newer'/'best_validation_params.msgpack',ns=(2,2))
    (tmp_path/'incomplete').mkdir()
    assert resolve_run_dir(tmp_path)==tmp_path/'newer'
    assert resolve_run_dir(tmp_path,'older')==tmp_path/'older'
    with pytest.raises(FileNotFoundError,match='not a logs/'):
        resolve_run_dir(tmp_path,'train_newer_s0')
