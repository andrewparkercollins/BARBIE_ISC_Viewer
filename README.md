# BARBIE ISC Viewer — reconstructed web dashboard

This is an implementation-ready Vite + [NiiVue](https://niivue.com/) static neuroimaging viewer. It is designed to replace the *contents* of `BARBIE_ISC_VIEWER`, not erase the repository history. It works locally or via GitHub Pages **after you prepare your imaging assets**.

## What is included

- Multiplanar, axial, sagittal and coronal NIfTI image views, plus rotatable volumetric 3D.
- Four BARBIE PhonCog joint 77-participant terms (Phon_AnnaK, Phon_NN, Cog_AnnaK, Cog_NN).
- Two-sided voxelwise threshold selector (0.01, 0.005, 0.002, 0.001) using the **actual t distribution with 72 degrees of freedom**.
- ACF `3dClustSim` NN2 / two-sided FWE alpha = .05 cluster extent: 200, 126, 74 and 52 voxels, respectively.
- Precomputed cluster-extent filtered t maps, separate positive/negative NN2 clusters, cluster catalog with sizes/peak coordinates and CSV download.
- Optional outline of suprathreshold voxels on 2D slices; AFNI-style 3×5 montage PNGs for each predictor, p-value, plane and filtered/unfiltered state.
- Download current 3D/slice screenshot PNG.

## Required source data (not supplied inside this package)

Your actual dataset is located on your mounted research drive at:

`/Volumes/research_mac/ebm09004/MyersLab/Andrew/BARBIE/Participant_Data/Mac_Visualization/BARBIE_3dISC_PhonCog_joint.nii.gz`

You also need **an anatomical underlay corresponding to the exact statistical-image space and affine**, and preferably the 75%-coverage AFNI group mask converted to NIfTI. The stats image is 80×95×75, 2mm isotropic, TLRC; choose the underlay *only after verifying alignment*. A random MNI T1 image on a different grid is **not** interchangeable.

### 1. Install Python and JavaScript dependencies on your Mac

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install numpy scipy nibabel matplotlib
npm install
```

### 2. Generate public assets using the actual data

```bash
python tools/prepare_data.py \
  --stats '/Volumes/research_mac/ebm09004/MyersLab/Andrew/BARBIE/Participant_Data/Mac_Visualization/BARBIE_3dISC_PhonCog_joint.nii.gz' \
  --underlay '/FULL/PATH/TO/VERIFIED_MATCHING_ANATOMICAL_UNDERLAY.nii.gz' \
  --mask '/FULL/PATH/TO/groupmask_BARBIE_same_inputs_75pct.nii.gz' \
  --output public
```

You can omit `--mask` for exploratory display, **but then the cluster table search volume is not restricted to the 186,336-voxel simulation mask**, so you must not interpret its cluster results as matching that simulation. Using the exact mask is strongly recommended. On the HPC you can convert the group mask with `3dAFNItoNIFTI -prefix /path/to/groupmask_BARBIE_same_inputs_75pct.nii.gz /path/to/groupmask_BARBIE_same_inputs_75pct+tlrc` and access it through your mounted drive.

The script intentionally aborts if source statistical data, underlay, or mask do not share exactly the same spatial grid and affine. Do not bypass this check without verifying registration and resampling.

**Runtime:** generating 48 montage PNGs and 20+ NIfTIs can use considerable CPU/RAM and storage. During initial testing use `--no-montages` to check the 3D viewer first, then rerun without that flag for figures.

### 3. Preview locally

```bash
npm run dev
```

Open the localhost address printed by Vite. The app displays a useful missing-data screen until `public/data/manifest.json` is generated.

### 4. Publish to the existing BARBIE_ISC_VIEWER repository

Preserve the old repository by first cloning it and making a new branch, for example:

```bash
git clone https://github.com/YOUR_USERNAME/BARBIE_ISC_VIEWER.git
cd BARBIE_ISC_VIEWER
git switch -c rebuild-v1
```

Copy the new `src/`, `tools/`, `public/`, `index.html`, `package.json`, `vite.config.js`, `.gitignore`, and `README.md` into this checkout. Review the differences before committing. Build with `npm install && npm run build` and configure GitHub Actions / GitHub Pages for the Vite `dist/` directory.

**Privacy warning:** a GitHub Pages website generally serves **public files**, even if its source repository is private. The prepared NIfTI volumes and cortical-derived data may expose participant-derived imaging information. This package intentionally `.gitignore`s all NIfTIs. Committing them with `git add -f` or publishing `dist/` containing them makes those files downloadable. Do not publish them without the research team's consent and appropriate data-sharing clearance. A private, access-controlled hosting service is more suitable for restricted research data.

## Scientific caveats

1. The motion12 ACF parameters (a=.566690, b=4.157964, c=8.491226) and NN2 cluster cutoffs are from subject-level residual smoothness and 10,000-iteration `3dClustSim` using 186,336 voxels.
2. Pairwise ISC maps share participants. Cluster-size simulation alone does *not* establish that the joint-model t-statistics have a valid null distribution or account for that pairwise dependence. The dashboard labels correction as **simulation-based/exploratory**, not validated whole-brain FWE inference.
3. Cluster extraction uses separate positive and negative connected components with 18-neighbor (`NN2`) connectivity. A voxelwise p threshold is computed using the t distribution with 72 df. Cluster peaks are coordinates from the statistical NIfTI affine; they are **not anatomical atlas names**.
4. Volume rendering is available; **folded/inflated cortical SUMA-style surfaces are not implemented in v1**. Surface views require validated standard-space meshes and a volume-to-surface projection.
5. `volumeOutlineWidth` outlines suprathreshold voxels in the browser's 2D slices; it does not automatically outline atlas areas or identify a cluster on mouse click. The cluster table supplies the identification information.
6. The montage creator uses matplotlib on the same-grid anatomical image and is a reproducible *AFNI-style* montage, not the actual `@chauffeur_afni` implementation.

## Troubleshooting

- If images do not load, check your browser's Developer Console and the relative paths under `public/data/`.
- Browser-based 3D uses WebGL/WebGPU via NiiVue, so **it does not require SUMA, OpenGL/XQuartz, or working X11**.
- To avoid exposing NIfTI files online, run the viewer locally (`npm run dev`) or host behind authentication.
