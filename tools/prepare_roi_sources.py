#!/usr/bin/env python3
"""Prepare a local ROI source inventory: installed AFNI maps, EvLab Figshare
release listing/download, and optional NeuroQuery model-generated term maps.
This does not register images: register/QC distinct templates before analysis.
"""
import argparse, hashlib, json, re, shutil, subprocess, urllib.request
from pathlib import Path
from importlib.metadata import version
import nibabel as nib
from annotate_clusters import sha, labeltable

AFNI_URL='https://afni.nimh.nih.gov/pub/dist/doc/program_help/whereami_afni.html'
AFNI=[
 ('dk','Desikan–Killiany + subcortical (AFNI FreeSurfer)','TT_N27','FS.afni.TTN27.nii.gz'),
 ('dk','Desikan–Killiany + subcortical (AFNI FreeSurfer)','MNI_2009c_asym','FS.afni.MNI2009c_asym.nii.gz'),
 ('macro','AFNI macroanatomical labels (N27)','TT_N27','TT_caez_ml_18+tlrc.HEAD'),
 ('cyto','Eickhoff–Zilles cytoarchitectonic atlas 2.2 (MPM)','TT_N27','TT_caez_mpm_22+tlrc.HEAD'),
 ('ba','Brodmann–Pijnenburg','MNI_N27','Brodmann.nii.gz'),
 ('ba','Brodmann–Pijnenburg (AFNI)','MNI_2009c_asym','Brodmann_pijn_afni.nii.gz'),
 ('julich','Jülich-Brain v3.1 (MPM)','MNI_2009c_asym','Julich_MNI2009c_v3.1.nii.gz'),
 ('hcp','Glasser HCP v1.0','MNI_2009c_asym','MNI_Glasser_HCP_v1.0.nii.gz'),
 ('brainnetome','Brainnetome 1.0 (MPM)','MNI','BN_Atlas_246_1mm.nii.gz')
]
ARTICLES={'lana':20425209,'md':22306348}
DEFAULT_TERMS=[
 'speech perception','auditory processing','phonology','lexical access','semantic processing',
 'sentence comprehension','syntax','morphology','language comprehension','speech production',
 'verbal working memory','attention','cognitive control','executive function','working memory',
 'episodic memory','reward','emotion','motor control','somatosensory','visual perception','social cognition',
 'decision making','inhibition','learning','navigation','pain','interoception'
]
def figshare(article):
    url=f'https://api.figshare.com/v2/articles/{article}'
    with urllib.request.urlopen(url,timeout=60) as r: return json.load(r)
def get_file(which,file_id,out):
    a=figshare(ARTICLES[which])
    f=next((x for x in a['files'] if str(x['id'])==str(file_id)),None)
    if not f: raise ValueError('File ID not in this source release')
    out.mkdir(parents=True,exist_ok=True); dest=out/Path(f['name']).name
    with urllib.request.urlopen(f['download_url'],timeout=120) as r, dest.open('wb') as w: shutil.copyfileobj(r,w)
    if dest.stat().st_size!=f['size']: raise ValueError('File size mismatch')
    if f.get('computed_md5'):
        h=hashlib.md5()
        with dest.open('rb') as r:
            for b in iter(lambda:r.read(1024**2),b''): h.update(b)
        if h.hexdigest()!=f['computed_md5']: raise ValueError('Figshare checksum mismatch')
    receipt={'file':dest.name,'sha256':sha(dest),'article':a.get('url_public_html'),'doi':a.get('doi'),'version':a.get('version'),'license':a.get('license'),'metadata':f}
    dest.with_suffix(dest.suffix+'.provenance.json').write_text(json.dumps(receipt,indent=2))
    print(f'Downloaded {dest}. Extract the documented volumetric atlas, confirm release template, units & license.')
def afni_config(space,out,afni_dir,include_cross=False):
    if space in ('MNI','TLRC','unknown'): raise ValueError('Provide exact verified template name')
    if not afni_dir:
        afni=shutil.which('afni')
        if not afni: raise ValueError('AFNI unavailable; use a manual config or --afni-dir')
        afni_dir=Path(afni).resolve().parent
    v=subprocess.check_output(['afni','-ver'],text=True).strip() if shutil.which('afni') else 'local AFNI release (verify)'
    config={'atlases':[],'networks':[],'terms':[]}
    for id,name,src,filename in sorted(AFNI,key=lambda row:row[2]!=space):
        if src!=space and not include_cross: continue
        if src=='MNI':print(f'SKIP {filename}: verify the original precise template manually.');continue
        if any(x['id']==id for x in config['atlases']):continue
        f=Path(afni_dir)/filename
        if not f.exists(): print(f'SKIP (not installed): {filename}');continue
        item={'id':id,'name':name,'path':str(f.resolve()),'source_space':src,'registered_space':src,'source':AFNI_URL,'version':v}
        try:
            labs=labeltable(item,Path('.'))
            # Check label values, converting AFNI BRIK/HEAD via nibabel if needed.
            import numpy as np
            arr=np.asarray(nib.load(str(f)).dataobj)
            if arr.ndim==4 and arr.shape[-1]==1:
                # Store single-volume NIfTI retaining the atlas labels in JSON.
                img=nib.load(str(f)); converted=out.parent/(id+'_source.nii.gz')
                nib.save(nib.Nifti1Image(arr[...,0],img.affine),str(converted));item['path']=str(converted.resolve());arr=arr[...,0]
            if arr.ndim!=3 or not np.all(np.isfinite(arr)) or not np.allclose(arr,np.rint(arr),atol=1e-5,rtol=0): raise ValueError('not a single integer volume')
            missing=set(np.unique(arr).astype(int))-set(labs)-{0}
            if missing: raise ValueError(f'missing label IDs {sorted(missing)}')
            item['labels']={str(k):v for k,v in labs.items()}
        except Exception as e:
            print(f'SKIP {filename}: {e}. Supply official ID-to-name LUT manually.');continue
        config['atlases'].append(item);print(f'Added {name}')
    if not config['atlases']: raise ValueError('No installed AFNI atlas + official labeltable found.')
    if out.exists(): raise FileExistsError(f'{out} exists; refusing to erase source config')
    out.parent.mkdir(parents=True,exist_ok=True); out.write_text(json.dumps(config,indent=2));print(f'Wrote {out}')
