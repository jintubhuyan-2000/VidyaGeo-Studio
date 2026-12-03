export const GEOAI_TRACKS = [
  "Remote Sensing Physics",
  "SAR & LiDAR",
  "Spectral Indices",
  "Google Earth Engine",
  "Python GeoAI Stack",
] as const;

export type GeoTrack = (typeof GEOAI_TRACKS)[number];

export interface GeoTopic {
  id: string;
  track: GeoTrack;
  title: string;
  summary: string;
  keyFormulaOrStack: string;
  codeLanguage: "python" | "javascript";
  starterCode: string;
  mentorPrompts: string[];
}

export const GEOAI_TOPICS: GeoTopic[] = [
  {
    id: "em-spectrum-atmosphere",
    track: "Remote Sensing Physics",
    title: "Electromagnetic Spectrum & Atmospheric Windows",
    summary:
      "Radiative transfer from solar irradiance through atmospheric transmission windows (VIS, NIR, SWIR, TIR) and Rayleigh/Mie scattering correction.",
    keyFormulaOrStack: "Rayleigh ~ 1 / lambda^4 · Wien: lambda_max = 2897.8 / T (um)",
    codeLanguage: "python",
    starterCode: `import numpy as np

# Compare relative Rayleigh scattering across Sentinel-2 optical bands
bands_um = {
    "B2 Blue (490nm)": 0.490,
    "B3 Green (560nm)": 0.560,
    "B4 Red (665nm)": 0.665,
    "B8 NIR (842nm)": 0.842,
}
ref = bands_um["B8 NIR (842nm)"] ** -4
for name, lam in bands_um.items():
    print(f"{name:18s}: {(lam ** -4) / ref:5.2f}x NIR Rayleigh scatter")`,
    mentorPrompts: [
      "Compute Wien's peak emission wavelength for Earth (288 K) vs an active forest fire (900 K) using Python.",
      "Explain why atmospheric path radiance affects Blue bands more strongly than SWIR bands.",
      "Compare spatial, spectral, radiometric, and temporal resolution trade-offs across Sentinel-2 and Landsat 9.",
    ],
  },
  {
    id: "sentinel1-sar",
    track: "SAR & LiDAR",
    title: "Sentinel-1 C-Band SAR Backscatter & Polarimetry",
    summary:
      "All-weather active microwave imaging (VV/VH), specular water reflection, canopy volume scattering, urban double-bounce, and Dual-Pol RVI.",
    keyFormulaOrStack: "sigma0_dB = 10 * log10(sigma0_lin) · RVI = 4*VH / (VV + VH)",
    codeLanguage: "python",
    starterCode: `import numpy as np

# Convert Sentinel-1 GRD linear backscatter to dB and Dual-Pol RVI
vv_lin = np.array([0.008, 0.140, 0.650])  # water, forest, urban corner
vh_lin = np.array([0.001, 0.045, 0.080])

vv_db = 10 * np.log10(vv_lin)
vh_db = 10 * np.log10(vh_lin)
rvi = (4 * vh_lin) / (vv_lin + vh_lin)

for label, v, h, r in zip(["Water", "Forest", "Urban"], vv_db, vh_db, rvi):
    print(f"{label:7s} | VV: {v:6.2f} dB | VH: {h:6.2f} dB | RVI: {r:.2f}")`,
    mentorPrompts: [
      "Run a Python script comparing C-band (5.6 cm) vs L-band (23.6 cm) Rayleigh roughness thresholds across incidence angles.",
      "How do foreshortening, layover, and radar shadow distort Himalayan slopes in SAR imagery?",
      "Explain speckle noise physics and compare Lee vs Refined Lee filtering for flood delineation.",
    ],
  },
  {
    id: "lidar-chm",
    track: "SAR & LiDAR",
    title: "LiDAR Point Clouds & Canopy Height Modeling",
    summary:
      "Discrete-return and full-waveform airborne/GEDI LiDAR separating bare-earth DTM from DSM to compute 3D Canopy Height Models (CHM).",
    keyFormulaOrStack: "Range R = (c * dt) / 2 · CHM = DSM - DTM",
    codeLanguage: "python",
    starterCode: `import numpy as np

# Derive Canopy Height Model (CHM) from LiDAR DSM and ground-classified DTM
dsm = np.array([[112.4, 128.9, 131.2], [111.8, 124.5, 112.0]])
dtm = np.array([[112.1, 112.3, 112.5], [111.7, 112.0, 111.9]])
chm = np.maximum(0.0, dsm - dtm)

print("Canopy Height Model (m):\\n", np.round(chm, 2))
print(f"Max tree height: {chm.max():.2f} m | Mean CHM: {chm.mean():.2f} m")`,
    mentorPrompts: [
      "Write and run a Python calculation estimating aboveground forest biomass from Canopy Height Model metrics.",
      "Compare Progressive TIN Densification and Cloth Simulation Filter (CSF) for ground point classification.",
      "How does NASA GEDI spaceborne waveform LiDAR integrate with Sentinel-2 for regional carbon mapping?",
    ],
  },
  {
    id: "spectral-indices",
    track: "Spectral Indices",
    title: "Vegetation, Water & Burn Indices (NDVI, NDWI, NBR)",
    summary:
      "Normalized band ratios isolating chlorophyll vigor, open surface water, soil-adjusted canopy cover, and wildfire severity across Sentinel-2/Landsat.",
    keyFormulaOrStack: "NDVI = (B8 - B4) / (B8 + B4) · NDWI = (B3 - B8) / (B3 + B8)",
    codeLanguage: "python",
    starterCode: `import numpy as np

# Sample Sentinel-2 surface reflectance (Green B3, Red B4, NIR B8, SWIR2 B12)
samples = {
    "Healthy Forest": (0.08, 0.04, 0.48, 0.07),
    "Brahmaputra Water": (0.11, 0.08, 0.03, 0.01),
    "Wildfire Scar": (0.05, 0.09, 0.12, 0.24),
}

for name, (b3, b4, b8, b12) in samples.items():
    ndvi = (b8 - b4) / (b8 + b4)
    ndwi = (b3 - b8) / (b3 + b8)
    nbr  = (b8 - b12) / (b8 + b12)
    print(f"{name:18s} | NDVI={ndvi:+.3f} | NDWI={ndwi:+.3f} | NBR={nbr:+.3f}")`,
    mentorPrompts: [
      "Verify in Python how SAVI (L=0.5) and EVI reduce saturation compared to NDVI over dense tropical forest.",
      "Why does NBR drop sharply after wildfire, and how is dNBR classified into burn severity tiers?",
      "Explain how Sentinel-2 Red-Edge bands (B5, B6, B7) detect early crop nitrogen stress.",
    ],
  },
  {
    id: "gee-compositing",
    track: "Google Earth Engine",
    title: "GEE Cloud Masking & ImageCollection Compositing",
    summary:
      "Server-side Sentinel-2 SR harmonization, Cloud Score+ / SCL masking, median temporal compositing, and basin-level zonal reductions.",
    keyFormulaOrStack: "COPERNICUS/S2_SR_HARMONIZED · ee.ImageCollection.median()",
    codeLanguage: "javascript",
    starterCode: `// Google Earth Engine: Cloud-free Sentinel-2 Median NDVI Composite
var roi = ee.Geometry.Point([91.7362, 26.1445]).buffer(15000);
var s2 = ee.ImageCollection("COPERNICUS/S2_SR_HARMONIZED")
  .filterBounds(roi)
  .filterDate("2025-11-01", "2026-02-28")
  .filter(ee.Filter.lt("CLOUDY_PIXEL_PERCENTAGE", 15))
  .map(function(img) {
    var scl = img.select("SCL");
    var clear = scl.neq(3).and(scl.neq(8)).and(scl.neq(9)).and(scl.neq(10));
    return img.updateMask(clear).normalizedDifference(["B8", "B4"]).rename("NDVI");
  });

var composite = s2.median().clip(roi);
Map.centerObject(roi, 11);
Map.addLayer(composite, {min: 0, max: 0.85, palette: ["brown", "yellow", "green"]}, "Median NDVI");`,
    mentorPrompts: [
      "Search for Google Earth Engine's Cloud Score+ Sentinel-2 dataset and show how to link it with .linkCollection().",
      "Explain why client-side loops fail in Earth Engine and how .map() and .reduceRegions() execute server-side.",
      "Translate this GEE Sentinel-2 median composite script to Python using the `ee` and `geemap` libraries.",
    ],
  },
  {
    id: "python-geoai-stack",
    track: "Python GeoAI Stack",
    title: "GeoPandas, Rasterio, Shapely & GeoAI Segmentation",
    summary:
      "CRS-safe vector/raster pipelines, windowed GeoTIFF tiling, confusion matrix IoU/F1 evaluation, and foundation models for Earth observation.",
    keyFormulaOrStack: "GeoPandas · Rasterio · Shapely · IoU = TP / (TP + FP + FN)",
    codeLanguage: "python",
    starterCode: `import numpy as np

# Evaluate semantic segmentation accuracy (Water, Forest, Urban) from confusion matrix
cm = np.array([
    [420,  12,   8],
    [ 15, 510,  25],
    [  5,  18, 387],
])
classes = ["Water", "Forest", "Urban"]
for i, cls in enumerate(classes):
    tp = cm[i, i]
    fp = cm[:, i].sum() - tp
    fn = cm[i, :].sum() - tp
    iou = tp / (tp + fp + fn)
    f1  = 2 * tp / (2 * tp + fp + fn)
    print(f"{cls:7s} | IoU: {iou:.3f} | F1: {f1:.3f}")
print(f"Overall Accuracy: {np.trace(cm) / cm.sum():.3f}")`,
    mentorPrompts: [
      "Run a Python script computing Kappa coefficient, Producer's Accuracy, and User's Accuracy from a 3-class confusion matrix.",
      "Why must WGS84 (EPSG:4326) polygons be reprojected to a local UTM or equal-area CRS before calculating buffer distances or areas?",
      "Show a Rasterio windowed-read Python pattern with tile overlap for running a PyTorch segmentation model on a large GeoTIFF.",
    ],
  },
];
