import { esc, prettyName } from './roi_catalog.js';
import './regional_results.css';
import { mountHemisphereResults } from './hemisphere_results.js';

const effects = ['Phon_AnnaK','Phon_NN','Cog_AnnaK','Cog_NN'];
const names = ['PhonAnnaK','PhonNN','CogAnnaK','CogNN'];
const models = [
  {key:'PhonCog_joint',name:'Joint model'},
  {key:'separate',name:'Separate models'}
];
const metrics = {
  Mean_unthresholded:{name:'Mean beta (all ROI voxels)',kind:'signed',suffix:''},
  Mean_FDR_significant:{name:'Mean beta (FDR-surviving voxels)',kind:'signed',suffix:''},
  FDR_positive_pct:{name:'Positive FDR coverage (%)',kind:'positive',suffix:'%'},
  FDR_negative_pct:{name:'Negative FDR coverage (%)',kind:'negative',suffix:'%'},
  FDR_total_pct:{name:'Total FDR coverage (%)',kind:'coverage',suffix:'%'},
  FDR_volume_mm3:{name:'Significant volume (mm³)',kind:'coverage',suffix:' mm³'},
  FDR_total_voxels:{name:'Significant voxels',kind:'coverage',suffix:' vox'}
};
const number = new Intl.NumberFormat('en-US');
const modelKey=(model,effect)=>model==='separate'?(effect.startsWith('Phon')?'Phon_only':'Cog_only'):model;
const effectData=(r,model,effect)=>r.models[modelKey(model,effect)]?.[effect];
const val=(r,model,effect,metric)=>effectData(r,model,effect)?.[metric]??null;
const regionName=r=>prettyName(r.label).replace('VentralDC','ventral diencephalon');
const format=(value,m)=>value==null?'—':m.kind==='signed'?((value>0?'+':'')+value.toFixed(4)):m.suffix==='%'?value.toFixed(1)+'%':number.format(Math.round(value))+m.suffix;
const hue=(v,kind)=>kind==='negative'||(kind==='signed'&&v<0)?'237, 139, 169':kind==='coverage'?'139, 179, 212':'86, 200, 212';
const group=r=>r.label.startsWith('ctx-')?'cortical':/Cerebellum/i.test(r.label)?'cerebellar':r.label==='Brain-Stem'?'brainstem':'subcortical';
const coverage=(v,total)=>total?100*v/total:0;
const missing=r=>r.voxels===0;
const limit=(values,metric)=>{
 if(metrics[metric].suffix==='%')return 100;
 const max=Math.max(...values.filter(Number.isFinite).map(Math.abs),0);
 return max||1;
}
function valid(d){
 if(d.schema!==1||d.stats_space!=='TT_N27'||d.atlas!=='Desikan–Killiany + subcortical'||d.subjects!==77||d.mask_voxels!==186336||d.fdr_q!==.05||!Array.isArray(d.regions)||d.regions.length!==117)throw Error('Unexpected regional data schema or study metadata.');
 const ids=new Set();
 for(const r of d.regions){
  if(ids.has(r.id)||!Number.isInteger(r.voxels)||r.voxels<0||typeof r.label!=='string')throw Error('Invalid ROI records.');
  ids.add(r.id);
  for(const model of models)for(const effect of effects) {
   const a=effectData(r,model.key,effect);
   if(!a||Object.keys(metrics).some(k=>a[k]!==null&&!Number.isFinite(a[k])))throw Error('Missing or invalid predictor metrics.');
  }
  if(!r.models?.intercept?.ISC)throw Error('Missing baseline ISC.');
 }
 if(d.regions.reduce((a,r)=>a+r.voxels,0)!==78288)throw Error('Incorrect atlas coverage.');
 return d;
}
function heatCell(v,m,scale){
 if(v==null)return '<td class="rr-heat rr-missing" title="No eligible voxels">—</td>';
 const alpha=Math.min(.75,Math.abs(v)/scale*.65);
 return '<td class="rr-heat" style="--heat:rgba('+hue(v,m.kind)+','+alpha.toFixed(3)+')" title="'+esc(format(v,m))+'">'+esc(format(v,m))+'</td>';
}
function track(v,m,scale,series,desc){
 if(v==null)return '<div class="rr-bar-line"><span class="rr-missing-value">No eligible voxels</span><b>—</b></div>';
 const signed=m.kind==='signed',width=Math.min(100,Math.abs(v)/scale*100)/(signed?2:1);
 const left=signed?(v<0?50-width:50):0;
 return '<div class="rr-bar-line" title="'+esc(desc+': '+format(v,m))+'"><div class="rr-track '+(signed?'rr-signed':'')+'"><i style="left:'+left+'%;width:'+width+'%;--bar:rgb('+hue(v,m.kind)+')" class="'+series+'"></i></div><b>'+esc(format(v,m))+'</b></div>';
}
function markup(){return `
<div class="panel rr-panel">
 <div class="rr-header"><div><h2>Regional ISC results</h2><p class="description">Desikan–Killiany and subcortical ROIs · Joint, separate-domain and intercept-only models</p></div><button class="btn" id="rr-download" disabled>Download ROI data (CSV)</button></div>
 <div id="rr-status" class="roi-status" role="status">Regional summary not yet loaded.</div>
 <div id="rr-content" hidden>
  <div class="rr-kpis"><div><span>Sampled regions</span><b id="rr-n"></b><small>of 117 atlas labels</small></div><div><span>Atlas coverage</span><b id="rr-coverage"></b><div class="rr-coverage-track"><i id="rr-coverage-bar"></i></div><small id="rr-mask"></small></div><div><span>FDR threshold</span><b>q ≤ .05</b><small>Applied separately per effect</small></div></div>
  <p class="rr-caution">Unlabeled voxels are not assigned to a region. Their tissue composition remains unverified; these regional summaries do not represent the entire analysis mask.</p>
  <div class="rr-controls"><div><label for="rr-model">Model</label><select id="rr-model"><option value="PhonCog_joint">Joint model</option><option value="separate">Separate domain models</option><option value="both">Compare both models</option></select></div><div><label for="rr-metric">Measure</label><select id="rr-metric">${Object.entries(metrics).map(([k,v])=>`<option value="${k}">${esc(v.name)}</option>`).join('')}</select></div><div><label for="rr-region">Inspect region</label><select id="rr-region"></select></div></div>
  <div class="rr-detail"><div class="rr-detail-top"><div><span class="rr-eyebrow">Selected region</span><h3 id="rr-region-title"></h3><p class="fine" id="rr-region-info"></p></div><div class="rr-series-key" id="rr-active-model"></div></div>
   <div class="rr-detail-grid"><div class="rr-chart-card"><h3 id="rr-chart-title"></h3><p class="fine" id="rr-chart-note"></p><div id="rr-bars"></div><div id="rr-bar-axis"></div></div><div class="rr-chart-card"><h3>Baseline ISC</h3><p class="fine">Intercept-only model · Fisher z (not a predictor slope)</p><div id="rr-intercept"></div><h3 class="rr-spaced">Baseline FDR coverage</h3><div id="rr-intercept-coverage"></div></div></div>
   <div class="rr-chart-card rr-direction"><h3>Significant regional coverage (q ≤ .05)</h3><p class="fine">Positive and negative FDR-surviving voxels as a percentage of all analyzed voxels in this ROI.</p><div id="rr-direction"></div></div>
  </div>
  <div class="rr-table-heading"><div><h3 id="rr-heatmap-title">All anatomical regions</h3><p class="fine">Select a region to inspect its model results. Intercept has its own scale.</p></div><span class="fine" id="rr-count"></span></div>
  <div class="rr-table-controls"><div><label for="rr-search">Find region</label><input id="rr-search" type="search" placeholder="e.g., temporal, caudate"></div><div><label for="rr-group">Anatomy</label><select id="rr-group"><option value="all">All structures</option><option value="cortical">Cortical</option><option value="subcortical">Subcortical / other</option><option value="cerebellar">Cerebellum</option><option value="brainstem">Brain stem</option></select></div><label class="check"><input id="rr-empty" type="checkbox"> Include labels without voxels</label></div>
  <div id="rr-legend" class="rr-legend"></div>
  <div class="table-wrap rr-table-wrap"><table class="rr-table"><thead id="rr-heatmap-head"></thead><tbody id="rr-rows"></tbody></table></div>
  <div id="rr-whole"></div><details class="roi-provenance"><summary>Data and interpretation</summary><p id="rr-provenance"></p><p>Mean beta is an average of model coefficients over analyzed voxels in the ROI; FDR-surviving means are selective descriptives and can be biased in magnitude. Predictor units must be checked before comparing coefficient magnitudes. Positive and negative signs refer to model slopes, not necessarily positive or negative ISC itself. No regional statistical inference is implied. The intercept is an estimated Fisher-z ISC, displayed separately. A blank means no eligible voxels, not a zero estimate.</p><p>Separate-domain model: phonological terms from the phonological-only model and cognitive terms from the cognitive-only model. These are not the four coefficients of a single joint model. FDR correction was performed separately for each effect on the full analysis mask; this tab does not recompute it.</p></details>
 </div>
</div>`;}