def neuroquery(out,terms,source_space):
    """Generate offline maps. User must establish exact source template before using."""
    from neuroquery import fetch_neuroquery_model, NeuroQueryModel
    model_dir=fetch_neuroquery_model()
    model=NeuroQueryModel.from_data_dir(model_dir)
    out.mkdir(parents=True,exist_ok=True)
    config=[]
    for term in terms:
        tag=re.sub('[^a-z0-9]+','_',term.lower()).strip('_')
        img=model(term)['brain_map']
        dest=out/(tag+'.nii.gz'); nib.save(img,str(dest))
        config.append({'id':'nq_'+tag,'name':term,'group':'NeuroQuery prediction','units':'predicted map score',
                       'path':str(dest.resolve()),'source_space':source_space,'registered_space':source_space,
                       'source':'https://github.com/neuroquery/neuroquery','version':f'neuroquery {version("neuroquery")}; model: {Path(model_dir).name}'})
        print(f'Generated {term}',flush=True)
    (out/'terms.json').write_text(json.dumps({'terms':config},indent=2))
    print('Use terms.json only after verifying template correspondence; align to study template if necessary.')
def main():
    p=argparse.ArgumentParser(description=__doc__); s=p.add_subparsers(dest='command',required=True)
    a=s.add_parser('afni',help='Create config from installed AFNI datasets in exact same template')
    a.add_argument('--space',required=True);a.add_argument('--output',type=Path,required=True);a.add_argument('--afni-dir',type=Path);a.add_argument('--include-cross-space',action='store_true',help='Inventory other source templates too; align and QC before use')
    a=s.add_parser('figshare-list',help='List exact downloadable files in release');a.add_argument('source',choices=ARTICLES)
    a=s.add_parser('figshare-get',help='Download one file selected from release list');a.add_argument('source',choices=ARTICLES);a.add_argument('id');a.add_argument('--out',type=Path,required=True)
    a=s.add_parser('neuroquery',help='Generate selected term maps using published model');a.add_argument('--out',type=Path,required=True);a.add_argument('--source-space',required=True);a.add_argument('--terms',type=Path,help='UTF-8 file, one term per line')
    a=s.add_parser('neurosynth',help='Inventory downloaded association-test z maps (not scraping)')
    a.add_argument('--input',type=Path,required=True);a.add_argument('--output',type=Path,required=True)
    a.add_argument('--source-space',required=True);a.add_argument('--version',required=True,help='Neurosynth release and map correction/version')
    args=p.parse_args()
    if args.command=='afni':
        args.output.parent.mkdir(parents=True,exist_ok=True);afni_config(args.space,args.output,args.afni_dir,args.include_cross_space)
    elif args.command=='figshare-list':
        obj=figshare(ARTICLES[args.source]);print(json.dumps({k:obj.get(k) for k in ('title','doi','version','license','description')},indent=2));print('ID\tBytes\tFilename')
        for f in obj['files']:print(f"{f['id']}\t{f['size']}\t{f['name']}")
    elif args.command=='figshare-get':get_file(args.source,args.id,args.out)
    elif args.command=='neurosynth':
        if args.output.exists():raise FileExistsError(args.output)
        maps=[]
        for f in sorted(args.input.glob('*.nii*')):
            m=re.fullmatch(r'(.+)_association-test_z(?:_FDR_[0-9.]+)?\.nii(?:\.gz)?',f.name)
            if not m:continue
            term=m.group(1).removeprefix('terms_').replace('_',' '); tag=re.sub(r'[^a-z0-9]+','_',term.lower()).strip('_')
            if not tag:continue
            maps.append({'id':'ns_'+tag,'name':term,'group':'Neurosynth association','units':'association z','path':str(f.resolve()),
                         'source_space':args.source_space,'registered_space':args.source_space,'source':'https://neurosynth.org/faq/','version':args.version})
        if not maps:raise ValueError('No association-test z NIfTIs matched the official filename convention. Make a manual config if renamed.')
        if len({x['id'] for x in maps})!=len(maps):raise ValueError('Duplicate terms; choose one comparable map per term and one correction scheme.')
        args.output.parent.mkdir(parents=True,exist_ok=True);args.output.write_text(json.dumps({'terms':maps},indent=2));print(f'Wrote {args.output} for {len(maps)} terms. Verify exact native template & correction, then align if needed.')
    else:neuroquery(args.out,[x.strip() for x in args.terms.read_text().splitlines() if x.strip()] if args.terms else DEFAULT_TERMS,args.source_space)
if __name__=='__main__':main()
