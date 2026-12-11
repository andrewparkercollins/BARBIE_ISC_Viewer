// No network calls except static local viewer files. Curated references and empirical
// spatial profiles are explicitly separated. All external text is HTML escaped.
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pct = n => n==null?'—':Number(n).toFixed(n<1 && n>0?2:1)+'%';
const num = n => n==null?'—':Number(n).toFixed(3);
function safeLink(url,label){
  try {const u=new URL(url);if(!['https:','http:'].includes(u.protocol))return esc(label);return `<a href="${esc(u.href)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`;}
  catch{return esc(label);}
}
const dkNames={bankssts:'Banks of superior temporal sulcus',superiortemporal:'Superior temporal gyrus',middletemporal:'Middle temporal gyrus',inferiortemporal:'Inferior temporal gyrus',transversetemporal:"Transverse temporal (Heschl’s) gyrus",parsopercularis:'Pars opercularis (IFG)',parstriangularis:'Pars triangularis (IFG)',parsorbitalis:'Pars orbitalis (IFG)',caudalmiddlefrontal:'Caudal middle frontal gyrus',rostralmiddlefrontal:'Rostral middle frontal gyrus',superiorfrontal:'Superior frontal gyrus',inferiorparietal:'Inferior parietal lobule',superiorparietal:'Superior parietal lobule',supramarginal:'Supramarginal gyrus',precentral:'Precentral gyrus',postcentral:'Postcentral gyrus',lateraloccipital:'Lateral occipital cortex',caudalanteriorcingulate:'Caudal anterior cingulate',rostralanteriorcingulate:'Rostral anterior cingulate',posteriorcingulate:'Posterior cingulate',isthmuscingulate:'Isthmus cingulate',lateralorbitofrontal:'Lateral orbitofrontal cortex',medialorbitofrontal:'Medial orbitofrontal cortex',parahippocampal:'Parahippocampal gyrus',temporalpole:'Temporal pole',frontalpole:'Frontal pole',pericalcarine:'Pericalcarine cortex',paracentral:'Paracentral lobule',fusiform:'Fusiform gyrus',lingual:'Lingual gyrus',insula:'Insula',entorhinal:'Entorhinal cortex',precuneus:'Precuneus',cuneus:'Cuneus'};
export function prettyName(name){
 const m=String(name??'').match(/^ctx[-_](lh|rh)[-_](.+)$/i);
 return m ? (m[1].toLowerCase()==='lh'?'Left ':'Right ')+(dkNames[m[2].toLowerCase()]||m[2]) : String(name??'').replace(/^(Left|Right)-/,'$1 ').replace(/-/g,' ');
}
export function regionalName(annotation, atlas){
 if(!annotation || !atlas)return 'Not annotated';
 const rows=annotation.atlas?.[atlas.id]?.regions||[];
 if(!rows.length)return 'No labeled overlap';
 const primary=rows.filter((r,i)=>i===0||r.percent>=10).slice(0,3);
 return primary.map(r=>prettyName(atlas.regions[r.id]?.name||r.id)).join(' / ');
}
function refsBlock(refId, meta){
 const entry=meta?.references?.entries?.find(x=>x.id===refId);
 if(!entry)return '<p class="roi-muted">No specific curated functional description for this label. Consult the atlas documentation and review literature; no function is inferred automatically.</p>';
 const cites=entry.citations.map(id=>meta.references.citations[id]).filter(Boolean);
 return `<div class="roi-ref"><span class="roi-category">${esc(entry.category)}</span>${entry.domains?.length?`<div class="roi-muted">Curated behavioral domains: ${esc(entry.domains.join(" · "))} · ${safeLink(meta.references.citations.brainmap?.url,"BrainMap taxonomy")}</div>`: ''}<p>${esc(entry.description)}</p><div class="roi-tags">${entry.tags.map(t=>`<span>${esc(t)}</span>`).join('')}</div><div class="roi-sources">${cites.map(c=>safeLink(c.url,c.title)).join(' · ')}</div></div>`;
}
function termRows(rows,meta){
 return rows.map(r=>{const t=meta.terms[r.id];if(!t)return '';return `<div class="roi-term"><div>${safeLink(t.source,t.name)} <small>${esc(t.units)}</small></div><b>${num(r.score)}</b><small>${pct(r.coverage)} coverage</small></div>`;}).join('');
}
function parcelProfile(roi,atlas,meta){
 const groups=atlas.region_profiles?.[roi.id]||{};
 const html=Object.entries(groups).map(([group,rows])=>`<details class="roi-region roi-sub"><summary><span>${esc(group)}</span><span class="roi-percent">${rows.length} terms</span></summary>${termRows(rows,meta)}</details>`).join('');
 return html?`<div class="roi-muted">Quantitative parcel profile (entire atlas parcel on viewer grid, not this cluster; mean map value; descriptive only).</div>${html}`:'';
}
function atlasBlock(ann, atlas, meta){
 const a=ann.atlas?.[atlas.id]; if(!a)return '<p class="roi-muted">No anatomical annotation for this atlas.</p>';
 const peak=a.peak_id?prettyName(atlas.regions[a.peak_id]?.name||a.peak_id):'Unlabeled';
 const rows=a.regions.map(r=>{
   const label=atlas.regions[r.id],name=prettyName(label?.name||r.id);
   return `<details class="roi-region"><summary><span>${esc(name)}</span><span class="roi-percent">${pct(r.percent)} <small>· ${r.voxels} vox</small></span></summary><div class="roi-meter"><i style="width:${Math.max(0,Math.min(100,r.percent))}%"></i></div>${refsBlock(label?.reference,meta)}${parcelProfile(r,atlas,meta)}<div class="roi-muted">Atlas code: ${esc(r.id)} · official label: ${esc(label?.name||r.id)}</div></details>`;
 }).join('');
 return `<h4>Regional overlap · ${esc(atlas.name)}</h4><p class="roi-muted">Peak region: <b>${esc(peak)}</b> · percentages use the full cluster as denominator.</p>${rows||'<p class="roi-muted">No voxels intersect labeled regions.</p>'}<div class="roi-unlabelled"><span>Unlabeled / atlas background</span><b>${pct(a.unlabelled_percent)} · ${a.unlabelled_voxels} vox</b></div>`;
}
function networkBlock(ann,meta){
 const rows=Object.entries(meta.networks||{}).map(([id, n])=>{
 const r=ann.networks?.[id];if(!r)return '';
 return `<details class="roi-region"><summary><span>${esc(n.name)}</span><span class="roi-percent">Mean ${pct(r.mean_probability)}</span></summary><dl class="roi-kv"><div><dt>Mean membership</dt><dd>${pct(r.mean_probability)}</dd></div><div><dt>Cluster ≥ ${pct(n.threshold*100)} probability</dt><dd>${pct(r.above_threshold_percent)}</dd></div><div><dt>Peak membership</dt><dd>${pct(r.peak_probability)}</dd></div><div><dt>Finite map coverage</dt><dd>${pct(r.coverage)}</dd></div></dl>${refsBlock(n.reference,meta)}<div class="roi-muted">${safeLink(n.source,n.version)}</div></details>`;
 }).join('');
 return `<h4>Functional networks</h4><p class="roi-muted">Population-localizer membership, not ISC activation. Threshold overlap is the percentage of all cluster voxels above the atlas probability criterion. Means omit nonfinite samples; different networks can overlap.</p>${rows||'<p class="roi-muted">No network maps installed. Add the LanA and MD maps in your ROI source configuration.</p>'}`;
}
function decodeBlock(ann,meta){
 const allGroups=[...new Set(Object.values(meta.terms||{}).map(t=>t.group))];
 const groups=allGroups.map(g=>{
 const rows=ann.decoding?.[g]||[], total=Object.values(meta.terms).filter(t=>t.group===g).length;
 return `<details class="roi-region"><summary><span>${esc(g)}</span><span class="roi-percent">${rows.length} shown / ${total} terms</span></summary><p class="roi-muted">Ranked within this source by mean signed map value. Negative or zero values are not positive associations. &lt;95% finite coverage excluded. Not a reverse-inference probability or significance test.</p>${termRows(rows,meta)||'<p class="roi-muted">No terms met the coverage criterion.</p>'}</details>`;
 }).join('');
 return `<h4>Cluster-based spatial decoding</h4>${groups||'<p class="roi-muted">No meta-analytic maps installed. Add Neurosynth association maps and/or NeuroQuery predictions to enable genuine spatial scoring.</p>'}`;
}
export function catalogCell(ann,atlas,meta,index){
 if(!ann || !meta)return '<span class="roi-muted">Not annotated</span>';
 const primary=regionalName(ann,atlas);
 const regions=atlas?ann.atlas?.[atlas.id]?.regions||[]:[];
 const primaryRows=regions.filter((r,i)=>i===0||r.percent>=10).slice(0,3);
 return `<div class="roi-title">${esc(primary)}</div>${primaryRows.length?`<span class="roi-muted">Primary overlap: ${primaryRows.map(r=>pct(r.percent)).join(' / ')}</span>`:''}<button type="button" class="roi-expand" data-roi-index="${index}" aria-controls="roi-detail-${index}" aria-expanded="false"><span class="roi-chevron">▸</span> Regions, functions &amp; decoding</button>`;
}
export function catalogDetails(ann,atlas,meta){
 if(!ann||!meta)return '';
 return `<div class="roi-detail roi-detail-grid"><div class="roi-col">${atlas?atlasBlock(ann,atlas,meta):'<p class="roi-muted">No discrete atlas installed.</p>'}</div><div class="roi-col">${networkBlock(ann,meta)}${decodeBlock(ann,meta)}</div><p class="roi-warning">Anatomical overlap and literature associations are not evidence that a particular mental process produced this ISC effect.</p></div>`;
}
export function sourceSummary(meta){
 if(!meta)return '';
 const block=(label,items)=>`<h4>${esc(label)}</h4>${Object.values(items||{}).map(s=>`<div class="roi-source"><b>${esc(s.name)}</b> · ${safeLink(s.source,s.version)}<small>Source space: ${esc(s.source_space)} → ${esc(s.registered_space)}${s.registration?' · '+esc(s.registration):''}<br>SHA-256: ${esc(s.sha256)}</small></div>`).join('')||'<p class="roi-muted">None installed</p>'}`;
 return `<details class="roi-provenance"><summary>Atlas &amp; decoding provenance</summary><p class="roi-muted">Verified statistical template: ${esc(meta.stats_space)} · Generated ${esc(meta.generated_at)}</p>${block('Anatomical atlases',meta.atlases)}${block('Functional network atlases',meta.networks)}${block('Meta-analytic terms',meta.terms)}<p class="roi-muted">${esc(meta.decoding_method)}</p></details>`;
}
export function csvQuote(v){
 // Quote all values for legitimate CSV including commas, newlines, quotes.
 // Treat external strings beginning with spreadsheet formula characters as text.
 let s=typeof v==='object'&&v!==null?JSON.stringify(v):String(v??'');
 if(typeof v==='string'&&/^[=+@-]/.test(s))s="'"+s;
 return '"'+s.replace(/"/g,'""')+'"';
}
export function clusterCSVFields(ann,atlas,meta){
 const a=ann?.atlas?.[atlas?.id];
 return [meta?.stats_space||'',atlas?.name||'',regionalName(ann,atlas),
 a?.peak_id?atlas.regions[a.peak_id]?.name:'',a?.unlabelled_percent??'',
 a?.regions?.map(r=>({name:atlas.regions[r.id]?.name,id:r.id,voxels:r.voxels,percent:r.percent}))||[],
 Object.fromEntries(Object.entries(ann?.networks||{}).map(([id,r])=>[id,{name:meta?.networks?.[id]?.name,threshold:meta?.networks?.[id]?.threshold,...r}])),Object.fromEntries(Object.entries(ann?.decoding||{}).map(([group,rows])=>[group,rows.map(r=>({name:meta?.terms?.[r.id]?.name,units:meta?.terms?.[r.id]?.units,...r}))]))];
}
