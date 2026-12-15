"""Probe untrained masks on the learned deterministic base, without training."""
import csv
import json
from dataclasses import replace
from pathlib import Path

import jax
import numpy as np
from flax import serialization
from af3_otd.training.run import _load, _padding_for, _batch, _initialise, _sample
from af3_otd.geometry.confidence import ca_lddt_error_profile
from af3_otd.io.data import kabsch_align
from workflows.train_small_deterministic_geometry10 import DETERMINISTIC_RUN


def main():
    config = DETERMINISTIC_RUN
    root = config.output_dir
    checkpoint = root / 'best_validation_params.msgpack'
    rows = [r for r in csv.DictReader((root/'manifest.csv').open()) if r['split']=='validation']
    item = _load(rows[0], _padding_for(rows[0], config))
    params = _initialise(config.model, item, jax.random.PRNGKey(0))
    params = serialization.from_state_dict(params, serialization.msgpack_restore(checkpoint.read_bytes()))
    stochastic = replace(config.model, learned_attention_masks=True)
    deterministic_sample = jax.jit(lambda p,b,k:_sample(p,b,k,1,config.model))
    stochastic_sample = jax.jit(lambda p,b,k:_sample(p,b,k,16,stochastic))
    out = root/'mask_reactivation_probe'
    out.mkdir(exist_ok=True)
    records=[]
    for i,row in enumerate(rows):
        item = _load(row,_padding_for(row,config));batch = _batch(item);length=item['length']
        _,base,_ = deterministic_sample(params,batch,jax.random.PRNGKey(0))
        _,samples,_ = stochastic_sample(params,batch,jax.random.PRNGKey(i+1))
        base=np.asarray(base)[0,0,:length]; samples=np.asarray(samples)[0,:,:length]
        truth=item['backbone_true'][:length];mask=item['backbone_atom_mask'][:length].astype(bool)
        ca_valid=mask[:,1];links=item['backbone_mask'][:length-1].astype(bool)
        cn_valid=links & mask[:-1,2] & mask[1:,0]
        ca=samples[:,:,1]; mean=ca.mean(axis=0)
        rec={'protein_id':row['protein_id'],
             'ca_spread_rms_A':float(np.sqrt(np.mean(np.sum((ca[:,ca_valid]-mean[None,ca_valid])**2,axis=-1)))),
             'ca_mean_shift_from_deterministic_A':float(np.sqrt(np.mean(np.sum((mean[ca_valid]-base[ca_valid,1])**2,axis=-1))))}
        def rmsd(x):
            aligned=kabsch_align(x,truth[:,1],ca_valid)
            return float(np.sqrt(np.mean(np.sum((aligned[ca_valid]-truth[ca_valid,1])**2,axis=-1))))
        rec['base_ca_rmsd_A']=rmsd(base[:,1]);rec['ensemble_mean_ca_rmsd_A']=rmsd(mean)
        rec['sample_ca_rmsd_mean_A']=float(np.mean([rmsd(x) for x in ca]))
        err,active=ca_lddt_error_profile(base[:,1],truth[:,1],mask=ca_valid)
        rec['base_lddt']=float((1-err[active]).mean())
        lddts=[]
        for x in ca:
            err,active=ca_lddt_error_profile(x,truth[:,1],mask=ca_valid)
            lddts.append(float((1-err[active]).mean()))
        rec['sample_lddt_mean']=float(np.mean(lddts))
        cn=np.linalg.norm(samples[:,:-1,2]-samples[:,1:,0],axis=-1)[:,cn_valid]
        tcn=np.linalg.norm(truth[:-1,2]-truth[1:,0],axis=-1)[cn_valid]
        rec['sample_CN_mae_A']=float(np.abs(cn-tcn[None]).mean())
        rec['sample_CN_outside_1_2_1_5_fraction']=float(((cn<1.2)|(cn>1.5)).mean())
        np.savez_compressed(out/f'{row["protein_id"]}.npz',backbone_samples=samples,deterministic_backbone=base)
        records.append(rec);print(i+1,row['protein_id'],rec['ca_spread_rms_A'],flush=True)
    with (out/'per_protein.csv').open('w') as f:
        writer=csv.DictWriter(f,fieldnames=list(records[0]));writer.writeheader();writer.writerows(records)
    summary={'checkpoint':str(checkpoint),'status':'untrained masks reactivated; no optimization',
             'K':16,'split':'validation','proteins':len(records),
             'macro':{k:float(np.mean([r[k] for r in records])) for k in records[0] if k!='protein_id'}}
    (out/'summary.json').write_text(json.dumps(summary,indent=2)+'\n')
    print(json.dumps(summary,indent=2),flush=True)


if __name__=='__main__':main()
