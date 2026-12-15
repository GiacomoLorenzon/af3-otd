import jax
import jax.numpy as jnp
import numpy as np
import pytest
from af3_otd.model.sparse_transformer import init_sparse_transformer_params, sample_sparse_transformer_backbone


@pytest.mark.parametrize("exclusive,dense", [(False, False), (True, False), (True, True), (True, "E1"), (True, "signed"), (True, "conditioned"), (True, "E2")])
def test_decoder_masks_preserve_baseline_and_support_nested_sampling(exclusive, dense):
    settings = dict(node_dim=8, edge_dim=4, encoder_layers=0, transformer_blocks=1,
                    attention_heads=2, otd_latent_dim=2, local_otd_latent_dim=2,
                    flow_width=4, flow_depth=1, flow_steps=1, decoder_otd_masks=True,
                    graph_neighbors=2, regional_heads=4 if exclusive else 1, decoder_only_otd=exclusive)
    if dense:
        settings.update(node_dim=3, edge_dim=2, attention_heads=1, transformer_blocks=0,
                        af3_direct_features=True, dense_pair_mlp=True, calibrated_otd=dense == "E2", regional_l2=dense in ("E1", "signed", "conditioned"),
                        signed_regional=dense in ("signed", "conditioned"),
                        conditional_flow=dense == "conditioned")
    params = init_sparse_transformer_params(jax.random.PRNGKey(0), single_dim=3, pair_dim=2, **settings)
    ca = jnp.arange(4)[:, None] * jnp.array([3.8, 0., 0.])
    backbone = ca[:, None] + jnp.array([[-1., .3, 0.], [0., 0., 0.], [1., .2, 0.], [2., .4, 0.]])
    batch = dict(single=jnp.ones((1,4,3)), pair=jnp.ones((1,4,4,2)),
                 tokens=jnp.zeros((1,4),int), mask=jnp.array([[True,True,True,False]]),
                 backbone_pred=backbone[None])
    if dense:
        batch["single"] = jax.random.normal(jax.random.PRNGKey(12), (1, 4, 3))
    def sample(global_seed, local_seed, enabled=True):
        return sample_sparse_transformer_backbone(params,batch,jax.random.PRNGKey(9),num_samples=2,
            global_key=jax.random.PRNGKey(global_seed),local_key=jax.random.PRNGKey(local_seed),
            learned_attention_masks=enabled,**settings)[1]
    if exclusive:
        assert not {"output", "stochastic_output"} & params.keys()
        assert "third" in params["decoder_otd"]
    else:
        np.testing.assert_array_equal(np.asarray(sample(1,2)), np.asarray(sample(3,4,False)))
        # Once the new geometric branch learns, both hierarchy levels affect structures.
        params['decoder_otd']['output']['weight'] = jnp.ones_like(params['decoder_otd']['output']['weight']) * .05
    a = sample(1,2)
    if dense == "conditioned":
        for name in ("global_drift", "local_drift"):
            bias = params[name]["bias"]
            params[name]["bias"] = bias + 1
            assert not np.array_equal(a, sample(1,2))
            params[name]["bias"] = bias
    if dense:
        assert not params["blocks"]
        if dense == "E1":
            assert not {"local_scale", "local_centre"} & params.keys()
        batch["pair"] = batch["pair"].at[:, 0, 2, 0].set(4.)
        assert not np.array_equal(a[:, :, 0], sample(1,2)[:, :, 0])
        batch["pair"] = jnp.ones_like(batch["pair"])
    np.testing.assert_array_equal(np.asarray(a), np.asarray(sample(1,2)))
    assert not np.allclose(a, sample(1,3))
    assert not np.allclose(a, sample(4,2))
    np.testing.assert_allclose(np.asarray(a[:,:,3]),np.asarray(jnp.broadcast_to(backbone[3],a[:,:,3].shape)))
    angle=.4
    rotation=jnp.array([[jnp.cos(angle),-jnp.sin(angle),0],[jnp.sin(angle),jnp.cos(angle),0],[0,0,1.]])
    batch['backbone_pred']=backbone[None] @ rotation.T + 2
    np.testing.assert_allclose(np.asarray(sample(1,2)),np.asarray(a @ rotation.T + 2),atol=2e-5)
