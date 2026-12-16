#!/usr/bin/env python3
"""Aggregate previously FDR-corrected group maps, not a new analysis."""
import argparse, json, hashlib
from pathlib import Path
import numpy as np
import nibabel as nib

MODELS={'PhonCog_joint':['Phon_AnnaK','Phon_NN','Cog_AnnaK','Cog_NN'],
        'Phon_only':['Phon_AnnaK','Phon_NN'], 'Cog_only':['Cog_AnnaK','Cog_NN'],'intercept':['ISC']}
KEYS=('left','right','midline')
DEFAULT=Path('/Volumes/research_mac/ebm09004/MyersLab/Andrew/BARBIE/Participant_Data')
def run(args):
    roi=args.public/'data/roi_summary.json'
    d=json.loads(roi.read_text())
    base=args.participant_data
    fdr=args.fdr_dir or base/'ISC_results_censored05/FDR_AFNI_comparison'
    mask_path=args.mask or base/'Group_Mask/groupmask_BARBIE_masked+tlrc.HEAD'
    mi=nib.load(str(mask_path)); mask=np.squeeze(mi.get_fdata())>0
    if mask.ndim!=3 or int(mask.sum())!=d['mask_voxels']:
        raise ValueError('Mask shape or count does not match the original analysis.')
    if not np.isclose(abs(np.linalg.det(mi.affine[:3,:3])),d['voxel_mm3']):
        raise ValueError('Voxel volume does not match the original analysis.')
    ijk=np.column_stack(np.where(mask)); x=nib.affines.apply_affine(mi.affine,ijk)[:,0]
    sides={'left':x< -1e-5,'right':x>1e-5,'midline':np.abs(x)<=1e-5}
    def read(path):
        img=nib.load(str(path)); data=np.squeeze(img.get_fdata())
        if data.shape!=mask.shape or not np.allclose(img.affine,mi.affine,atol=.01,rtol=0):
            raise ValueError('Grid mismatch: '+str(path))
        if not np.isfinite(data[mask]).all():raise ValueError('Nonfinite voxels: '+str(path))
        return data[mask]
    results={}
    for model,effects in MODELS.items():
        results[model]={}
        for effect in effects:
            q=read(fdr/model/f'{effect}_q.nii.gz')
            b=read(fdr/model/f'{effect}_beta_FDRq05.nii.gz')
            if np.any((q<0)|(q>1)):raise ValueError('Invalid q values')
            sig=q<=d['fdr_q']; pos=sig&(b>0); neg=sig&(b<0)
            expected=d['whole_mask'][model if model in ('PhonCog_joint','intercept') else 'separate'][effect]
            if [int(pos.sum()),int(neg.sum())]!=expected:
                raise ValueError(f'Whole-mask count mismatch: {model} {effect}')
            results[model][effect]={k:{'positive':int((pos&s).sum()),'negative':int((neg&s).sum())} for k,s in sides.items()}
            print(model,effect,results[model][effect])
    out=dict(schema=1,roi_sha256=hashlib.sha256(roi.read_bytes()).hexdigest(),roi_source_sha256=d['source_sha256'],
             stats_space=d['stats_space'],mask_voxels=d['mask_voxels'], voxel_mm3=d['voxel_mm3'],fdr_q=d['fdr_q'],
             definition='NIfTI RAS+ voxel center x<0 left, x>0 right, x=0 midline (1e-5 mm tolerance); full analysis mask',
             counts={k:int(s.sum()) for k,s in sides.items()},models=results)
    target=args.public/'data/hemisphere_summary.json'
    tmp=target.with_suffix('.json.tmp');tmp.write_text(json.dumps(out,indent=2)+'\n');tmp.replace(target)
    print('Saved',target,'| Verified all 9 maps against original whole-mask FDR counts.')
if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--public',type=Path,default=Path('public'));p.add_argument('--participant-data',type=Path,default=DEFAULT);p.add_argument('--fdr-dir',type=Path);p.add_argument('--mask',type=Path)
    run(p.parse_args())
