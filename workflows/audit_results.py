"""Reproducible, validation-only audit of saved OTD ensembles and AF3 means."""
import argparse
import csv
import json
from pathlib import Path

import numpy as np
from scipy.stats import rankdata

from af3_otd.geometry.confidence import af3_binned_pae, backbone_pae_matrix, ca_lddt_error_profile
from af3_otd.geometry.evaluation import _af3_confidence, _rho, _pearson
from af3_otd.geometry.frames import af3_backbone_frames
from af3_otd.io.data import aligned_indices, backbone_chain, aligned_backbone_mask, kabsch_align, continuous_backbone_links
from af3_otd.io.notebooks import observable_calibration
from af3_otd.io.protocol_evaluation import evaluate_protocol, _energy_score


def crps(samples, target):
    ordered = np.sort(samples, axis=0)
    k = len(samples)
    weights = (2*np.arange(k)-k+1).reshape((k,)+(1,)*(samples.ndim-1))
    return np.abs(samples-target).mean(axis=0) - (weights*ordered).sum(axis=0)/(k*(k-1))


def bootstrap(values):
    x = np.asarray(values, float)
    x = x[np.isfinite(x)]
    rng = np.random.default_rng(0)
    draws = x[rng.integers(len(x), size=(4000, len(x)))].mean(axis=1)
    return {'mean': float(x.mean()), 'ci95': np.quantile(draws, [.025,.975]).tolist(),
            'positive_fraction': float((x>0).mean())}


def partial_rho(otd, native, target):
    a, b, y = map(rankdata, (otd, native, target))
    design = np.column_stack([np.ones(len(b)), b])
    a -= design @ np.linalg.lstsq(design, a, rcond=None)[0]
    y -= design @ np.linalg.lstsq(design, y, rcond=None)[0]
    return _pearson(a, y, np.ones(len(y), bool))


def summarize_rows(rows):
    result = {}
    for key in rows[0]:
        if key == 'protein_id': continue
        values = np.asarray([r[key] for r in rows], float)
        finite = values[np.isfinite(values)]
        if len(finite): result[key] = {'mean': float(finite.mean()), 'median': float(np.median(finite))}
    return result


def crossfit(records, upper):
    """Leave-one-protein-out affine baselines; equal protein training weight."""
    contributions = []
    for af3, otd, target in records:
        design = np.column_stack([np.ones(len(target)), af3, otd])
        contributions.append((design.T@design/len(target), design.T@target/len(target)))
    xtx = sum(x for x,y in contributions); xty = sum(y for x,y in contributions)
    rows = []
    for (af3,otd,target),(x,y) in zip(records, contributions):
        row = {}
        for label, columns in [('calibrated_af3',[0,1]),('af3_plus_otd',[0,1,2])]:
            train_x, train_y = (xtx-x)[np.ix_(columns, columns)], (xty-y)[columns]
            ridge = np.diag([0]+[1e-6]*(len(columns)-1))
            beta = np.linalg.lstsq(train_x+ridge, train_y, rcond=None)[0]
            design = np.column_stack([np.ones(len(target)),af3,otd])[:,columns]
            estimate = np.clip(design@beta,0,upper)
            row[label+'_mae'] = float(np.abs(estimate-target).mean())
            row[label+'_rho'] = _rho(estimate,target,np.ones(len(target),bool))
        rows.append(row)
    return {'macro':summarize_rows(rows), 'added_otd_rho':bootstrap([r['af3_plus_otd_rho']-r['calibrated_af3_rho'] for r in rows]),
            'added_otd_mae':bootstrap([r['af3_plus_otd_mae']-r['calibrated_af3_mae'] for r in rows]),
            'limit':'Exploratory cross-validation on the same validation proteins used for checkpoint selection; not independent test.'}


