import numpy as np
import pytest
from flax import serialization
from af3_otd.training.run import _warm_start


def test_sparse_warm_start_restores_head_and_rejects_missing_or_wrong_shape(tmp_path):
    params={'attention_otd': {'w': np.zeros((2,2))},
            'blocks': [{'w': np.zeros((2,2))}],
            'output': {'weight': np.zeros((2,6))}}
    trained={'attention_otd': {'w': np.ones((2,2))},
             'blocks': [{'w': np.full((2,2),2.)}],
             'output': {'weight': np.full((2,6),3.)}}
    path=tmp_path/'params.msgpack'
    path.write_bytes(serialization.to_bytes(trained))
    restored,loaded=_warm_start(params,path)
    assert set(loaded)==set(params)
    np.testing.assert_array_equal(restored['output']['weight'],trained['output']['weight'])
    np.testing.assert_array_equal(restored['blocks'][0]['w'],trained['blocks'][0]['w'])
    trained['output']['weight']=np.ones((2,8))
    path.write_bytes(serialization.to_bytes(trained))
    with pytest.raises(ValueError,match='incompatible'):_warm_start(params,path)
    del trained['output']
    path.write_bytes(serialization.to_bytes(trained))
    with pytest.raises(ValueError,match='missing baseline'):_warm_start(params,path)


def test_masks_only_preserves_nested_masks_and_freezes_structural_updates():
    from af3_otd.training.run import _mask_only_updates
    tree = {'output': {'weight': np.ones(2)},
            'attention_otd': {'weight': np.ones(2)},
            'blocks': [{'query': {'weight': np.ones(2)},
                        'mask_logits': {'weight': np.ones(2)}}]}
    result = _mask_only_updates(tree)
    np.testing.assert_array_equal(result['output']['weight'], 0)
    np.testing.assert_array_equal(result['blocks'][0]['query']['weight'], 0)
    np.testing.assert_array_equal(result['blocks'][0]['mask_logits']['weight'], 1)
    np.testing.assert_array_equal(result['attention_otd']['weight'], 1)


def test_convex_sampling_endpoints_and_intermediate(monkeypatch):
    import jax.numpy as jnp
    from dataclasses import replace
    import af3_otd.training.run as run
    model = replace(run.ModelConfig(), architecture='sparse_otd_transformer')
    def sample(parameters, batch, key, num_samples, learned_attention_masks, **kwargs):
        coordinates = jnp.full((1, num_samples, 2, 4, 3),
                               6.0 if learned_attention_masks else 2.0)
        return coordinates, coordinates, jnp.asarray(0.)
    monkeypatch.setattr(run, 'sample_sparse_transformer_backbone', sample)
    batch = {'backbone_pred': jnp.zeros((1, 2, 4, 3))}
    for alpha in (0., .3, 1.):
        residuals, coordinates, _ = run._sample({}, batch, None, 3,
                                               replace(model, mask_blend=alpha))
        assert coordinates.shape == (1, 3, 2, 4, 3)
        np.testing.assert_allclose(coordinates, 2 + alpha * 4)
        np.testing.assert_array_equal(residuals, coordinates)