export function mountRegionalResults(url,getManifest){
 const nav=document.querySelector('.nav'),about=document.querySelector('#tab-about');
 if(!nav||!about||document.querySelector('#tab-regional'))return;
 const button=document.createElement('button');button.dataset.tab='regional';button.textContent='▤   Regional results';
 const aboutButton=nav.querySelector('[data-tab="about"]');nav.insertBefore(button,aboutButton);
 const section=document.createElement('section');section.id='tab-regional';section.className='hidden';section.innerHTML=markup();about.before(section);
 mountHemisphereResults(url, getManifest);
 const $=id=>section.querySelector('#'+id);
 let d=null,loading=false,selected=null;
 const state=()=>({model:$('rr-model').value,metric:$('rr-metric').value});
 const allValues=(m)=>d.regions.flatMap(r=>models.flatMap(model=>effects.map(effect=>val(r,model.key,effect,m)))); 
 const sync=()=>{
  const {model,metric}=state(),m=metrics[metric],scale=limit(allValues(metric),metric);
  const baselineScale=Math.max(...d.regions.flatMap(r=>[r.models.intercept.ISC.Mean_unthresholded??0,r.models.intercept.ISC.Mean_FDR_significant??0]).map(Math.abs),.001);
  const r=d.regions.find(r=>r.id===selected);
  $('rr-region-title').textContent=regionName(r);
  $('rr-region-info').textContent=number.format(r.voxels)+' analyzed voxels · '+number.format(r.volume_mm3)+' mm³ · Atlas ID '+r.id;
  const comparing=model==='both', activeModels=comparing?models:models.filter(x=>x.key===model);
  const modelName=comparing?'Joint vs separate':activeModels[0].name;
  $('rr-active-model').innerHTML=comparing?'<span><i></i>Joint</span><span><i class="separate"></i>Separate</span>':esc(modelName);
  $('rr-chart-title').textContent=modelName+' · '+m.name;
  $('rr-chart-note').textContent=m.kind==='signed'?'Common signed scale across both models and all sampled regions.':'Identical scale across both models and all regions.';
  $('rr-bars').innerHTML=effects.map((eff,i)=>`<div class="rr-effect"><div class="rr-effect-name">${names[i]}</div>${activeModels.map(a=>track(val(r,a.key,eff,metric),m,scale,comparing&&a.key==='separate'?'rr-separate':'rr-joint',a.name+' '+names[i])).join('')}</div>`).join('');
  $('rr-bar-axis').innerHTML='<div class="rr-axis">'+(m.kind==='signed'?'<span>−'+scale.toFixed(4)+'</span><span>0</span><span>+'+scale.toFixed(4)+'</span>':'<span>0</span><span>'+esc(format(scale,m))+'</span>')+'</div>';
  const b=r.models.intercept.ISC;
  const bmet={kind:'signed',suffix:''};
  $('rr-intercept').innerHTML=['Mean_unthresholded','Mean_FDR_significant'].map((k,i)=>`<div class="rr-effect"><div class="rr-effect-name">${i?'FDR-surviving voxels':'All analyzed voxels'}</div>${track(b[k],bmet,baselineScale,'rr-joint','Intercept')}</div>`).join('')+'<div class="rr-axis"><span>−'+baselineScale.toFixed(4)+'</span><span>0</span><span>+'+baselineScale.toFixed(4)+'</span></div>';
  $('rr-intercept-coverage').innerHTML=coverageTrack(b);
  $('rr-direction').innerHTML='<div class="rr-dir-grid"'+(comparing?'':' style="grid-template-columns:minmax(80px,.6fr) minmax(0,2fr)"')+'><b>Predictor</b>'+activeModels.map(a=>'<b>'+esc(a.name)+'</b>').join('')+effects.map((eff,i)=>'<span>'+names[i]+'</span>'+activeModels.map(a=>'<div>'+coverageTrack(effectData(r,a.key,eff))+'</div>').join('')).join('')+'</div>';
  const q=$('rr-search').value.trim().toLowerCase(),g=$('rr-group').value,include=$('rr-empty').checked;
  const visible=d.regions.filter(r=>(include||!missing(r))&&(g==='all'||g===group(r))&&(!q||regionName(r).toLowerCase().includes(q)||r.label.toLowerCase().includes(q)||r.id===q)).sort((a,b)=>regionName(a).localeCompare(regionName(b)));
  const interceptMetric=metric==='Mean_FDR_significant'?'Mean_FDR_significant':'Mean_unthresholded';
  $('rr-heatmap-head').innerHTML='<tr><th>Region</th><th>Analyzed voxels</th>'+activeModels.map(a=>names.map(n=>'<th>'+esc(comparing?(a.key==='separate'?'Separate · ':'Joint · ')+n:n)+'</th>').join('')).join('')+'<th class="rr-intercept-col">'+(metric==='Mean_FDR_significant'?'Baseline ISC (z), FDR':'Baseline ISC (z)')+'</th></tr>';
  $('rr-rows').innerHTML=visible.map(r=>`<tr class="${selected===r.id?'rr-selected':''}"><td><button type="button" data-rr-id="${esc(r.id)}" aria-pressed="${selected===r.id}">${esc(regionName(r))}</button></td><td>${number.format(r.voxels)}</td>${activeModels.map(a=>effects.map(e=>heatCell(val(r,a.key,e,metric),m,scale)).join('')).join('')}${heatCell(r.models.intercept.ISC[interceptMetric],bmet,baselineScale)}</tr>`).join('')||'<tr><td colspan="'+(3+activeModels.length*effects.length)+'">No matching regions.</td></tr>';
  $('rr-heatmap-title').textContent='All anatomical regions · '+modelName;
  $('rr-count').textContent=visible.length+' of '+d.regions.length+' labels';
  $('rr-legend').innerHTML=m.kind==='signed'?'<span>Negative</span><div class="rr-gradient signed"></div><span>Positive</span><span>· fixed scale ±'+scale.toFixed(4)+'</span>':'<span>0</span><div class="rr-gradient '+m.kind+'"></div><span>'+esc(format(scale,m))+'</span>';
 };
 function wholeMask(){
  const w=d.whole_mask;if(!w)return '';
  const rows=effects.map((e,i)=>{
   const j=w.PhonCog_joint[e],s=w.separate[e];
   const cells=a=>'<td>'+number.format(a[0])+'</td><td>'+number.format(a[1])+'</td><td>'+number.format(a[0]+a[1])+'</td>';
   return '<tr><td>'+names[i]+'</td>'+cells(j)+cells(s)+'</tr>';
  }).join('');
  const j=w.PhonCog_joint,s=w.separate,overlap=w.overlap,inter=w.intercept.ISC;
  const dice=(a,k)=>2*overlap[k]/(a.Phon_AnnaK[0]+a.Cog_AnnaK[1]);
  return `<div class="rr-table-heading"><div><h3>Whole-mask FDR results</h3><p class="fine">Counts from the complete analysis mask, not the atlas-covered subset.</p></div></div>
  <div class="table-wrap"><table class="rr-whole-table"><thead><tr><th rowspan="2">Predictor</th><th colspan="3">Joint model</th><th colspan="3">Separate models</th></tr><tr><th>Positive</th><th>Negative</th><th>Total</th><th>Positive</th><th>Negative</th><th>Total</th></tr></thead><tbody>${rows}</tbody></table></div>
  <div class="rr-whole-cards"><div><h3>Intercept-only ISC</h3><b>${number.format(inter[0])} positive voxels</b><p class="fine">${number.format(inter[1])} negative · ${coverage(inter[0]+inter[1],d.mask_voxels).toFixed(2)}% of analysis mask significant</p></div><div><h3>Opposite AnnaK effects: spatial overlap</h3><p>Joint: <b>${number.format(overlap.PhonCog_joint)}</b> voxels · Dice ${dice(j,'PhonCog_joint').toFixed(3)}</p><p>Separate: <b>${number.format(overlap.separate)}</b> voxels · Dice ${dice(s,'separate').toFixed(3)}</p><p class="fine">Positive PhonAnnaK ∩ negative CogAnnaK; descriptive overlap, not a formal contrast.</p></div></div>`;
 }
 function coverageTrack(a){
  const p=a?.FDR_positive_pct,n=a?.FDR_negative_pct;
  if(p==null||n==null)return '<span class="rr-missing-value">No analyzed voxels</span>';
  return `<div class="rr-cover"><div class="rr-cover-track" title="Positive ${p.toFixed(1)}%; negative ${n.toFixed(1)}%"><i style="width:${p}%"></i><i style="width:${n}%"></i></div><div class="rr-cover-text"><span>+${p.toFixed(1)}%</span><span>−${n.toFixed(1)}%</span></div></div>`;
 }
 async function load(){
  if(d||loading)return;loading=true;
  $('rr-status').textContent='Loading regional summary…';
  try{
   const response=await fetch(url,{cache:'no-cache'});
   if(!response.ok||/text\/html/.test(response.headers.get('content-type')||''))throw Error('Regional summary is not installed. Add public/data/roi_summary.json.');
   d=valid(await response.json());
   const sampled=d.regions.filter(r=>!missing(r)),total=sampled.reduce((s,r)=>s+r.voxels,0);
   selected=sampled.find(r=>r.label==='ctx-lh-superiortemporal')?.id||sampled[0].id;
   $('rr-region').innerHTML=sampled.slice().sort((a,b)=>regionName(a).localeCompare(regionName(b))).map(r=>`<option value="${esc(r.id)}">${esc(regionName(r))}</option>`).join('');
   $('rr-region').value=selected;
   $('rr-n').textContent=sampled.length;
   $('rr-coverage').textContent=coverage(total,d.mask_voxels).toFixed(2)+'%';$('rr-coverage-bar').style.width=coverage(total,d.mask_voxels)+'%';
   $('rr-mask').textContent=number.format(total)+' / '+number.format(d.mask_voxels)+' voxels';
   const mf=getManifest?.();
   $('rr-status').textContent=mf&&(mf.mask_voxels!==d.mask_voxels||mf.subjects!==d.subjects)?'Regional results use a different mask or subject count than the loaded map manifest. Review before comparing.':'ROI summary loaded · TT_N27 · 77 participants · 2,926 pairs';
   $('rr-provenance').textContent='Source: '+d.source_file+' · SHA-256: '+d.source_sha256;
   $('rr-whole').innerHTML=wholeMask();$('rr-content').hidden=false;$('rr-download').disabled=false;sync();
  }catch(e){d=null;$('rr-content').hidden=true;$('rr-download').disabled=true;$('rr-status').textContent=e.message;}
  finally{loading=false;}
 }
 button.addEventListener('click',load);
 for(const id of ['rr-model','rr-metric','rr-group','rr-empty'])$(id).addEventListener('change',()=>{if(d)sync()});
 $('rr-search').addEventListener('input',()=>{if(d)sync()});
 $('rr-region').addEventListener('change',e=>{selected=e.target.value;if(d)sync()});
 $('rr-rows').addEventListener('click',e=>{
  const target=e.target.closest('[data-rr-id]');if(!target||!d||!d.regions.some(r=>r.id===target.dataset.rrId&&r.voxels>0))return;selected=target.dataset.rrId;$('rr-region').value=selected;sync();section.querySelector('.rr-detail').scrollIntoView({behavior:'smooth',block:'start'});
 });
 $('rr-download').addEventListener('click',()=>{
  if(!d)return;
  const rows=[],fields=Object.keys(d.regions[0].models.intercept.ISC);
  rows.push(['ROI_ID','ROI','Model','Effect','ROI_voxels','ROI_volume_mm3',...fields]);
  for(const r of d.regions)for(const [model,eff] of Object.entries(r.models))for(const [effect,metrics] of Object.entries(eff))rows.push([r.id,r.label,model,effect,r.voxels,r.volume_mm3,...fields.map(k=>metrics[k])]);
  const csv=rows.map(r=>r.map(v=>'"'+String(v??'').replaceAll('"','""')+'"').join(',')).join('\n');
  const obj=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
  const link=document.createElement('a');link.href=obj;link.download=d.source_file;link.click();setTimeout(()=>URL.revokeObjectURL(obj),500);
 });
}
