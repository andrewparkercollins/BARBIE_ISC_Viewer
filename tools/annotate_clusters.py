#!/usr/bin/env python3
"""Compute regional overlap, network overlap & spatial meta-analytic profiles
from existing prepared maps. Never downloads or transmits study data.
"""
import argparse, hashlib, json, re, subprocess
from pathlib import Path
from datetime import datetime, timezone
import numpy as np
import nibabel as nib
from nibabel.processing import resample_from_to
from scipy.ndimage import label, generate_binary_structure

NN2 = generate_binary_structure(3, 2)
HERE = Path(__file__).resolve().parent

def read_json(path):
    return json.loads(Path(path).read_text())

def sha(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for block in iter(lambda: f.read(1024**2), b''):
            h.update(block)
    return h.hexdigest()

def same_grid(a, b):
    return a.shape[:3] == b.shape[:3] and np.allclose(a.affine, b.affine, atol=0.01, rtol=0)

def resolve(root, p):
    return (root / p).resolve()

def check_source(item, target_space):
    for k in ('id','name','path','source_space','registered_space','source','version'):
        if not isinstance(item.get(k), str) or not item[k].strip():
            raise ValueError(f'Missing {k}: {item}')
    if any('REPLACE' in str(item.get(k,'')) or '/PATH/' in str(item.get(k,'')) for k in ('path','source_space','registered_space','registration','version','labels')):
        raise ValueError(f"{item['id']}: resolve placeholders before annotation.")
    if item['registered_space'] != target_space:
        raise ValueError(f"{item['id']}: registered_space must exactly match {target_space}. Register to the verified template first.")
    if item['source_space'] != target_space and not item.get('registration'):
        raise ValueError(f"{item['id']}: supply a documented validated cross-template registration; matching affine is not enough.")

def load_grid(item, root, target, order):
    p = resolve(root,item['path'])
    img = nib.load(str(p))
    if len(img.shape) != 3:
        raise ValueError(f"{item['id']}: expected a single 3D volume; split 4D maps first.")
    if not same_grid(img,target):
        # Explicit verified same-template only. This is sampling, not registration.
        img = resample_from_to(img, (target.shape[:3], target.affine), order=order,
                               mode='constant', cval=0 if order==0 else np.nan)
    data = np.asarray(img.dataobj,dtype=np.float32)
    if not np.all(np.isfinite(data)) and order == 0:
        raise ValueError(f"{item['id']}: nonfinite labels")
    return data, sha(p)

def labeltable(item, root):
    if isinstance(item.get('labels'), dict):
        raw = item['labels']
    elif item.get('labels'):
        p = resolve(root,item['labels'])
        if p.suffix=='.json':
            raw = read_json(p)
        else:
            raw = {}
            for line in p.read_text().splitlines():
                if not line.strip() or line.startswith('#'): continue
                parts=line.split('\t',1)
                if parts[0].lower() in ('id','index','value'): continue
                if len(parts)!=2: raise ValueError(f'Expected ID<TAB>label in {p}: {line}')
                raw[parts[0]]=parts[1]
    else:
        p=resolve(root,item['path'])
        msg=subprocess.check_output(['3dinfo','-labeltable',str(p)],text=True)
        raw=dict(re.findall(r'^\s*"?([0-9]+)"?\s+"([^"]+)"\s*$',msg,re.M))
        if not raw:
            raise ValueError(f"{item['id']}: AFNI labeltable unavailable. Supply official ID-to-label TSV/JSON.")
    return {int(k):str(v) for k,v in raw.items() if int(k)>0}

def component_maps(tmap, tcut, affine):
    """Recreate original sorting and peak convention exactly; label positive and negative independently."""
    results=[]
    for sign in (1,-1):
        ids, n=label(np.isfinite(tmap) & (sign*tmap>=tcut),structure=NN2)
        flat=ids.ravel()
        sizes=np.bincount(flat,minlength=n+1)
        # Peak selection deterministic with the same C-order np.where as prepare_data.
        present=np.flatnonzero(flat)
        order=np.argsort(flat[present],kind='stable')
        grouped=present[order]
        bounds=np.r_[0,np.cumsum(sizes[1:])]
        values=tmap.ravel()
        rows=[]
        for i in range(1,n+1):
            idx=grouped[bounds[i-1]:bounds[i]]
            peak=idx[np.argmax(sign*values[idx])]
            ijk=np.unravel_index(peak,tmap.shape)
            xyz=(affine @ np.array([*ijk,1]))[:3]
            rows.append({'sign':'positive' if sign==1 else 'negative','voxels':int(len(idx)),
                         'peak_t':round(float(values[peak]),5),'peak_xyz':[round(float(x),3) for x in xyz],
                         'idx':idx,'peak':int(peak)})
        results.extend(rows)
    return sorted(results,key=lambda r:r['voxels'],reverse=True)

def verify_rows(current, old, tag):
    if len(current)!=len(old): raise ValueError(f'{tag}: cluster count changed. Rebuild annotations from the exact prepared dataset.')
    for i,(a,b) in enumerate(zip(current,old)):
        if a['sign']!=b['sign'] or a['voxels']!=b['voxels'] or not np.allclose(a['peak_xyz'],b['peak_xyz'],atol=.0011,rtol=0) or abs(a['peak_t']-b['peak_t'])>.000011:
            raise ValueError(f'{tag}: cluster {i+1} differs from manifest. No labels written.')

def norm(s):
    return re.sub(r'[^a-z0-9]','',s.lower())

def reference(label, references, overrides=None):
    # Exact canonical labels or explicit alias matches only; no fuzzy assignment.
    if overrides and label in overrides: return overrides[label]
    name=re.sub(r'^(ctx[-_])?(lh|rh|left|right)[-_ ]*','',label,flags=re.I)
    name=re.sub(r'[-_ ]*(left|right|lh|rh)$','',name,flags=re.I)
    key=norm(name)
    for item in references:
        if key in [norm(x) for x in item['aliases']]: return item['id']
    return None

def compute_annotation(row, atlases, networks, termmaps, top):
    idx=row['idx']; n=row['voxels']; peak=row['peak']; out={'atlas':{}, 'networks':{}, 'decoding':{}}
    for a in atlases:
        ids, counts=np.unique(a['data'][idx], return_counts=True)
        ranked=sorted(((int(i), int(c)) for i,c in zip(ids,counts) if i>0),key=lambda x:(-x[1],x[0]))
        # Entire cluster is denominator, not just labeled tissue.
        regions=[{'id':str(i),'voxels':c,'percent':round(100*c/n,4)} for i,c in ranked]
        unlabelled=n-sum(c for _,c in ranked)
        peak_id=int(a['data'][peak])
        out['atlas'][a['id']]={'regions':regions,'unlabelled_voxels':unlabelled,'unlabelled_percent':round(100*unlabelled/n,4),
                               'peak_id':str(peak_id) if peak_id else None}
    for a in networks:
        vals=a['data'][idx]; finite=np.isfinite(vals)
        out['networks'][a['id']]={'mean_probability':round(float(np.mean(vals[finite]))*100,3) if finite.any() else None,
                                  'coverage':round(100*int(finite.sum())/n,3),
                                  'above_threshold_percent':round(100*int(np.sum(finite & (vals>=a['threshold'])))/n,3),
                                  'peak_probability':round(float(a['data'][peak])*100,3) if np.isfinite(a['data'][peak]) else None}
    for a in termmaps:
        vals=a['data'][idx]; good=np.isfinite(vals); coverage=100*good.sum()/n
        if not good.any() or coverage < 95: continue
        # Spatial descriptive score, never a p-value or reverse inference.
        score=float(vals[good].mean())
        out['decoding'].setdefault(a['group'],[]).append({'id':a['id'],'score':round(score,5),'coverage':round(float(coverage),2)})
    for group, vals in out['decoding'].items():
        out['decoding'][group]=sorted(vals,key=lambda x:(-x['score'],x['id']))[:top]
    return out

def atlas_profiles(atlas, termmaps, top):
    """Mean term-map values across *entire* parcel in viewer grid, not just the cluster."""
    if not termmaps:return {}
    labels, inverse=np.unique(atlas['data'],return_inverse=True)
    counts=np.bincount(inverse,minlength=len(labels))
    profiles={str(int(i)):{} for i in labels if i>0}
    for term in termmaps:
        vals=term['data'];valid=np.isfinite(vals)
        n=np.bincount(inverse[valid],minlength=len(labels))
        sums=np.bincount(inverse[valid],weights=vals[valid],minlength=len(labels))
        for j,i in enumerate(labels):
            if i==0 or n[j]==0 or n[j]/counts[j]<.95:continue
            profiles[str(int(i))].setdefault(term['group'],[]).append({'id':term['id'],'score':round(float(sums[j]/n[j]),5),'coverage':round(float(100*n[j]/counts[j]),2)})
    for groups in profiles.values():
        for group,val in groups.items():groups[group]=sorted(val,key=lambda x:(-x['score'],x['id']))[:top]
    return profiles


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--public',default='public')
    p.add_argument('--config',required=True,help='Source/registration JSON (see roi_sources.example.json)')
    p.add_argument('--stats-space',required=True,help='Exact VERIFIED template, not generic TLRC or MNI')
    p.add_argument('--top-terms',type=int,default=12)
    args=p.parse_args()
    if args.stats_space.lower() in ('tlrc','mni','unknown','orig','standard'):
        p.error('Provide precise verified template name, e.g. TT_N27 or MNI_2009c_asym, not a generic space.')
    if args.top_terms<1: p.error('--top-terms must be positive')
    root=Path(args.config).resolve().parent
    config=read_json(args.config); public=Path(args.public).resolve(); data=public/'data'
    manifest_path=data/'manifest.json'; manifest=read_json(manifest_path)
    target=nib.load(str(data/manifest['underlay']))
    refs=read_json(HERE/'region_reference.json')
    if config.get('reference_overrides'):
        extra=read_json(resolve(root,config['reference_overrides']))
        refs['entries']+=extra['entries']; refs['citations'].update(extra['citations'])
    ref_ids={x['id'] for x in refs['entries']}
    if len(ref_ids)!=len(refs['entries']): raise ValueError('Duplicate functional reference IDs')
    meta={'schema':1,'generated_at':datetime.now(timezone.utc).isoformat(),'manifest_generated_at':manifest['generated_at'],
          'manifest_sha256':sha(manifest_path),'stats_space':args.stats_space,'shape':list(target.shape[:3]),
          'affine':target.affine.tolist(),'atlases':{},'networks':{},'terms':{},'clusters':{},'references':refs,
          'decoding_method':'Mean signed map value within cluster; rank separately within each group; maps with <95% finite coverage excluded; values describe spatial similarity, not significance or posterior probability.',
          'top_terms':args.top_terms,'t_map_sha256':{}}
    atlases=[]; networks=[]; terms=[]; ids=set()
    for group, coll in [('atlases',atlases),('networks',networks),('terms',terms)]:
        for item in config.get(group,[]):
            check_source(item,args.stats_space)
            if item['id'] in ids: raise ValueError(f"Duplicate source ID {item['id']}")
            ids.add(item['id'])
            volume, checksum=load_grid(item,root,target,0 if group=='atlases' else 1)
            info={k:v for k,v in item.items() if k not in ('path','labels','reference_map','data','support_path')}
            if group!='atlases' and item.get('support_path'):
                support, support_checksum=load_grid({**item,'path':item['support_path']},root,target,0)
                volume=np.where(support>0,volume,np.nan)
                info['support_sha256']=support_checksum
            info['sha256']=checksum
            if group=='atlases':
                if np.any(volume<0) or not np.allclose(volume,np.rint(volume),atol=1e-5,rtol=0):
                    raise ValueError(f"{item['id']}: discrete nonnegative integer labels required; use an official maximum-probability map rather than binning probability volumes.")
                arr=np.rint(volume).astype(np.int32); names=labeltable(item,root)
                if not names: raise ValueError(f"{item['id']}: No atlas labels")
                missing=set(np.unique(arr).tolist())-set(names)-{0}
                if missing: raise ValueError(f"{item['id']}: missing official names for IDs {sorted(missing)}")
                override=item.get('reference_map',{})
                if not set(override.values())<=ref_ids: raise ValueError('Unknown reference override ID')
                info['regions']={str(i):{'name':name,'reference':reference(name,refs['entries'],override)} for i,name in names.items()}
                coll.append({'id':item['id'],'data':arr.ravel()})
            elif group=='networks':
                scale=item.get('probability_scale')
                if scale not in (1,100): raise ValueError(f"{item['id']}: probability_scale must be 1 or 100")
                arr=volume/scale
                finite=arr[np.isfinite(arr)]
                if not finite.size or finite.min() < -1e-6 or finite.max() > 1+1e-6: raise ValueError(f"{item['id']}: invalid probability range")
                threshold=item.get('threshold',.25)
                if not 0<threshold<=1: raise ValueError('Network threshold must be in (0,1]')
                info['threshold']=threshold
                coll.append({'id':item['id'],'data':np.clip(arr,0,1).ravel(),'threshold':threshold})
            else:
                if not item.get('group') or not item.get('units'): raise ValueError('Term maps require group and units; group only comparable maps')
                coll.append({'id':item['id'],'group':item['group'],'data':volume.ravel()})
            meta[group][item['id']]=info
            print(f'Loaded {group}: {item["name"]}',flush=True)
    if not (atlases or networks or terms): raise ValueError('Config includes no sources; do not generate an empty annotation file.')
    # One group must have one unit type; independently ranked NeuroQuery / Neurosynth.
    units={}
    for item in meta['terms'].values():
        if item['group'] in units and units[item['group']]!=item['units']: raise ValueError('Incompatible units in term-map group')
        units[item['group']]=item['units']
    for atlas in atlases:
        meta['atlases'][atlas['id']]['region_profiles']=atlas_profiles(atlas,terms,args.top_terms)
    for effect,pvals in manifest['clusters'].items():
        t_path=data/f'{effect}_t.nii.gz';meta['t_map_sha256'][effect]=sha(t_path)
        target_map=nib.load(str(t_path))
        if not same_grid(target,target_map): raise ValueError(f'{effect}: t map grid mismatch')
        tmap=np.asarray(target_map.dataobj,dtype=np.float32)
        meta['clusters'][effect]={}
        for threshold, old in pvals.items():
            rows=component_maps(tmap,manifest['t_thresholds'][threshold],target_map.affine)
            verify_rows(rows,old,f'{effect}/{threshold}')
            meta['clusters'][effect][threshold]=[compute_annotation(r,atlases,networks,terms,args.top_terms) for r in rows]
            print(f'{effect} p={threshold}: annotated {len(rows)} clusters',flush=True)
    dest=data/'roi_annotations.json'; tmp=dest.with_suffix('.tmp')
    tmp.write_text(json.dumps(meta,separators=(',',':'),allow_nan=False))
    tmp.replace(dest); print(f'Wrote {dest} ({dest.stat().st_size:,} bytes). Keep private with dataset.')
if __name__=='__main__': main()
