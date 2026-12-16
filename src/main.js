import { mountRegionalResults } from './regional_results.js';
import { BarbieMeshView, mountLayer } from './mesh-view.js';
import NiiVue, { SLICE_TYPE } from '@niivue/niivue';
import './style.css';
import { catalogCell, catalogDetails, clusterCSVFields, csvQuote, esc, sourceSummary } from './roi_catalog.js';

const PVALS = ['0.010','0.005','0.002','0.001'];
const EXTENTS = {'0.010':200,'0.005':126,'0.002':74,'0.001':52};
const EFFECTS = [
  ['Phon_AnnaK','Phonological · AnnaK'], ['Phon_NN','Phonological · NN'],
  ['Cog_AnnaK','Cognitive · AnnaK'], ['Cog_NN','Cognitive · NN']
];
const META = {subjects:77,df:72,mask:186336,voxel:8,acf:'0.566690 / 4.157964 / 8.491226'};
const el = id => document.getElementById(id);
const state = {effect:'Phon_AnnaK',p:'0.001',corrected:false,outline:false,view:'MULTIPLANAR',loaded:false,manifest:null,roi:null,atlas:null,manifestHash:null};
let nv = null;
const base = import.meta.env.BASE_URL;
const path = (dir,file)=>`${base}${dir}/${file}`;
const app = document.getElementById('app');
app.innerHTML = `
<div class="shell"><aside class="sidebar">
 <div class="logo"><div class="mark">◈</div><div><h2 class="brand">BARBIE</h2><div class="sub">ISC · RESEARCH ATLAS</div></div></div>
 <nav class="nav"><button data-tab="explore" class="active">◫ &nbsp; Explore maps</button><button data-tab="montages">▦ &nbsp; Slice montages</button><button data-tab="clusters">◎ &nbsp; Cluster catalog</button><button data-tab="about">◇ &nbsp; Methods & files</button></nav>
 <div class="side-note">BARBIE / PhonCog joint model<br>77 participants · 4 predictor terms<br>Voxel dimensions 2 × 2 × 2 mm<br><br>Local/hosted research viewer<br>Version 1.1 · ROI catalog</div>
 </aside><main class="main"><header class="top"><div><h1>Intersubject correlation atlas</h1><p>Joint phonological and cognitive effects · BARBIE study</p></div><span class="pill" id="status">● Initializing viewer</span></header>
 <div class="stats"><div class="stat"><div class="key">Subjects</div><div class="num">77</div></div><div class="stat"><div class="key">Predictors</div><div class="num">04</div></div><div class="stat"><div class="key">Mask voxels</div><div class="num">186,336</div></div><div class="stat"><div class="key">ACF effective FWHM</div><div class="num">10.29 <span style="font-size:14px">mm</span></div></div></div>
 <section id="tab-explore"><div class="workspace"><div class="panel viewer"><div class="viewer-header"><h2>Statistical brain viewer</h2><div class="tabs" id="view-tabs"><button data-view="MULTIPLANAR" class="active">Multiplanar</button><button data-view="AXIAL">Axial</button><button data-view="CORONAL">Coronal</button><button data-view="SAGITTAL">Sagittal</button><button data-view="RENDER">3D</button></div></div><div class="screen"><canvas id="gl"></canvas><div id="hint" class="overlay-hint">Loading browser renderer…</div></div><div class="actionrow"><button class="btn" id="screenshot">Save current view (PNG)</button><span class="fine" id="viewer-note">Scroll to change slices · Drag to navigate or rotate</span></div></div>
 <div class="panel"><h2 class="control-title">Analysis controls</h2><p class="fine">Effect-specific, two-sided t-statistic overlays.</p>
 <div class="field"><label for="effect">Model predictor</label><select id="effect">${EFFECTS.map(([v,n])=>`<option value="${v}">${n}</option>`).join('')}</select></div>
 <div class="field"><label for="p">Voxelwise p (two-sided)</label><select id="p">${PVALS.map(v=>`<option value="${v}" ${v==='0.001'?'selected':''}>${v}</option>`).join('')}</select></div>
 <div class="field"><label>t cutoff · df = 72</label><div style="font-size:21px;font-weight:700" id="tcut">From prepared data</div></div>
 <div class="field"><label>Clusterwise FWE α</label><div style="font-size:23px;font-weight:700">0.05</div><p class="fine">NN2 connectivity · two-sided</p></div>
 <div class="field"><label>Minimum cluster extent</label><div style="font-size:23px;font-weight:700" id="extent">52 voxels / 416 mm³</div></div>
 <div class="checks"><label class="check"><input type="checkbox" id="corrected"> Only show clusters meeting extent cutoff</label><label class="check"><input type="checkbox" id="outline"> Outline suprathreshold regions</label></div>
 <div class="field"><label for="opacity">Overlay opacity <span id="opacity-label">80%</span></label><input id="opacity" type="range" min="10" max="100" value="80"></div>
 <div class="note">Cluster sizes are from the observed ACF simulation. The pairwise ISC group's dependence structure has not yet been independently validated for FWE inference. Treat these as exploratory simulation-based overlays.</div></div></div></section>
 <section id="tab-montages" class="hidden"><div class="panel"><h2>AFNI-style slice montages</h2><p class="description">Axial, coronal and sagittal grids, generated from the same t-statistic maps and threshold/cluster settings. These images are exported by the preparation script.</p><div id="gallery" class="gallery"></div></div></section>
 <section id="tab-clusters" class="hidden"><div class="panel"><h2>Cluster catalog</h2><p class="description">Clusters are calculated separately for each effect and threshold, with positive and negative t-values handled separately. Coordinates are from the input NIfTI affine and should be interpreted in the dataset's verified standard space.</p><div class="roi-controls"><div><label for="catalog-effect">Model predictor</label><select id="catalog-effect">${EFFECTS.map(([v,n])=>`<option value="${v}">${n}</option>`).join('')}</select></div><div><label for="catalog-p">Voxelwise p (two-sided)</label><select id="catalog-p">${PVALS.map(v=>`<option value="${v}" ${v==='0.001'?'selected':''}>${v}</option>`).join('')}</select></div><div><label for="roi-atlas">Anatomical atlas</label><select id="roi-atlas" disabled><option>No atlas installed</option></select></div><label class="check"><input type="checkbox" id="catalog-corrected"> Extent-filtered clusters only</label></div><div id="roi-status" class="roi-status">Loading annotation data…</div><div class="actionrow"><button id="csv" class="btn">Download selected clusters (CSV)</button><span class="fine" id="cluster-count"></span></div><div id="roi-provenance"></div><div class="table-wrap"><table class="cluster-table"><thead><tr><th>#</th><th>Sign</th><th>Voxels</th><th>Volume (mm³)</th><th>Peak t</th><th>Peak x</th><th>Peak y</th><th>Peak z</th><th>Primary region(s) / functions</th></tr></thead><tbody id="cluster-rows"></tbody></table></div></div></section>
 <section id="tab-about" class="hidden"><div class="panel"><h2>Methods & provenance</h2><p>The application displays the BARBIE joint PhonCog 3dISC model: <b>Phon_AnnaK</b> (sub-bricks 0–1), <b>Phon_NN</b> (2–3), <b>Cog_AnnaK</b> (4–5), <b>Cog_NN</b> (6–7). All t statistics carry 72 degrees of freedom. The original group grid was 80 × 95 × 75 at 2-mm isotropic resolution.</p><p>3dFWHMx ACF group-mean parameters were <b>0.566690, 4.157964, 8.491226</b>. 3dClustSim, AFNI 26.3.11, 10,000 iterations, NN2 two-sided, group mask 186,336 voxels.</p><div class="table-wrap"><table><thead><tr><th>Voxel p</th><th>FWE α</th><th>Minimum NN2 voxels</th><th>Volume</th></tr></thead><tbody>${PVALS.map(p=>`<tr><td>${p}</td><td>0.05</td><td>${EXTENTS[p]}</td><td>${EXTENTS[p]*8} mm³</td></tr>`).join('')}</tbody></table></div><p><b>Important:</b> The dashboard reflects simulation-based cluster extents, not a guarantee of valid group inference for pairwise dependent ISC measurements. The dataset coordinate space and anatomical underlay must be checked for alignment.</p><p id="data-status">No data manifest loaded.</p></div></section>
 <footer class="footer">BARBIE ISC Viewer · Local-first neuroimaging research tool · No data is uploaded to a server by the viewer itself.</footer></main></div>`;

