#!/usr/bin/env python3
"""Prepare BARBIE 8-volume 3dISC NIfTI for a static GitHub Pages viewer.

Python dependencies: numpy, scipy, nibabel, matplotlib
Usage:
 python tools/prepare_data.py --stats /path/BARBIE_3dISC_PhonCog_joint.nii.gz \
   --underlay /path/MNI_template_matching_group_space.nii.gz

Cluster connectivity NN2: face+edge neighbors, excluding corner-only contacts.
Positive and negative clusters are independent. Cluster-size cutoffs come from
BARBIE motion12 3dClustSim and should not be treated as inferential validation.
"""
import argparse, datetime, json
from pathlib import Path
import numpy as np
import nibabel as nib
from scipy.ndimage import label, generate_binary_structure
from scipy.stats import t as student_t
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt

EFFECTS = [('Phon_AnnaK',0,1),('Phon_NN',2,3),('Cog_AnnaK',4,5),('Cog_NN',6,7)]
PVALS = {'0.010':200,'0.005':126,'0.002':74,'0.001':52}
DF = 72
NN2 = generate_binary_structure(3,2)

parser=argparse.ArgumentParser()
parser.add_argument('--stats',required=True,help='8-sub-brick BARBIE joint model NIfTI')
parser.add_argument('--underlay',required=True,help='Anatomical NIfTI in exactly corresponding space/grid or resampled onto it')
parser.add_argument('--output',default='public',help='Vite public/ directory')
parser.add_argument('--mask',default='',help='Optional group search mask, in same grid/space')
parser.add_argument('--no-montages',action='store_true')
args=parser.parse_args()
output=Path(args.output).resolve();data_dir=output/'data';mont_dir=output/'montages';data_dir.mkdir(parents=True,exist_ok=True);mont_dir.mkdir(parents=True,exist_ok=True)
stats=nib.load(args.stats);anat=nib.load(args.underlay)
if len(stats.shape)!=4 or stats.shape[-1]<8:raise SystemExit(f'Need >=8 volumes; got {stats.shape}')
if stats.shape[:3]!=anat.shape[:3] or not np.allclose(stats.affine,anat.affine,atol=.01):
    raise SystemExit('Underlay and statistics must have identical spatial grid and affine. Resample/verify alignment first.')
if args.mask:
    maskimg=nib.load(args.mask)
    if maskimg.shape[:3]!=stats.shape[:3] or not np.allclose(maskimg.affine,stats.affine,atol=.01):raise SystemExit('Mask is not aligned with statistical grid')
    mask=np.asarray(maskimg.dataobj)>0
else: mask=np.ones(stats.shape[:3],dtype=bool)
voxel_volume=float(np.prod(stats.header.get_zooms()[:3]));
if abs(voxel_volume-8)>1e-3:raise SystemExit(f'Simulation thresholds assume 8 mm^3 voxels; got {voxel_volume}')

def save(data,path):
    hdr=stats.header.copy();hdr.set_data_dtype(np.float32)
    nib.save(nib.Nifti1Image(np.asarray(data,dtype=np.float32),stats.affine,hdr),str(path))

def clusters(tmap,threshold,extent):
    # Returns all voxelwise clusters and a map with extent-surviving voxels.
    filtered=np.zeros_like(tmap,dtype=np.float32)
    rows=[]
    for sign in (+1,-1):
        binary=mask & np.isfinite(tmap) & ((tmap>=threshold) if sign>0 else (tmap<=-threshold))
        index,n=label(binary,structure=NN2)
        for k in range(1,n+1):
            coords=np.where(index==k);size=int(len(coords[0]))
            if not size:continue
            values=tmap[coords]
            peak_idx=int(np.argmax(values) if sign>0 else np.argmin(values))
            ijk=[int(v[peak_idx]) for v in coords]
            xyz=(stats.affine @ np.array([*ijk,1]))[:3]
            rows.append(dict(sign='positive' if sign>0 else 'negative',voxels=size,volume_mm3=round(size*voxel_volume,3),peak_t=round(float(values[peak_idx]),5),peak_xyz=[round(float(v),3) for v in xyz]))
            if size>=extent:filtered[coords]=values
    rows.sort(key=lambda r:r['voxels'],reverse=True)
    return rows,filtered