def audit(run_dir):
    run_dir = Path(run_dir)
    manifest = {r['protein_id']:r for r in csv.DictReader((run_dir/'manifest.csv').open())}
    paths = sorted((run_dir/'validation_samples_best_validation').glob('*.npz'))
    expected = {p for p,r in manifest.items() if r['split']=='validation'}
    assert {p.stem.split('_',1)[1] for p in paths} == expected
    rows, records = [], {'plddt':[], 'pae_binned':[]}
    for path in paths:
        protein = path.stem.split('_',1)[1]; row = {'protein_id':protein}
        with np.load(path) as a:
            samples, ref, truth, mask = [np.asarray(a[k]) for k in ('backbone_samples','backbone_pred','backbone_true','backbone_atom_mask')]
        mask = mask.astype(bool)
        native_plddt, native_pae = _af3_confidence(manifest[protein], protein)
        sample_error, active = ca_lddt_error_profile(ref[:,1],samples[:,:,1],mask=mask[:,1])
        target_error, target_active = ca_lddt_error_profile(ref[:,1],truth[:,1],mask=mask[:,1])
        residue_support = active.all(axis=0) & target_active
        sample_pae, pair_support = backbone_pae_matrix(samples,ref,atom_mask=mask)
        target_pae, _ = backbone_pae_matrix(truth,ref,atom_mask=mask)
        _, target_valid = af3_backbone_frames(truth,mask,1e-8,np)
        _, sample_valid = af3_backbone_frames(samples,mask,1e-8,np)
        row['invalid_target_frames'] = float((~target_valid).mean())
        row['invalid_sample_frames'] = float((~sample_valid).mean())
        row['pae_target_tail_above31p75'] = float((target_pae[pair_support]>31.75).mean())
        spaces = [('plddt',100*(1-sample_error),100*(1-target_error),native_plddt,residue_support),
                  ('pae_raw',sample_pae,target_pae,native_pae,pair_support),
                  ('pae_binned',af3_binned_pae(sample_pae),af3_binned_pae(target_pae),native_pae,pair_support)]
        for label, ensemble, target, native, support in spaces:
            values, observation, af3 = ensemble[:,support].astype(float),target[support].astype(float),native[support].astype(float)
            otd = values.mean(axis=0)
            for name,estimate in [('af3',af3),('otd',otd)]:
                row[f'{label}_{name}_rho'] = _rho(estimate,observation,np.ones(len(observation),bool))
                row[f'{label}_{name}_mae'] = float(np.abs(estimate-observation).mean())
                row[f'{label}_{name}_bias'] = float((estimate-observation).mean())
                row[f'{label}_{name}_mean'] = float(estimate.mean())
            row[label+'_observed_mean'] = float(observation.mean())
            row[label+'_otd_crps'] = float(crps(values,observation).mean())
            row[label+'_partial_rho_given_af3'] = partial_rho(otd,af3,observation)
            if label in records: records[label].append((af3,otd,observation))
            if label=='pae_raw':row['pae_af3_transposed_rho'] = _rho(native_pae.T,target,support)
        aligned = np.stack([kabsch_align(x[mask],ref[mask]) for x in samples])
        aligned_truth = kabsch_align(truth[mask],ref[mask])
        x = (aligned-ref[mask]).reshape(len(samples),-1)
        y = (aligned_truth-ref[mask]).reshape(-1)
        row['coordinate_es_global'] = _energy_score(x,y)
        row['coordinate_af3_point_es'] = float(np.sqrt(np.mean(y*y)))
        row['coordinate_mean_rmse'] = float(np.sqrt(np.mean((x.mean(axis=0)-y)**2)))
        row['coordinate_mean_shift_rms'] = float(np.sqrt(np.mean(x.mean(axis=0)**2)))
        row['coordinate_spread_rms'] = float(np.sqrt(np.mean((x-x.mean(axis=0))**2)))
        centered = x-x.mean(0)
        eig, vectors = np.linalg.eigh(centered@centered.T)
        row['ensemble_top1_variance_fraction'] = float(eig[-1]/max(eig.sum(),1e-20))
        row['ensemble_top4_variance_fraction'] = float(eig[-4:].sum()/max(eig.sum(),1e-20))
        row['ensemble_effective_covariance_rank'] = float(eig.sum()**2/max((eig**2).sum(),1e-20))
        useful = eig > max(eig[-1]*1e-8,1e-12)
        modes = (vectors[:,useful].T@centered)/np.sqrt(eig[useful])[:,None]
        error = y-x.mean(axis=0)
        projection = (modes@error)**2
        row['target_error_squared_captured_top4_modes'] = float(projection[-4:].sum()/max((error**2).sum(),1e-20))
        row['target_error_squared_captured_ensemble_span'] = float(projection.sum()/max((error**2).sum(),1e-20))
        true_seq,_,_ = backbone_chain(manifest[protein]['target_cif'],manifest[protein]['target_chain'])
        pred_seq,_,_ = backbone_chain(manifest[protein]['prediction_cif'],manifest[protein].get('pred_chain','A'))
        ti,pi = aligned_indices(true_seq,pred_seq)
        links = continuous_backbone_links(truth,mask,aligned_backbone_mask(manifest[protein],ti,pi)) & mask[:-1,2] & mask[1:,0]
        target_cn = np.linalg.norm(truth[:-1,2]-truth[1:,0],axis=-1)[links]
        for name,coords in [('af3',ref[None]),('otd',samples)]:
            cn = np.linalg.norm(coords[:,:-1,2]-coords[:,1:,0],axis=-1)[:,links]
            row[name+'_cn_mae_to_target'] = float(np.abs(cn-target_cn).mean())
            row[name+'_cn_length_mean'] = float(cn.mean())
            row[name+'_cn_above2A_fraction'] = float((cn>2).mean())
            row[name+'_cn_below1A_fraction'] = float((cn<1).mean())
            ca_dist = np.linalg.norm(coords[:,:,None,1]-coords[:,None,:,1],axis=-1)
            nonlocal_pairs = np.triu(np.abs(pi[:,None]-pi[None,:])>2,k=1)
            row[name+'_nonlocal_ca_below3A_per100res'] = float((ca_dist[:,nonlocal_pairs]<3).sum()/len(coords)/len(ref)*100)
        rows.append(row)
        print('audit',len(rows),'/',len(paths),protein,flush=True)
    result = {'split':'validation','checkpoint':json.loads((run_dir/'best_validation.json').read_text()),
              'macro':summarize_rows(rows),'per_protein':rows, 'crossfit':{},
              'scope':'Checkpoint selected on these validation proteins. Point AF3 and probabilistic OTD are distinguished. Test not accessed.'}
    for space in ('plddt','pae_raw','pae_binned'):
        result[space+'_paired_rho_difference_otd_minus_af3'] = bootstrap([r[space+'_otd_rho']-r[space+'_af3_rho'] for r in rows])
        result[space+'_paired_mae_difference_otd_minus_af3'] = bootstrap([r[space+'_otd_mae']-r[space+'_af3_mae'] for r in rows])
    for space in records:result['crossfit'][space] = crossfit(records[space],100 if space=='plddt' else 31.75)
    result['protocol'] = evaluate_protocol(paths,num_samples=64,max_pairs=2048,seed=0)
    result['calibration'] = observable_calibration(paths,num_samples=64)
    return result


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('run_dir',type=Path)
    args = parser.parse_args()
    result = audit(args.run_dir)
    destination = args.run_dir/'results_audit_v2.json'
    destination.write_text(json.dumps(result,indent=2,default=lambda v:v.tolist() if isinstance(v,np.ndarray) else float(v))+'\n')
    print('Saved',destination,flush=True)
