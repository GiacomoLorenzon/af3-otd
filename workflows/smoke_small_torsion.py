"""Check real-data GPU gradients and peptide constraints before long training."""
import csv
import json
from pathlib import Path

from af3_otd.training.run import _load, _padding_for, _initialise, _batch, _sample, objective
from workflows.train_small_torsion_global_local import TORSION_GLOBAL_LOCAL_RUN as config

import jax
import jax.numpy as jnp
import numpy as np
import optax


def main():
    rows=[r for r in csv.DictReader(config.manifest.open()) if r['split']=='train']
    row=max(rows,key=lambda r:len(r['sequence']))
    item=_load(row,_padding_for(row,config)); batch=_batch(item)
    print('GPU:',jax.devices(),'protein:',row['protein_id'],'length:',item['length'],flush=True)
    assert jax.default_backend()=='gpu'
    params=_initialise(config.model,item,jax.random.PRNGKey(0))
    def score(p):
        return objective(p,batch,jax.random.PRNGKey(1),config.training_samples,config.model,
            lambda_coordinate_score=1.,lambda_full_kernel=0.,lambda_local_distance=0.,
            lambda_pair_frame=0.,lambda_backbone_geometry=0.,lambda_kinetic=0.,
            lambda_peptide_geometry=0.,compute_diagnostic_scores=False)[0]
    print('Compiling a complete ES gradient at the largest training shape…',flush=True)
    loss,gradient=jax.jit(jax.value_and_grad(score))(params)
    assert np.isfinite(float(loss))
    assert all(np.isfinite(np.asarray(v)).all() for v in jax.tree.leaves(gradient))
    def norm(tree):return float(jnp.sqrt(sum(jnp.sum(x*x) for x in jax.tree.leaves(tree))))
    global_gradient=norm(gradient['attention_otd']); local_gradient=norm(gradient['local_attention_otd'])
    assert global_gradient>0 and local_gradient>0
    optimizer=optax.chain(optax.clip_by_global_norm(5.),optax.adam(config.learning_rate))
    updates,_=optimizer.update(gradient,optimizer.init(params),params)
    params=optax.apply_updates(params,updates)
    print('Finite gradients; sampling after an optimizer step…',flush=True)
    _,coordinates,_=jax.jit(lambda p:_sample(p,batch,jax.random.PRNGKey(2),16,config.model))(params)
    coords=np.asarray(coordinates)[0,:,:item['length']]
    ref=np.asarray(item['backbone_pred'][:item['length']])
    links=np.asarray(item['backbone_pred_links'][:item['length']-1])
    def groups(x):return np.concatenate((x[...,:-1,1:,:],x[...,1:,:2,:]),axis=-2)
    actual,expected=groups(coords),groups(ref)
    def distances(x):return np.linalg.norm(x[...,None,:,:]-x[...,:,None,:],axis=-1)
    error=np.abs(distances(actual)-distances(expected)[None])[:,links]
    cn=np.linalg.norm(coords[:,:-1,2]-coords[:,1:,0],axis=-1)[:,links]
    max_error=float(error.max())
    assert max_error<1e-3, max_error
    result={'protein_id':row['protein_id'],'length':int(item['length']),
            'loss':float(loss),'gradient_norm_global_flow':global_gradient,
            'gradient_norm_local_flow':local_gradient,'maximum_peptide_group_distance_error_A':max_error,
            'sample_CN_min_A':float(cn.min()),'sample_CN_max_A':float(cn.max()),
            'sample_rms_difference_A':float(np.sqrt(np.mean((coords[0]-coords[1])**2)))}
    Path('logs/smoke_small_torsion.json').write_text(json.dumps(result,indent=2)+'\n')
    print(json.dumps(result,indent=2),flush=True)


if __name__=='__main__':main()
