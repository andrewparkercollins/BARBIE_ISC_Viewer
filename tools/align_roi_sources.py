#!/usr/bin/env python3
"""Apply a user-verified AFNI template-to-template warp to source atlases/maps.

Requires a JSON inventory of native 3D source maps (same source_space and
registered_space) and a mapping per source template to a reviewed transform.
Does not estimate or validate registration; only applies an explicitly reviewed
warp. No study data leaves the local system.
"""
import argparse, json, subprocess, re
from pathlib import Path
import numpy as np
import nibabel as nib
from annotate_clusters import labeltable, read_json, same_grid, sha

def abs_path(root,path): return str((root/path).resolve())
def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--config',required=True,help='JSON source inventory in native spaces')
    ap.add_argument('--warps',required=True,help='JSON keyed by source template (nwarp string and qc_note); AFNI pull transforms')
    ap.add_argument('--target-space',required=True,help='Exact verified statistical template')
    ap.add_argument('--master',required=True,help='Prepared viewer underlay NIfTI in target grid/template')
    ap.add_argument('--output',required=True,help='Output JSON configuration in new directory')
    args=ap.parse_args();cp=Path(args.config).resolve();wp=Path(args.warps).resolve();out=Path(args.output).resolve()
    if args.target_space.lower() in ('mni','tlrc','unknown','orig','standard'):ap.error('Provide a precise verified template')
    if out.exists():ap.error('Output configuration already exists; use a new output path')
    cfg=read_json(cp);warps=read_json(wp);target=nib.load(args.master)
    out.parent.mkdir(parents=True,exist_ok=True)
    for group in ('atlases','networks','terms'):
        for x in cfg.get(group,[]):
            src=x['registered_space']; path=abs_path(cp.parent,x['path'])
            if src!=x['source_space']:raise ValueError('Start with a native source-map inventory, not a previously transformed map')
            if isinstance(x.get('labels'),str):x['labels']=abs_path(cp.parent,x['labels'])
            if x.get('support_path'):x['support_path']=abs_path(cp.parent,x['support_path'])
            x['path']=path
            if src==args.target_space:continue
            tr=warps.get(src)
            if not tr or not tr.get('nwarp') or not tr.get('qc_note') or 'REPLACE' in tr['qc_note']:
                raise ValueError(f'{src}: no verified template-to-template AFNI warp and QC note.')
            if not re.fullmatch(r'[A-Za-z0-9_-]+',x['id']):raise ValueError('IDs must be alphanumeric, underscore, hyphen')
            stem=out.parent/x['id'];new=Path(str(stem)+'_aligned.nii.gz')
            if new.exists():raise FileExistsError(new)
            if group=='atlases':
                x['labels']={str(k):v for k,v in labeltable(x,cp.parent).items()}
            img=nib.load(path);a=np.asarray(img.dataobj,dtype=np.float32)
            if a.ndim!=3:raise ValueError(f"{x['id']}: split 4D source into 3D maps first")
            def warp(source,dest,interp):
                subprocess.run(['3dNwarpApply','-nwarp',tr['nwarp'],'-source',str(source),'-master',str(Path(args.master).resolve()),'-interp','linear','-ainterp',interp,'-prefix',str(dest)],check=True,cwd=wp.parent)
                if not same_grid(nib.load(str(dest)),target):raise ValueError(f'{dest}: result grid does not match master')
            if group=='atlases':
                warp(path,new,'NN')
            else:
                mask=np.isfinite(a)
                if x.get('support_path'):
                    support=nib.load(x['support_path'])
                    if not same_grid(support,img):raise ValueError('Native support mask grid mismatch')
                    mask &= np.asarray(support.dataobj)>0
                support_src=Path(str(stem)+'_support_native.nii.gz');support_out=Path(str(stem)+'_support_aligned.nii.gz')
                cleaned=Path(str(stem)+'_finite_native.nii.gz')
                nib.save(nib.Nifti1Image(mask.astype(np.float32),img.affine),str(support_src))
                nib.save(nib.Nifti1Image(np.where(mask,a,0),img.affine),str(cleaned))
                warp(cleaned,new,'linear');warp(support_src,support_out,'NN')
                x['support_path']=str(support_out.resolve())
            x['original_source_sha256']=sha(path)
            x['path']=str(new.resolve());x['registered_space']=args.target_space
            x['registration']=f'AFNI 3dNwarpApply; reviewed {src} → {args.target_space}; '+tr['qc_note']
            print(f'Aligned {x["name"]}',flush=True)
    if isinstance(cfg.get('reference_overrides'),str):cfg['reference_overrides']=abs_path(cp.parent,cfg['reference_overrides'])
    out.write_text(json.dumps(cfg,indent=2)); print(f'Wrote {out}; visually inspect aligned results before calculating annotations.')
if __name__=='__main__':main()