# Nipype-ish orientation correctness is not automatic: use nibabel canonical reorientation for montages.
from nibabel.orientations import io_orientation, axcodes2ornt, ornt_transform, apply_orientation
orient=ornt_transform(io_orientation(stats.affine),axcodes2ornt(('R','A','S')))
def canonical(v):return apply_orientation(v,orient)
under=np.asarray(anat.dataobj,dtype=np.float32)
ulo,uhi=np.percentile(under[np.isfinite(under)],[2,98])
if uhi<=ulo:ulo,uhi=float(np.min(under)),float(np.max(under))
# dark background and warm/cool signed t-values; anatomical and overlays share the same grid.
def montage(name,p,mode,plane,overlay,cutoff):
    anatomy=canonical(under);ov=canonical(overlay)
    axis={'sagittal':0,'coronal':1,'axial':2}[plane]
    nonzero=np.where(np.any(np.abs(ov)>0,axis=tuple(i for i in range(3) if i!=axis)))[0]
    # Stable slices for cross-effect comparisons: use whole brain central ~85%.
    ids=np.linspace(round(anatomy.shape[axis]*.12),round(anatomy.shape[axis]*.88),15).astype(int)
    fig,axs=plt.subplots(3,5,figsize=(16,9),facecolor='#081322')
    for ax,index in zip(axs.flat,ids):
        axial=np.take(anatomy,index,axis=axis);val=np.take(ov,index,axis=axis)
        # Canonical RAS slices are oriented using np.rot90 below.
        ax.imshow(np.rot90(axial),cmap='gray',vmin=ulo,vmax=uhi,interpolation='nearest')
        val=np.rot90(val);cut=float(cutoff) if mode=='voxel' else 1e-7
        pos=np.ma.masked_where(val<cut,val);neg=np.ma.masked_where(val>-cut,val)
        ax.imshow(pos,cmap='autumn',vmin=cut,vmax=max(12,cut+.1),alpha=.82,interpolation='nearest')
        ax.imshow(neg,cmap='winter_r',vmin=-max(12,cut+.1),vmax=-cut,alpha=.82,interpolation='nearest')
        ax.set_title(f'{plane} slice {index}',color='#c9dcee',fontsize=9);ax.axis('off')
    fig.suptitle(f'BARBIE · {name} · two-sided p={p} · {"NN2 cluster extent" if mode=="cluster" else "voxelwise"}',color='white',fontsize=18)
    fig.tight_layout(rect=[0,0,1,.95]);fig.savefig(mont_dir/f'{name}_p{p}_{mode}_{plane}.png',dpi=120,facecolor=fig.get_facecolor());plt.close(fig)

# We ship a copy on the verified same grid; label it explicitly for provenance.
import shutil
shutil.copyfile(args.underlay,data_dir/'underlay.nii.gz') if str(args.underlay).endswith('.nii.gz') else nib.save(anat,data_dir/'underlay.nii.gz')
manifest={'generated_at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'underlay':'underlay.nii.gz','source_stats':Path(args.stats).name,
          'subjects':77,'df':DF,'voxel_mm3':voxel_volume,'mask_voxels':int(np.sum(mask)), 'connectivity':'NN2', 'fwe_alpha':0.05,
          't_thresholds':{p:float(student_t.isf(float(p)/2,DF)) for p in PVALS},'extents':PVALS,'clusters':{}}
for name,beta_i,t_i in EFFECTS:
    tmap=np.asarray(stats.dataobj[...,t_i],dtype=np.float32)
    if not np.all(np.isfinite(tmap[mask])):print(f'WARNING: nonfinite t values in mask for {name}')
    tmap=np.where(mask & np.isfinite(tmap),tmap,0)
    save(tmap,data_dir/f'{name}_t.nii.gz')
    beta=np.asarray(stats.dataobj[...,beta_i],dtype=np.float32)
    save(np.where(mask&np.isfinite(beta),beta,0),data_dir/f'{name}_beta.nii.gz')
    manifest['clusters'][name]={}
    for p,extent in PVALS.items():
        cutoff=manifest['t_thresholds'][p]
        rows,filtered=clusters(tmap,cutoff,extent)
        manifest['clusters'][name][p]=rows
        save(filtered,data_dir/f'{name}_p{p}_cluster.nii.gz')
        if not args.no_montages:
            voxel=np.where(np.abs(tmap)>=cutoff,tmap,0)
            for plane in ['axial','coronal','sagittal']:
                montage(name,p,'voxel',plane,voxel,cutoff)
                montage(name,p,'cluster',plane,filtered,cutoff)
        print(f'{name}, p={p}: {len(rows)} candidate clusters, {sum(r["voxels"]>=extent for r in rows)} above extent {extent}',flush=True)
with (data_dir/'manifest.json').open('w') as f:json.dump(manifest,f,indent=2)
print(f'Completed: {data_dir / "manifest.json"}. WARNING: do not publish identifiable brain data without approval.')
