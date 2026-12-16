import { esc, prettyName } from './roi_catalog.js';
import './hemisphere_results.css';

const effects=['Phon_AnnaK','Phon_NN','Cog_AnnaK','Cog_NN'], names=['PhonAnnaK','PhonNN','CogAnnaK','CogNN'];
const modes=[{key:'PhonCog_joint',label:'Joint'},{key:'separate',label:'Separate'}];
const metrics={
 Mean_unthresholded:'Mean beta (all ROI voxels)',Mean_FDR_significant:'Mean beta (FDR-surviving voxels)',
 FDR_total_pct:'Significant ROI coverage (%)',FDR_positive_pct:'Positive ROI coverage (%)',FDR_negative_pct:'Negative ROI coverage (%)',
 FDR_volume_mm3:'Significant volume (mm³)',FDR_total_voxels:'Significant voxels'
};
const num=new Intl.NumberFormat('en-US');
const key=(m,e)=>m==='separate'?(e.startsWith('Phon')?'Phon_only':'Cog_only'):m;
const value=(r,m,e,k)=>r?.models?.[key(m,e)]?.[e]?.[k]??null;
const fmt=(v,k)=>v==null?'—':k.startsWith('Mean')?(v>0?'+':'')+v.toFixed(4):k.endsWith('_pct')?v.toFixed(1)+'%':num.format(v);
function side(label){
 const a=label.match(/^ctx-(lh|rh)-(.+)$/);
 if(a)return [a[1]==='lh'?'left':'right','ctx-'+a[2]];
 const b=label.match(/^(Left|Right)-(.+)$/);
 return b?[b[1].toLowerCase(),'sub-'+b[2]]:null;
}
function pairsFor(d){
 const pairs=new Map();
 for(const r of d.regions){const s=side(r.label);if(!s||r.voxels===0)continue;
  const p=pairs.get(s[1])||{id:s[1]};p[s[0]]=r;p.name=prettyName(r.label).replace(/^(Left|Right)\s+/i,'');pairs.set(s[1],p);
 }
 return [...pairs.values()].filter(p=>p.left&&p.right).sort((a,b)=>a.name.localeCompare(b.name));
}
function bar(v,k,scale,sideName){
 const signed=k.startsWith('Mean');const w=v==null?0:Math.min(100,Math.abs(v)/scale*(signed?50:100));
 const left=signed?(v<0?50-w:50):0;
 return '<div class="hr-bar"><span>'+esc(sideName)+'</span><div class="hr-track '+(signed?'signed':'')+'"><i class="'+(sideName==='L'?'left':'right')+'" style="left:'+left+'%;width:'+w+'%"></i></div><b>'+esc(fmt(v,k))+'</b></div>';
}
// Absolute suprathreshold volumes: common scale for both models and hemispheres.
function spatialChart(t, activeModels, voxelVolume){
 const sides=['left','right'];
 const total=(z)=>(z.positive+z.negative)*voxelVolume;
 // Keep the axis unchanged when the user switches joint/separate/both.
 const maxVolume=Math.max(0,...modes.flatMap(m=>effects.flatMap(e=>sides.map(side=>total(t.models[m.key][e][side])))));
 const step=maxVolume>0?Math.pow(10,Math.floor(Math.log10(maxVolume)))/2:1;
 const scale=Math.max(step,Math.ceil(maxVolume/step)*step);
 const pct=v=>100*v/scale;
 const row=(z,side)=>{
  const pos=z.positive*voxelVolume,neg=z.negative*voxelVolume,vol=pos+neg;
  const label=(side==='left'?'Left':'Right')+': '+num.format(vol)+' mm³; positive '+num.format(pos)+' mm³; negative '+num.format(neg)+' mm³';
  return '<div class="hr-volume-row"><span>'+ (side==='left'?'L':'R')+'</span><div class="hr-volume-track" role="img" aria-label="'+esc(label)+'" title="'+esc(label)+'"><div class="hr-volume-stack" style="width:'+pct(vol)+'%"><i class="hr-vol-pos" style="flex:'+pos+'"></i><i class="hr-vol-neg" style="flex:'+neg+'"></i></div></div><strong>'+num.format(vol)+'</strong></div>';
 };
 const ticks=[0,scale/2,scale].map(v=>num.format(v));
 const order=[0,2,1,3];
 return '<div class="hr-volume-card"><div class="rr-detail-top"><div><h3>Spatial extent by predictor and hemisphere</h3><p class="fine">Total FDR-surviving volume (mm³) · '+(t.full?'full analysis mask':'atlas-labeled voxels only')+' · q ≤ .05</p></div><div class="hr-volume-legend"><span><i class="hr-vol-pos"></i>Positive</span><span><i class="hr-vol-neg"></i>Negative</span></div></div><div class="hr-volume-grid">'+activeModels.map(m=>'<div class="hr-volume-panel"><h3>'+m.label+' model</h3>'+order.map(i=>'<div class="hr-volume-effect"><h4>'+names[i]+'</h4>'+sides.map(side=>row(t.models[m.key][effects[i]][side],side)).join('')+'</div>').join('')+'<div class="hr-volume-axis"><span></span><div>'+ticks.map(v=>'<span>'+v+'</span>').join('')+'</div><span>mm³</span></div></div>').join('')+'</div><p class="fine hr-volume-note">Common volume scale across models and hemispheres. Nonlateral or midline voxels and the intercept-only model are reported in the table below, not in these predictor bars.</p></div>';
}
function atlasTotals(d){
 const counts={left:0,right:0,midline:0},models={};
 for(const m of [...modes,{key:'intercept',label:'Intercept'}]){models[m.key]={};for(const e of m.key==='intercept'?['ISC']:effects)models[m.key][e]={left:{positive:0,negative:0},right:{positive:0,negative:0},midline:{positive:0,negative:0}};}
 for(const r of d.regions){const s=side(r.label)?.[0]||'midline';counts[s]+=r.voxels;
  for(const m of Object.keys(models))for(const e of Object.keys(models[m])){const a=models[m][e][s];a.positive+=value(r,m,e,'FDR_positive_voxels')||0;a.negative+=value(r,m,e,'FDR_negative_voxels')||0;}
 }
 return {counts,models,full:false};
}
function fullTotals(d,h){
 if(h.schema!==1||h.roi_source_sha256!==d.source_sha256||h.stats_space!==d.stats_space||h.mask_voxels!==d.mask_voxels||h.voxel_mm3!==d.voxel_mm3||h.fdr_q!==d.fdr_q)throw Error('Hemisphere summary does not match ROI data.');
 const sides=['left','right','midline'],counts=h.counts;
 if(sides.some(s=>!Number.isSafeInteger(counts[s])||counts[s]<0)||sides.reduce((n,s)=>n+counts[s],0)!==d.mask_voxels)throw Error('Invalid hemisphere mask counts.');
 const models={};
 for(const m of [...modes,{key:'intercept'}]){
  models[m.key]={};
  for(const e of m.key==='intercept'?['ISC']:effects){
   const a=h.models[key(m.key,e)]?.[e];if(!a)throw Error('Missing hemisphere results.');
   for(const s of sides){const z=a[s];if(!z||!Number.isSafeInteger(z.positive)||!Number.isSafeInteger(z.negative)||z.positive<0||z.negative<0||z.positive+z.negative>counts[s])throw Error('Invalid hemisphere result counts.');}
   const expected=d.whole_mask[m.key][e];
   if(sides.reduce((n,s)=>n+a[s].positive,0)!==expected[0]||sides.reduce((n,s)=>n+a[s].negative,0)!==expected[1])throw Error('Whole-mask FDR counts do not reconcile.');
   models[m.key][e]=a;
  }
 }
 return {counts,models,full:true};
}
export function mountHemisphereResults(url,getManifest){
 const nav=document.querySelector('.nav'),about=document.querySelector('#tab-about');
 if(!nav||!about||document.querySelector('#tab-hemisphere'))return;
 const button=document.createElement('button');button.dataset.tab='hemisphere';button.textContent='◐   Hemisphere comparison';
 nav.insertBefore(button,nav.querySelector('[data-tab="about"]'));
 const sec=document.createElement('section');sec.id='tab-hemisphere';sec.className='hidden';about.before(sec);
 sec.innerHTML='<div class="panel rr-panel hr-panel"><div class="rr-header"><div><h2>Hemisphere comparison</h2><p class="description">Homologous left and right ROIs · joint, separate-domain and intercept-only models</p></div></div><div class="roi-status" id="hr-status">Hemisphere results not yet loaded.</div><div id="hr-content" hidden>'+
 '<div class="rr-controls"><div><label for="hr-model">Model</label><select id="hr-model"><option value="both">Compare both models</option><option value="PhonCog_joint">Joint model</option><option value="separate">Separate domain models</option></select></div><div><label for="hr-metric">Measure</label><select id="hr-metric">'+Object.entries(metrics).map(([k,v])=>'<option value="'+k+'">'+v+'</option>').join('')+'</select></div><div><label for="hr-pair">Homologous ROI</label><select id="hr-pair"></select></div></div>'+
 '<div class="rr-detail"><div class="rr-detail-top"><div><h3 id="hr-title"></h3><p class="fine" id="hr-info"></p></div><div class="hr-key"><span><i class="left"></i>Left</span><span><i class="right"></i>Right</span></div></div><div id="hr-chart" class="hr-grid"></div><div class="rr-chart-card hr-baseline"><h3>Baseline ISC · Fisher z</h3><p class="fine">Intercept-only, all analyzed voxels; not a predictor slope.</p><div id="hr-base"></div></div></div>'+
 '<div class="rr-table-heading"><div><h3>Spatial extent by hemisphere</h3><p class="fine">FDR q ≤ .05 · separate correction per effect; counts are not summed across predictors.</p></div></div><div class="rr-controls"><div><label for="hr-scope">Coverage denominator</label><select id="hr-scope"><option value="atlas">Atlas-labeled voxels only</option><option id="hr-full-option" value="full" disabled>Full analysis mask</option></select></div></div><p class="rr-caution" id="hr-scope-info"></p><div id="hr-spatial-chart"></div><div id="hr-totals"></div>'+
 '<div class="rr-table-heading"><div><h3>All homologous pairs</h3><p class="fine">L / R values for the selected model and metric. Click a region to inspect.</p></div><input id="hr-search" type="search" placeholder="Find ROI"></div><div class="table-wrap rr-table-wrap"><table class="rr-table"><thead id="hr-head"></thead><tbody id="hr-rows"></tbody></table></div></div></div>';
 const $=id=>sec.querySelector('#'+id);let d=null,loading=false,pairs=[],atlas=null,full=null;
 const active=()=>modes.filter(m=>$('hr-model').value==='both'||m.key===$('hr-model').value);
 function totals(){
  const t=$('hr-scope').value==='full'&&full?full:atlas;const {counts,models}=t;
  $('hr-scope-info').textContent=t.full?'Full-mask hemisphere assigned by signed anatomical x-coordinate. Midline x = 0 is shown separately.':'Only atlas-labeled voxels. Left/right follow atlas labels; nonlateral labels (including brain stem) are separate. This is not whole-hemisphere spatial extent.'+(!full?' Full-mask summary not installed; run tools/prepare_hemisphere_summary.py.':'');
  const sideCell=(a,s)=>{const z=a[s],n=z.positive+z.negative;
   return '<td><b>'+num.format(n*d.voxel_mm3)+' mm³</b><div class="fine">'+num.format(n)+' vox · '+(counts[s]? (100*n/counts[s]).toFixed(1)+'%':'—')+'</div><div class="hr-sign">+'+num.format(z.positive)+' / −'+num.format(z.negative)+' vox</div><div class="hr-extent"><i style="width:'+(counts[s]?100*z.positive/counts[s]:0)+'%"></i><i style="width:'+(counts[s]?100*z.negative/counts[s]:0)+'%"></i></div></td>';};
  $('hr-spatial-chart').innerHTML=spatialChart(t,active(),d.voxel_mm3);
  const ms=[...active(),{key:'intercept',label:'Intercept'}];const sides=['left','right','midline'];
  $('hr-totals').innerHTML='<div class="table-wrap"><table class="hr-totals"><thead><tr><th>Effect · model</th>'+sides.map(s=>'<th>'+({left:'Left',right:'Right',midline:t.full?'Midline':'Nonlateral'}[s])+'<small>'+num.format(counts[s])+' mask voxels</small></th>').join('')+'</tr></thead><tbody>'+ms.map(m=>(m.key==='intercept'?['ISC']:effects).map((e,i)=>'<tr><td>'+ (e==='ISC'?'Baseline ISC':names[i])+'<small>'+m.label+'</small></td>'+sides.map(s=>sideCell(models[m.key][e],s)).join('')+'</tr>').join('')).join('')+'</tbody></table></div>';
 }
 function sync(){
  if(!d)return;const ms=active(),k=$('hr-metric').value,p=pairs.find(p=>p.id===$('hr-pair').value)||pairs[0];
  const scale=k.endsWith('_pct')?100:Math.max(.000001,...pairs.flatMap(p=>[p.left,p.right].flatMap(r=>modes.flatMap(m=>effects.map(e=>Math.abs(value(r,m.key,e,k)??0))))));
  $('hr-title').textContent=p.name;$('hr-info').textContent='Left: '+num.format(p.left.voxels)+' voxels · Right: '+num.format(p.right.voxels)+' voxels';
  $('hr-chart').innerHTML=ms.map(m=>'<div class="rr-chart-card"><h3>'+m.label+' model · '+metrics[k]+'</h3>'+effects.map((e,i)=>'<div class="rr-effect"><div class="rr-effect-name">'+names[i]+'</div>'+bar(value(p.left,m.key,e,k),k,scale,'L')+bar(value(p.right,m.key,e,k),k,scale,'R')+'</div>').join('')+'<div class="hr-axis">'+(k.startsWith('Mean')?'−'+scale.toFixed(4)+' · 0 · +'+scale.toFixed(4):'0 — '+fmt(scale,k))+'</div></div>').join('');
  const bscale=Math.max(.001,...pairs.flatMap(p=>[p.left,p.right].map(r=>Math.abs(r.models.intercept.ISC.Mean_unthresholded??0))));
  $('hr-base').innerHTML=bar(p.left.models.intercept.ISC.Mean_unthresholded,'Mean_unthresholded',bscale,'L')+bar(p.right.models.intercept.ISC.Mean_unthresholded,'Mean_unthresholded',bscale,'R');
  const q=$('hr-search').value.toLowerCase();
  $('hr-head').innerHTML='<tr><th>ROI pair</th><th>L / R analyzed voxels</th>'+ms.map(m=>names.map(n=>'<th>'+m.label+' · '+n+'</th>').join('')).join('')+'</tr>';
  $('hr-rows').innerHTML=pairs.filter(x=>x.name.toLowerCase().includes(q)).map(x=>'<tr><td><button data-hr-pair="'+esc(x.id)+'">'+esc(x.name)+'</button></td><td>'+num.format(x.left.voxels)+' / '+num.format(x.right.voxels)+'</td>'+ms.map(m=>effects.map(e=>'<td><span class="hr-ltxt">'+fmt(value(x.left,m.key,e,k),k)+'</span> / <span class="hr-rtxt">'+fmt(value(x.right,m.key,e,k),k)+'</span></td>').join('')).join('')+'</tr>').join('')||'<tr><td>No matching pairs</td></tr>';
  totals();
 }
 async function load(){
  if(d||loading)return;loading=true;
  try{const res=await fetch(url,{cache:'no-cache'});if(!res.ok)throw Error('ROI summary is missing.');d=await res.json();
   if(d.schema!==1||!Array.isArray(d.regions)||!d.whole_mask)throw Error('ROI summary is incompatible.');
   pairs=pairsFor(d);atlas=atlasTotals(d);if(!pairs.length)throw Error('No homologous pairs.');
   $('hr-pair').innerHTML=pairs.map(p=>'<option value="'+esc(p.id)+'">'+esc(p.name)+'</option>').join('');
   $('hr-pair').value=pairs.find(p=>p.id==='ctx-superiortemporal')?.id||pairs[0].id;
   let message='';
   try{const r=await fetch(url.replace(/roi_summary\.json$/,'hemisphere_summary.json'),{cache:'no-cache'});if(!r.ok)throw Error('not installed');full=fullTotals(d,await r.json());$('hr-full-option').disabled=false;$('hr-scope').value='full';message=' · full-mask extent verified';}catch(e){message=' · full-mask extent unavailable: '+e.message;$('hr-scope').value='atlas';}
   $('hr-status').textContent=pairs.length+' sampled bilateral ROI pairs · TT_N27'+message;$('hr-content').hidden=false;sync();
  }catch(e){d=null;$('hr-status').textContent=e.message;$('hr-content').hidden=true;}finally{loading=false;}
 }
 button.addEventListener('click',load);for(const id of ['hr-model','hr-metric','hr-pair','hr-scope'])$(id).addEventListener('change',sync);
 $('hr-search').addEventListener('input',sync);$('hr-rows').addEventListener('click',e=>{const b=e.target.closest('[data-hr-pair]');if(!b)return;$('hr-pair').value=b.dataset.hrPair;sync();sec.querySelector('.rr-detail').scrollIntoView({behavior:'smooth'});});
}
