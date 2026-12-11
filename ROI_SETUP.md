# ROI catalog and functional profiles (v1.1)

This upgrade is designed to be added to the existing BARBIE viewer **without touching the statistical volumes, NiiVue rendering behavior, or existing montages**. It contains source code, a cited starter reference, source-inventory tools, a reviewed-warp application tool, and tests. No actual BARBIE or atlas maps are bundled. The viewer functions as before if annotations are absent; it never assigns a guessed anatomical label.

## What the catalog shows

- The cluster name lists up to three regions, ranked by absolute voxel overlap. Always show the largest named region; additional headline regions must cover ≥10% of the **whole cluster**. Expand the cluster for every overlapping region, including small parcels, unnamed voxels and the separate peak-region label.
- The geometric overlap calculation is whole-volume, not cortex-only: any valid label, including thalamus, caudate, putamen, pallidum, hippocampus, amygdala, cerebellum, brainstem or white matter, participates when the chosen atlas provides it. An atlas with limited coverage will explicitly report its unlabeled fraction.
- Each region has an expandable, cited functional reference where a canonical label/explicit alias matches the starter library (broad cortical, subcortical, cerebellar, brainstem and tract categories). Unmatched fine parcels receive no invented description. Source-specific aliases and extra entries are supported below.
- Optional quantitative **parcel** profiles summarize literature maps across the entire parcel on the viewer grid (not just the cluster).
- LanA and MD probabilistic network results are displayed independently: mean/peak population membership, percent of all cluster voxels at/above a declared probability threshold (default 25%), finite coverage. Not mutually exclusive networks; a mean of 25% is not 25% cluster coverage.
- Cluster-based decoding ranks the actual cluster mask by mean signed map value, separately within Neurosynth association z-maps and NeuroQuery predicted maps. This is descriptive spatial overlap, **not** a posterior probability, p-value, reverse inference, or identification of an ISC-generating mechanism. Negative values remain negative. Maps with less than 95% finite coverage of the cluster are omitted. Ranking depends on the installed term library; zero in an FDR-thresholded Neurosynth image means no surviving association there, not evidence of absence.
- All four predictors and four p thresholds are prepared separately, and extent filtering retains the exact original cluster IDs. CSV includes anatomy, peak label, unlabeled percentage, every regional overlap, network scores, and cluster term profiles. Atlas names, references, source/version, exact template, registration note and source-map checksums appear in provenance.

## 0. Install the code safely

This bundle is specifically merged against the supplied December 11 current source with the existing `mesh-view.js`. Run `bash install.sh "/path/to/BARBIE_ISC_Viewer"`. The installer checks your existing main.js matches the uploaded source (or is already updated), backs up the source files to be changed, and copies only the necessary ROI files. It does not modify `mesh-view.js`, packages, dependencies, or `public/data`. If you have installed the earlier patch, do not apply it again.

If you already prepared the data and manifest, skip data preparation. The annotation tool only adds `public/data/roi_annotations.json`. Keep that file private until the research team has authorized publication. Install Python dependencies where you plan to run the annotation scripts:

```bash
python3 -m pip install numpy scipy nibabel matplotlib
```

## 1. Identify the actual standard template first

On the machine with AFNI and your imaging data:

```bash
3dinfo -space -gen_space -av_space -orient -extent public/data/underlay.nii.gz
3dinfo -space -gen_space -av_space -orient -extent public/data/Phon_AnnaK_t.nii.gz
```

Also inspect the original `afni_proc.py` script / processing record for the **exact -tlrc_base** (e.g. TT_N27, MNI_N27, MNI152_2009c asymmetric). The output “+tlrc” or generic “MNI” by itself does not identify the anatomical template. The existing BARBIE README describes TLRC; historical ROI analyses used TT_N27. Neither proves the precise template for the **current** joint map. Don't assume that two images with the same affine are anatomically registered.

## 2. Start with installed AFNI atlases

For a confirmed TT_N27 dataset, run:

```bash
python tools/prepare_roi_sources.py afni --space TT_N27 --output roi_sources.local.json
python tools/annotate_clusters.py --public public --config roi_sources.local.json --stats-space TT_N27
```

For a confirmed MNI_2009c_asym dataset replace both space arguments with that name. The inventory helper selects published AFNI maps **only in the exact named template**, and obtains official labels using AFNI's labeltable. Missing maps or unverifiable label tables are reported and skipped rather than assigning names incorrectly. For TT_N27, look for the FreeSurfer Desikan–Killiany + subcortical segmentation (`FS.afni.TTN27.nii.gz`), AFNI macro labels and the Eickhoff–Zilles cytoarchitectonic MPM v2.2. The last is not Jülich-Brain 3.1.