function setStatus(msg,type='') { el('status').textContent = '● '+msg;el('status').className='pill '+type; }
function fileExists(response){return response.ok && !/text\/html/.test(response.headers.get('content-type')||'');}
async function getManifest(){try{
 const r=await fetch(path('data','manifest.json'),{cache:'no-cache'});if(!fileExists(r)) throw new Error('missing');
 const bytes=await r.arrayBuffer();
 if(globalThis.crypto?.subtle){const hash=await crypto.subtle.digest('SHA-256',bytes);state.manifestHash=Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');}
 return JSON.parse(new TextDecoder().decode(bytes));
 }catch{return null;}}
async function getROI(){
 const status=el('roi-status');try{
 const r=await fetch(path('data','roi_annotations.json'),{cache:'no-cache'});
 if(!fileExists(r))throw new Error('No ROI annotations installed. Run tools/annotate_clusters.py; see ROI_SETUP.md.');
 const m=await r.json();
 if(m.schema!==1 || m.manifest_generated_at!==state.manifest.generated_at || !state.manifestHash || m.manifest_sha256!==state.manifestHash)
  throw new Error('ROI annotations cannot be verified against this manifest. Use localhost/HTTPS and regenerate annotations for the current data.');
 for(const [effect,pvals] of Object.entries(state.manifest.clusters||{}))for(const [p,rows] of Object.entries(pvals)){
  if(m.clusters?.[effect]?.[p]?.length!==rows.length)throw new Error('ROI annotations do not match the current catalog.');
 }
 state.roi=m;
 const ids=Object.keys(m.atlases||{});state.atlas=ids.includes('dk')?'dk':ids[0]||null;
 const select=el('roi-atlas');select.disabled=!ids.length;
 select.innerHTML=ids.length?ids.map(id=>`<option value="${esc(id)}">${esc(m.atlases[id].name)}</option>`).join(''):'<option>No anatomical atlas installed</option>';
 if(state.atlas)select.value=state.atlas;
 status.textContent=`ROI annotations ready · ${m.stats_space} · ${ids.length} anatomical atlas(es) · ${Object.keys(m.networks||{}).length} network(s) · ${Object.keys(m.terms||{}).length} term map(s)`;
 el('roi-provenance').innerHTML=sourceSummary(m);
 }catch(e){state.roi=null;status.textContent=e.message;el('roi-provenance').innerHTML='';}
}
async function init(){
 state.manifest=await getManifest();
 if(!state.manifest){setStatus('Data preparation required');el('hint').textContent='Viewer is ready for your data. Run tools/prepare_data.py on the BARBIE 8-volume NIfTI to populate public/data/ and public/montages/.';el('data-status').textContent='No generated dataset currently installed. See README.md.';el('roi-status').textContent='Prepare imaging data first; see ROI_SETUP.md.';updateClusters();return;}
 el('data-status').textContent=`Data manifest loaded: ${state.manifest.generated_at}. Underlay: ${state.manifest.underlay}.`;
 await getROI();updateClusters();
 try {
   nv=new NiiVue({sliceType:SLICE_TYPE.MULTIPLANAR});
   nv.isSagittalNoseLeft = true;
   await nv.attachToCanvas(el('gl'));
   state.loaded=true;
   await updateMap();
 } catch(e){setStatus('Viewer loading failed','error');el('hint').textContent=`Could not load NIfTI: ${e.message}. Check browser console and data URLs.`;console.error(e);}
}
function tCut(){return state.manifest?.t_thresholds?.[state.p];}
function mapFile(){return state.corrected ? `${state.effect}_p${state.p}_cluster.nii.gz` : `${state.effect}_t.nii.gz`;}


let renderQueue = Promise.resolve();
let renderRevision = 0;
let activeRenderMode = null;

let meshView = null;
let outlineBase = null;
let outlineCanvas = null;
let outlineSetup = null;
let savedColorbar = null;

function displayStem() {
    return `${state.effect}_p${state.p}_${state.corrected?'cluster':'voxel'}`;
}

async function ensureOutlineBase() {
    if (!outlineSetup) {
        outlineSetup = (async () => {
            outlineCanvas = document.createElement('canvas');
            outlineCanvas.style.pointerEvents = 'none';

            mountLayer(el('gl'), outlineCanvas, 1);

            outlineBase = new NiiVue({
                sliceType: SLICE_TYPE[state.view]
            });

            outlineBase.isSagittalNoseLeft = true;

            await outlineBase.attachToCanvas(outlineCanvas);

            await outlineBase.loadVolumes([{
                url: path('data', state.manifest.underlay),
                colormap: 'gray',
                calMin: 0,
                calMax: 211
            }]);

            outlineBase.isColorbarVisible = false;
        })();
    }

    await outlineSetup;
}

function hideOutlineBase() {
    el('gl').style.opacity = '1';

    if (outlineCanvas)
        outlineCanvas.style.visibility = 'hidden';

    if (outlineBase)
        nv.broadcastTo();

    if (savedColorbar !== null) {
        nv.isColorbarVisible = savedColorbar;
        savedColorbar = null;
    }
}

async function applyOverlayOpacity() {
    if (!nv || !activeRenderMode) return;

    const opacity = Number(el('opacity').value) / 100;

    if (activeRenderMode === 'RENDER') {
        meshView?.setOpacity(opacity);
        return;
    }

    if (state.outline) {
        await ensureOutlineBase();

        if (!state.outline || activeRenderMode === 'RENDER')
            return;

        if (savedColorbar === null)
            savedColorbar = !!nv.isColorbarVisible;

        nv.isColorbarVisible = false;

        await nv.setVolume(1, {
            opacity: 1,
            visible: true
        });

        nv.volumeOutlineWidth = 1;

        outlineBase.sliceType = SLICE_TYPE[state.view];

        nv.broadcastTo([outlineBase], {
            '2d': true,
            sliceType: true,
            viewport: true,
            calMin: true,
            calMax: true
        });

        outlineCanvas.style.visibility = 'visible';

        el('gl').style.opacity =
            Number(el('opacity').value) / 100;

        nv.drawScene?.();

    } else {
        hideOutlineBase();
        nv.volumeOutlineWidth = 0;

        await nv.setVolume(1, {
            opacity,
            visible: opacity > 0
        });

        nv.drawScene?.();
    }
}

function updateMap() {
    el('extent').textContent =
        `${EXTENTS[state.p]} voxels / ${EXTENTS[state.p]*8} mm³`;

    el('tcut').textContent = tCut()?.toFixed(3) ?? '—';

    updateClusters();
    updateGallery();

    if (!state.loaded) return Promise.resolve();

    const revision = ++renderRevision;

    renderQueue = renderQueue.catch(console.error).then(async () => {
        if (revision !== renderRevision) return;

        const hint = el('hint');
        const stem = displayStem();
        const mode = state.view;
        const cutoff = tCut() || 3.4;

        activeRenderMode = null;

        hideOutlineBase();
        meshView?.hide();

        hint.classList.remove('hidden');
        hint.textContent = 'Rendering selected map…';

        try {
            if (mode === 'RENDER') {

                if (!meshView)
                    meshView = new BarbieMeshView(el('gl'));

                const response = await fetch(
                    path('data', 'display/index.json'),
                    { cache: 'no-cache' }
                );

                if (!response.ok)
                    throw new Error('Display mesh index unavailable');

                const index = await response.json();

                if (!Object.hasOwn(index, stem))
                    throw new Error('Missing mesh selection: ' + stem);

                const files = index[stem].map(item => ({
                    sign: item.sign,
                    url: path('data', 'display/surface/' + item.name)
                }));

                await meshView.load(
                    path('data', 'display/surface/anatomy.obj'),
                    files
                );

                meshView.show();

            } else {

                await nv.loadVolumes([
                    {
                        url: path('data', state.manifest.underlay),
                        colormap: 'gray',
                        calMin: 0,
                        calMax: 211
                    },
                    {
                        url: path('data', 'display/' + stem + '.nii.gz'),
                        colormap: 'redyell',
                        colormapNegative: 'winter',
                        calMin: cutoff,
                        calMax: 12,
                        calMinNeg: -cutoff,
                        calMaxNeg: -12,
                        colormapType: 0,
                        isNearestInterpolation: true
                    }
                ]);

                await nv.setVolume(1, {
                    isNearestInterpolation: true
                });

                nv.sliceType = SLICE_TYPE[mode];
            }

            activeRenderMode = mode;
            await applyOverlayOpacity();

            hint.classList.add('hidden');

            setStatus(
                mode === 'RENDER'
                    ? '3D surfaces loaded'
                    : 'Anatomically masked display loaded',
                'ok'
            );

        } catch (err) {
            hint.textContent = `Rendering failed: ${err.message}`;
            setStatus('Render failed', 'error');
            console.error(err);
        }
    });

    return renderQueue;
}

function captureCurrentCanvas() {
    if (activeRenderMode === 'RENDER')
        return meshView.canvas;

    const main = el('gl');

    if (!state.outline || !outlineCanvas)
        return main;

    const canvas = document.createElement('canvas');
    canvas.width = main.width;
    canvas.height = main.height;

    const ctx = canvas.getContext('2d');

    outlineBase?.drawScene?.();
    ctx.drawImage(outlineCanvas, 0, 0, canvas.width, canvas.height);

    nv.drawScene?.();
    ctx.globalAlpha = Number(el('opacity').value) / 100;
    ctx.drawImage(main, 0, 0);

    return canvas;
}

function selectedClusters(){
 const rows=state.manifest?.clusters?.[state.effect]?.[state.p]||[];
 return rows.map((r,index)=>({r,index,ann:state.roi?.clusters?.[state.effect]?.[state.p]?.[index]})).filter(x=>!state.corrected||x.r.voxels>=EXTENTS[state.p]);
}
function syncCatalog(){
 el('catalog-effect').value=el('effect').value=state.effect;
 el('catalog-p').value=el('p').value=state.p;
 el('catalog-corrected').checked=el('corrected').checked=state.corrected;
}
function updateClusters(){
 syncCatalog();
 const shown=selectedClusters(),atlas=state.roi?.atlases?.[state.atlas];
 el('cluster-count').textContent=`${shown.length} ${state.corrected?'extent-filtered':'suprathreshold'} clusters`;
 el('cluster-rows').innerHTML=shown.length?shown.map(({r,index,ann})=>`<tr><td>${index+1}</td><td>${esc(r.sign)}</td><td>${r.voxels}</td><td>${r.volume_mm3}</td><td>${r.peak_t.toFixed(2)}</td><td>${r.peak_xyz.map(x=>x.toFixed(1)).join('</td><td>')}</td><td class="roi-cell">${catalogCell(ann,atlas,state.roi,index)}</td></tr>${ann?`<tr class="roi-expanded-row hidden" id="roi-detail-${index}"><td colspan="9"></td></tr>`:""}`).join(''):'<tr><td colspan="9">No cluster catalog available for this selection.</td></tr>';
}
el('cluster-rows').addEventListener('click',e=>{
 const btn=e.target.closest('button[data-roi-index]');if(!btn)return;
 const index=Number(btn.dataset.roiIndex), row=el('roi-detail-'+index);
 if(!row)return;
 const open=btn.getAttribute('aria-expanded')==='true';
 btn.setAttribute('aria-expanded',String(!open));btn.querySelector('.roi-chevron').textContent=open?'▸':'▾';
 row.classList.toggle('hidden',open);
 if(!open&&!row.firstElementChild.innerHTML)row.firstElementChild.innerHTML=catalogDetails(state.roi?.clusters?.[state.effect]?.[state.p]?.[index],state.roi?.atlases?.[state.atlas],state.roi);
});
function updateGallery(){
 const div=el('gallery');div.replaceChildren();
 for(const plane of ['axial','coronal','sagittal']){
   const img=path('montages',`${state.effect}_p${state.p}_${state.corrected?'cluster':'voxel'}_${plane}.png`);
   const fig=document.createElement('figure');const label=document.createElement('figcaption');label.textContent=`${plane.toUpperCase()} · ${state.effect} · p = ${state.p}${state.corrected?' · NN2 FWE extent':''}`;
   const pic=document.createElement('img');pic.src=img;pic.alt=label.textContent;pic.onerror=()=>{pic.alt='Montage not generated; run preparation script.';pic.style.minHeight='150px'};
   fig.append(pic,label);div.append(fig);
 }
}
mountRegionalResults(path('data','roi_summary.json'), () => state.manifest);
for(const b of document.querySelectorAll('[data-tab]'))b.addEventListener('click',()=>{
 document.querySelectorAll('[data-tab]').forEach(x=>x.classList.toggle('active',x===b));
 document.querySelectorAll('section[id^="tab-"]').forEach(x=>x.classList.toggle('hidden',x.id!==`tab-${b.dataset.tab}`));
 if(nv && b.dataset.tab==='explore')nv.drawScene?.();
});

for (const b of document.querySelectorAll('[data-view]')) {
    b.addEventListener('click', () => {
        state.view = b.dataset.view;

        document.querySelectorAll('[data-view]').forEach(
            x => x.classList.toggle('active', x === b)
        );

        el('opacity').disabled = false;
        el('opacity-label').textContent =
            el('opacity').value + '%';

        updateMap();
    });
}
el('effect').addEventListener('change',e=>{state.effect=e.target.value;updateMap();});
el('p').addEventListener('change',e=>{state.p=e.target.value;updateMap();});
el('corrected').addEventListener('change',e=>{state.corrected=e.target.checked;updateMap();});
el('catalog-effect').addEventListener('change',e=>{state.effect=e.target.value;updateMap();});
el('catalog-p').addEventListener('change',e=>{state.p=e.target.value;updateMap();});
el('catalog-corrected').addEventListener('change',e=>{state.corrected=e.target.checked;updateMap();});
el('roi-atlas').addEventListener('change',e=>{state.atlas=e.target.value;updateClusters();});


el('outline').addEventListener('change', e => {
    state.outline = e.target.checked;
    applyOverlayOpacity().catch(console.error);
});

el('opacity').addEventListener('input', e => {
    el('opacity-label').textContent = e.target.value + '%';
    applyOverlayOpacity().catch(console.error);
});
el('screenshot').addEventListener('click',()=>{const canvas=captureCurrentCanvas();const a=document.createElement('a');a.href=canvas.toDataURL('image/png');a.download=`BARBIE_${state.effect}_${state.view}_p${state.p}.png`;a.click();});
el('csv').addEventListener('click',()=>{
 const sel=selectedClusters(),atlas=state.roi?.atlases?.[state.atlas];
 const cols=['effect','p','catalog_id','sign','voxels','volume_mm3','peak_t','peak_x','peak_y','peak_z','template_space','anatomical_atlas','primary_regions','peak_region','unlabelled_pct','regional_overlap_json','network_overlap_json','decoding_json'];
 const lines=[cols.map(csvQuote).join(','),...sel.map(({r,index,ann})=>[state.effect,state.p,index+1,r.sign,r.voxels,r.volume_mm3,r.peak_t,...r.peak_xyz,...clusterCSVFields(ann,atlas,state.roi)].map(csvQuote).join(','))];
 const url=URL.createObjectURL(new Blob([lines.join('\n')],{type:'text/csv'}));const a=document.createElement('a');a.href=url;a.download=`BARBIE_${state.effect}_p${state.p}_clusters.csv`;a.click();setTimeout(()=>URL.revokeObjectURL(url),500);
});
init();updateGallery();
