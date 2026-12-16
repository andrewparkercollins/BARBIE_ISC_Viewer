#!/usr/bin/env python3
"""Convert the 9-effect aggregate ROI CSV to the static viewer JSON."""
import argparse, csv, hashlib, json, math
from pathlib import Path

MODELS = {
    'PhonCog_joint': ('Phon_AnnaK','Phon_NN','Cog_AnnaK','Cog_NN'),
    'Phon_only': ('Phon_AnnaK','Phon_NN'),
    'Cog_only': ('Cog_AnnaK','Cog_NN'),
    'intercept': ('ISC',),
}
FIELDS = ('Mean_unthresholded','Mean_FDR_significant','Mean_FDR_positive','Mean_FDR_negative','FDR_positive_voxels','FDR_negative_voxels','FDR_total_voxels','FDR_volume_mm3','FDR_positive_pct','FDR_negative_pct','FDR_total_pct')
def convert(source, out):
    rows = list(csv.DictReader(source.open(newline='', encoding='utf-8-sig')))
    regions = {}
    for row in rows:
        rid, model, effect = row['ROI_ID'],row['Model'],row['Effect']
        assert model in MODELS and effect in MODELS[model], (model,effect)
        n = int(row['ROI_voxels'])
        region = regions.setdefault(rid, {'id':rid,'label':row['ROI'],'voxels':n,'volume_mm3':float(row['ROI_volume_mm3']),'models':{}})
        assert region['label']==row['ROI'] and region['voxels']==n
        effects = region['models'].setdefault(model,{})
        assert effect not in effects
        metrics = {k:(float(row[k]) if row[k] else None) for k in FIELDS}
        for k,v in metrics.items():
            assert v is None or math.isfinite(v), (rid,k,v)
        pos,neg,total=(metrics[k] for k in FIELDS[4:7])
        assert pos+neg==total and 0<=total<=n
        assert (metrics['Mean_unthresholded'] is None)==(n==0)
        assert (metrics['Mean_FDR_significant'] is None)==(total==0)
        for count,pct in zip((pos,neg,total),FIELDS[8:]):
            assert (metrics[pct] is None if n==0 else abs(metrics[pct]-100*count/n)<1e-6)
        effects[effect]=metrics
    assert len(regions)==117 and len(rows)==1053
    for r in regions.values():
        assert all(set(r['models'][m])==set(e) for m,e in MODELS.items())
    labeled=sum(r['voxels'] for r in regions.values())
    assert labeled==78288
    result={'schema':1,'source_file':source.name,'source_sha256':hashlib.sha256(source.read_bytes()).hexdigest(),
      'stats_space':'TT_N27','atlas':'Desikan–Killiany + subcortical','subjects':77,'pairs':2926,'mask_voxels':186336,
      'voxel_mm3':8,'fdr_q':0.05,'regions':list(regions.values())}
    # These whole-mask counts and intersections are from the separate AFNI FDR
    # terminal QC, not sums of the partially covered DK atlas.
    if result['source_sha256']=='86190e8d6976f957d398b1f303e1dafee25a8a84c1c417203c90bf1b541be78c': result['whole_mask']={'source':'BARBIE AFNI FDR comparison and spatial-overlap terminal output, 2026-12-16',
      'PhonCog_joint':{'Phon_AnnaK':[57198,28049],'Phon_NN':[1609,6810],'Cog_AnnaK':[20202,49775],'Cog_NN':[3188,14640]},
      'separate':{'Phon_AnnaK':[53352,28676],'Phon_NN':[1730,6984],'Cog_AnnaK':[20898,42751],'Cog_NN':[3099,13503]},
      'intercept':{'ISC':[154183,8]},'overlap':{'PhonCog_joint':29955,'separate':16382}}
    out.parent.mkdir(parents=True,exist_ok=True)
    out.write_text(json.dumps(result,separators=(',',':'),allow_nan=False)+'\n')
    print('Validated',len(rows),'ROI/effect observations;',len(regions),'atlas labels;',labeled,'labeled voxels.')
if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('csv',type=Path);p.add_argument('output',type=Path);a=p.parse_args();convert(a.csv,a.output)