You can also inventory the other installed source atlases with:

```bash
python tools/prepare_roi_sources.py afni --space TT_N27 --include-cross-space --output roi_resources/native_afni.json
```

This includes cross-space Brodmann–Pijnenburg, Jülich-Brain 3.1 and Glasser when installed and labels are present; **do not annotate with this inventory until the cross-space maps are registered**. Brainnetome's precise source template must be confirmed from its release rather than trusting a generic AFNI MNI entry.

AFNI resources: [atlas list and dataset names](https://afni.nimh.nih.gov/pub/dist/doc/program_help/whereami_afni.html), [atlas framework](https://afni.nimh.nih.gov/pub/dist/doc/htmldoc/template_atlas/framework.html). For maps with no attached labeltable, provide the official ROI LUT as a two-column `id<TAB>name` TSV (header optional) or JSON object mapping ID strings to names. No unknown positive atlas ID is accepted. Code 0 is background/unlabeled. An MPM is a discrete assignment; probability maps need to be treated separately rather than rounded.

## 3. Add EvLab language and MD networks

Official releases (download the volumetric population probability maps, not surface maps or subject-localizer bundles):

- **LanA**: [data release](https://doi.org/10.6084/m9.figshare.20425209.v1), [Lipkin et al. 2022](https://doi.org/10.1038/s41597-022-01645-3). The published atlas estimates membership using individual language localizers from >800 participants.
- **Multiple Demand**: [Lipkin, Blank & Fedorenko 2023 supplement](https://doi.org/10.6084/m9.figshare.22306348), [EvLab resources](https://www.evlab.mit.edu/resources).

To see exact release filenames, versions, licenses and IDs without guessing download URLs:

```bash
python tools/prepare_roi_sources.py figshare-list lana
python tools/prepare_roi_sources.py figshare-list md
python tools/prepare_roi_sources.py figshare-get lana FILE_ID_FROM_LIST --out roi_resources/lana
python tools/prepare_roi_sources.py figshare-get md FILE_ID_FROM_LIST --out roi_resources/md
```

Extract only the required documented maps from the releases, and verify the source standard template, source population/contrast and actual probability range. E.g. use `probability_scale: 1` for 0–1 fraction or `100` for 0–100 percent; do not treat counts or z scores as membership probabilities. Split 4D sources into individual 3D maps where appropriate. Add entries under `networks` in the source inventory using `tools/roi_sources.example.json` as a schema (replace all placeholders). LanA and MD can coexist with DK, BA, Jülich, etc. Add further probability maps later (e.g. another network) under this same schema.

## 4. Add literature-based maps for quantitative decoding

**Neurosynth**: [association map guidance](https://neurosynth.org/faq/) and [Yarkoni et al. 2011](https://doi.org/10.1038/nmeth.1635). Start with a documented, preselected bank of association-test z NIfTIs: manual downloads from individual term pages or a locally generated bank from the published [Neurosynth database](https://github.com/neurosynth/neurosynth-data). Do not bulk scrape the website. Use consistent release/correction status in the same group (don't mix raw z maps and FDR-thresholded maps under one group). Download a balanced set of terms spanning language, perception, action, cognition, emotion and interoception. Inventory standard-named maps:

```bash
python tools/prepare_roi_sources.py neurosynth --input roi_resources/neurosynth --output roi_resources/neurosynth_terms.json --source-space VERIFIED_SOURCE_TEMPLATE --version "Document database version and correction"
```

Neurosynth FAQ describes its downloads as nominal MNI152 2 mm, with limitations in registration of literature data; confirm precise source compatibility. If filenames differ, use manual config.

**NeuroQuery**: [published model](https://github.com/neuroquery/neuroquery), [Dockès et al. 2020](https://doi.org/10.7554/eLife.53385). Generate a local bank using a fixed default set of 28 language and whole-brain cognitive/sensory terms, or provide your own preregistered UTF-8 term list:

```bash
python -m pip install neuroquery
python tools/prepare_roi_sources.py neuroquery --out roi_resources/neuroquery --source-space VERIFIED_SOURCE_TEMPLATE
```

The script downloads the trained model via its published Python API and produces its map for each term; it does not send BARBIE data to the model service. Record model version and exact source template. Merge the generated `terms.json` and Neurosynth inventory into the source config's `terms` array, using absolute paths. NeuroQuery scores are predictive map values, not significance. The two sources are never compared as if they were in the same units.

**BrainMap**: curated functions are organized into top-level [behavioral domains](https://www.brainmap.org/taxonomy/behaviors/) as an explanatory taxonomy, not as imported BrainMap statistics. Additional source-specific functional profiles from Brainnetome/BrainMap can be incorporated as curated entries with exact region matching and a citation; this package does not download restricted BrainMap records or invent behavioral-domain probabilities.

## 5. Align sources that are not in the study template

This is required for sources in other templates. Use a validated, documented template-to-template transformation (not a native subject warp). For AFNI use `3dQwarp` or an appropriate published transform with the **source anatomical template** aligned to the **target anatomical template**. Independently inspect the source and warped anatomical templates and verify landmarks, orientation, cortical boundary, ventricular/subcortical geometry, and cerebellum. Record the transform and QC, and check the resulting atlas overlays. Never register a labeled atlas/functional map as though it were a T1 image.

The helper applies an existing reviewed AFNI pull warp to each source map; it does not estimate or certify the warp. Use an inventory with native source and registered spaces equal, plus `tools/roi_warps.example.json` (source-template keys, actual AFNI warp paths, documented QC notes). It uses nearest-neighbor data interpolation for label maps and linear for continuous maps; it preserves official integer label mapping and adds support masks for continuous source coverage. For within-template grid differences, the annotation tool does the same interpolation without a registration claim.

```bash
python tools/align_roi_sources.py --config roi_resources/native_sources.json \
  --warps roi_warps.local.json --target-space TT_N27 \
  --master public/data/underlay.nii.gz --output roi_resources/aligned/sources.json
```

Review all source overlays before use. You may also supply a verified already-aligned map directly in the config with the original `source_space`, exact `registered_space`, and registration provenance. If a source has an explicit valid-data mask, supply `support_path` (same native space; positive indicates valid; otherwise finite image coverage is used, not a guarantee of research validity). Linear mapping of masked continuous values near boundaries may be affected by neighboring zero padding. Distinguish FOV coverage and actual anatomical coverage.

See [3dNwarpApply](https://afni.nimh.nih.gov/pub/dist/doc/program_help/3dNwarpApply.html) and [3dQwarp](https://afni.nimh.nih.gov/pub/dist/doc/program_help/3dQwarp.html).

## 6. Compute annotations

Once all desired sources are aligned and reviewed:

```bash
python tools/annotate_clusters.py --public public \
  --config roi_resources/aligned/sources.json \
  --stats-space TT_N27 --top-terms 12
npm run dev
```

Open localhost and select **Cluster catalog**. The anatomy selector will list only successfully imported sources; defaults to DK if present. A missing source is explicitly identified rather than synthesized. If you change statistical files or recreate the original data manifest, run annotation again. The tool independently recreates positive and negative NN2 components and verifies cluster size, peak t and peak xyz against the original manifest for every effect/threshold. Browser annotations require exact manifest SHA-256 and matching row counts, so stale labels won't be shown (localhost or HTTPS needed for the browser hash). T-map checksums are recorded for provenance; don't alter the NIfTIs without regenerating the manifest.

## 7. Extend the cited reference

`tools/region_reference.json` is a starter, not an exhaustive cytoarchitectonic encyclopedia. Each entry has exact aliases, category, tags, evidence text, citation keys and optional curated behavioral domains. Matching is hemisphere-agnostic only when the source names encode hemisphere separately; descriptions note lateralization where relevant. No fuzzy semantic guessing of fine-grained parcel names is performed. For a specific atlas, add a source-level `reference_map` mapping official label strings to reference IDs. To expand without editing the shipped reference, add a top-level `reference_overrides` path to another file with `entries` and `citations` in identical schema (new IDs only). Region profiles can supply quantitative associations even when a curated reference is missing.

## 8. Tests and privacy

```bash
python tests/test_roi.py
node --test tests/test_catalog.mjs
npm run build
```

The package was validated on a synthetic multi-region positive and negative cluster fixture, not real BARBIE imaging or actual AFNI/EvLab/Neurosynth/NeuroQuery files. It supports those files but their precise local source geometry, availability, rights and registration must be confirmed. AFNI command-dependent acquisition/warping and real network/model downloads were not executed in the build environment. No third-party atlas files are redistributed; review each source's release terms before publishing derived files. Keep the generated atlas packs and annotation files local/private unless the research team authorizes release. A public GitHub Pages build can expose both NIfTIs and derived imaging summaries; `.gitignore` is not sufficient protection if public assets are built into dist and deployed.
