#!/usr/bin/env python3
"""Regenerate only sagittal PNGs, from prepared NIfTIs. Never rewrite NIfTIs or the data manifest."""
import argparse, json, shutil, tempfile
from pathlib import Path
import numpy as np
import nibabel as nib
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--public',type=Path,default=Path('public'))
    p.add_argument('--write',action='store_true',help='Replace sagittal PNGs after generation; existing files are backed up.')
    args=p.parse_args()
    data=args.public/'data'; dest=args.public/'montages'
    m=json.loads((data/'manifest.json').read_text())
    anat=nib.as_closest_canonical(nib.load(data/m['underlay']))
    arr=anat.get_fdata(dtype=np.float32)
    if nib.aff2axcodes(anat.affine)!=('R','A','S'):raise ValueError('Underlay cannot be converted to canonical RAS.')
    lo,hi=np.percentile(arr[np.isfinite(arr)],[2,98])
    if hi<=lo:lo,hi=float(arr.min()),float(arr.max())
    sizes=m['t_thresholds']; effects=list(m['clusters'])
    jobs=[]
    for effect in effects:
        for pval,cut in sizes.items():
            for mode in ('voxel','cluster'):
                stem=f'{effect}_p{pval}_{mode}'
                # Use the exact prepared anatomical display layer, not rerun the statistical model.
                src=data/'display'/f'{stem}.nii.gz'
                if not src.exists():raise FileNotFoundError(src)
                overlay=nib.as_closest_canonical(nib.load(src))
                if overlay.shape!=anat.shape or not np.allclose(overlay.affine,anat.affine,atol=.01):
                    raise ValueError(f'Display map grid differs from underlay: {src}; no montage images changed.')
                if not np.isfinite(float(cut)) or float(cut)<=0:
                    raise ValueError(f'Invalid threshold: {cut}')
                jobs.append((stem,src,float(cut) if mode=='voxel' else 1e-7,mode))
    print(f'{len(jobs)} sagittal montages; anterior left, superior up. Only PNGs are changed.')
    if not args.write:
        print('Dry run passed: all image grids match the anatomical underlay. Run again with --write to regenerate.');return
    dest.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='barbie-sagittal-') as temp:
        stage=Path(temp)
        for stem,src,cut,mode in jobs:
            overlay=nib.as_closest_canonical(nib.load(src))
            if overlay.shape!=anat.shape or not np.allclose(overlay.affine,anat.affine,atol=.01):
                raise ValueError(f'Display map grid differs from underlay: {src}; no montage images changed.')
            ov=overlay.get_fdata(dtype=np.float32)
            ov=np.where(np.isfinite(ov),ov,0)
            ids=np.linspace(round(arr.shape[0]*.12),round(arr.shape[0]*.88),15).astype(int)
            fig,axs=plt.subplots(3,5,figsize=(16,9),facecolor='#081322')
            for ax,index in zip(axs.flat,ids):
                # Canonical +Y = anterior; mirror the Y axis, not the Z axis.
                # Z stays vertical with origin=lower.
                a=arr[index,:,:].T[:,::-1]; v=ov[index,:,:].T[:,::-1]
                aspect=anat.header.get_zooms()[2]/anat.header.get_zooms()[1]
                ax.imshow(a,cmap='gray',vmin=lo,vmax=hi,interpolation='nearest',origin='lower',aspect=aspect)
                for c, cmap, vmin,vmax in [(np.ma.masked_where(v<cut,v),'autumn',cut,max(12,cut+.1)),(np.ma.masked_where(v>-cut,v),'winter_r',-max(12,cut+.1),-cut)]:
                    ax.imshow(c,cmap=cmap,vmin=vmin,vmax=vmax,alpha=.82,interpolation='nearest',origin='lower',aspect=aspect)
                mm=(anat.affine@np.array([index,(anat.shape[1]-1)/2,(anat.shape[2]-1)/2,1]))[0]
                ax.set_title(f'x = {mm:.0f} mm',color='#c9dcee',fontsize=9);ax.axis('off')
                ax.text(.02,.5,'A',transform=ax.transAxes,color='white',ha='left',va='center',fontsize=9)
                ax.text(.98,.5,'P',transform=ax.transAxes,color='white',ha='right',va='center',fontsize=9)
            effect, rest = stem.split('_p',1)
            pval=rest.rsplit('_',1)[0]
            mode_label='NN2 cluster extent' if mode=='cluster' else 'voxelwise'
            fig.suptitle(f'BARBIE · {effect} · two-sided p={pval} · {mode_label} · sagittal (anterior left)',color='white',fontsize=16)
            fig.tight_layout(rect=[0,0,1,.95]);fig.savefig(stage/f'{stem}_sagittal.png',dpi=120,facecolor=fig.get_facecolor());plt.close(fig)
        backup=Path(tempfile.mkdtemp(prefix='BARBIE_sagittal_backup_',dir=Path.home()))
        for f in stage.glob('*.png'):
            target=dest/f.name
            if target.exists():shutil.copy2(target,backup/f.name)
            shutil.copy2(f,target)
        print('Finished. Backup of any previous sagittal PNGs:',backup)
if __name__=='__main__':main()
