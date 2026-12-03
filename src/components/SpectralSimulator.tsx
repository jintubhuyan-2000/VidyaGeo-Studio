import { useMemo, useState } from "react";
import { Moon, RotateCcw, Sun } from "lucide-react";

interface SpectralSimulatorProps {
  theme: "light" | "dark";
  onToggleTheme: () => void;
}

type SurfacePreset = "vegetation" | "water" | "soil" | "burned";

const BANDS = [
  { id: "B2", name: "Blue", nm: 490, color: "#2563EB" },
  { id: "B3", name: "Green", nm: 560, color: "#059669" },
  { id: "B4", name: "Red", nm: 665, color: "#DC2626" },
  { id: "B8", name: "NIR", nm: 842, color: "#D97706" },
  { id: "B11", name: "SWIR-1", nm: 1610, color: "#7C3AED" },
  { id: "B12", name: "SWIR-2", nm: 2190, color: "#475569" },
];

export function SpectralSimulator({
  theme,
  onToggleTheme,
}: SpectralSimulatorProps) {
  const [preset, setPreset] = useState<SurfacePreset>("vegetation");
  const [canopyDensity, setCanopyDensity] = useState<number>(78);
  const [moistureLevel, setMoistureLevel] = useState<number>(35);
  const [burnSeverity, setBurnSeverity] = useState<number>(8);

  const applyPreset = (p: SurfacePreset) => {
    setPreset(p);
    if (p === "vegetation") {
      setCanopyDensity(85);
      setMoistureLevel(45);
      setBurnSeverity(0);
    } else if (p === "water") {
      setCanopyDensity(5);
      setMoistureLevel(95);
      setBurnSeverity(0);
    } else if (p === "soil") {
      setCanopyDensity(15);
      setMoistureLevel(15);
      setBurnSeverity(5);
    } else {
      setCanopyDensity(10);
      setMoistureLevel(10);
      setBurnSeverity(85);
    }
  };

  // Biophysical reflectance simulation across Sentinel-2 bands (0..1)
  const bandReflectance = useMemo(() => {
    const v = canopyDensity / 100;
    const w = moistureLevel / 100;
    const b = burnSeverity / 100;

    const blue = Math.max(
      0.02,
      Math.min(0.35, 0.09 - 0.045 * v + 0.03 * (1 - w) - 0.03 * b)
    );
    const green = Math.max(
      0.02,
      Math.min(0.4, 0.07 + 0.05 * v + 0.04 * w * (1 - v) - 0.04 * b)
    );
    const red = Math.max(
      0.015,
      Math.min(0.45, 0.18 - 0.14 * v - 0.08 * w + 0.02 * b)
    );
    const nir = Math.max(
      0.01,
      Math.min(0.68, 0.24 + 0.34 * v - 0.22 * w - 0.16 * b)
    );
    const swir1 = Math.max(
      0.01,
      Math.min(0.65, 0.34 - 0.12 * v - 0.25 * w + 0.12 * b)
    );
    const swir2 = Math.max(
      0.01,
      Math.min(0.62, 0.26 - 0.14 * v - 0.22 * w + 0.22 * b)
    );

    return { B2: blue, B3: green, B4: red, B8: nir, B11: swir1, B12: swir2 };
  }, [canopyDensity, moistureLevel, burnSeverity]);

  const metrics = useMemo(() => {
    const { B3, B4, B8, B12 } = bandReflectance;
    const ndvi = (B8 - B4) / (B8 + B4);
    const ndwi = (B3 - B8) / (B3 + B8);
    const nbr = (B8 - B12) / (B8 + B12);
    const savi = ((B8 - B4) / (B8 + B4 + 0.5)) * 1.5;

    let landState = "Mixed / Sparse Cover";
    if (ndwi > 0.15) landState = "Open Surface Water";
    else if (burnSeverity > 55 && nbr < 0.05) landState = "High Burn / Char Scar";
    else if (ndvi >= 0.55) landState = "Dense Vigorous Vegetation";
    else if (ndvi >= 0.25) landState = "Moderate Canopy / Cropland";

    return { ndvi, ndwi, nbr, savi, landState };
  }, [bandReflectance, burnSeverity]);

  // SVG chart coordinates (400nm..2400nm -> x: 60..660, 0..0.7 -> y: 270..30)
  const mapX = (nm: number) => 60 + ((nm - 400) / 2000) * 600;
  const mapY = (refl: number) => 270 - (Math.min(0.7, Math.max(0, refl)) / 0.7) * 235;

  const polylinePoints = BANDS.map((band) => {
    const val = bandReflectance[band.id as keyof typeof bandReflectance];
    return `${mapX(band.nm).toFixed(1)},${mapY(val).toFixed(1)}`;
  }).join(" ");

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-slate-50">
            Interactive Remote Sensing Spectral Simulator
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Manipulate canopy chlorophyll, surface water, and burn char to
            observe Sentinel-2 band reflectance and live spectral indices.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              ["vegetation", "Healthy Vegetation"],
              ["water", "Clear Water"],
              ["soil", "Dry Bare Soil"],
              ["burned", "Wildfire Scar"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => applyPreset(key)}
              className={`cursor-pointer whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                preset === key
                  ? "bg-sky-700 text-white dark:bg-sky-600"
                  : "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300"
              }`}
            >
              {label}
            </button>
          ))}
          <button
            type="button"
            onClick={onToggleTheme}
            className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
          >
            {theme === "dark" ? (
              <>
                <Sun className="h-3.5 w-3.5" />
                <span>Light</span>
              </>
            ) : (
              <>
                <Moon className="h-3.5 w-3.5" />
                <span>Dark</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Two-Zone Educational Sandbox Layout */}
      <div className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12">
        {/* Left Interactive Stage (7 cols) */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:col-span-8">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Surface Reflectance Curve (400 nm – 2400 nm)
            </h2>
            <span className="text-xs font-semibold text-sky-700 dark:text-sky-400">
              Classification: {metrics.landState}
            </span>
          </div>

          <div className="overflow-x-auto">
            <svg
              viewBox="0 0 700 315"
              className="w-full min-w-[540px]"
              role="img"
              aria-label="Interactive Sentinel-2 spectral reflectance curve"
            >
              {/* Atmospheric / Wavelength Regions */}
              <rect
                x={mapX(400)}
                y={30}
                width={mapX(700) - mapX(400)}
                height={240}
                className="fill-sky-500/5"
              />
              <rect
                x={mapX(700)}
                y={30}
                width={mapX(1300) - mapX(700)}
                height={240}
                className="fill-amber-500/5"
              />
              <rect
                x={mapX(1300)}
                y={30}
                width={mapX(2400) - mapX(1300)}
                height={240}
                className="fill-violet-500/5"
              />

              <text
                x={mapX(550)}
                y={22}
                textAnchor="middle"
                className="fill-slate-500 text-[10px] font-medium dark:fill-slate-400"
              >
                Visible (VIS)
              </text>
              <text
                x={mapX(1000)}
                y={22}
                textAnchor="middle"
                className="fill-slate-500 text-[10px] font-medium dark:fill-slate-400"
              >
                Near-Infrared (NIR)
              </text>
              <text
                x={mapX(1850)}
                y={22}
                textAnchor="middle"
                className="fill-slate-500 text-[10px] font-medium dark:fill-slate-400"
              >
                Shortwave Infrared (SWIR)
              </text>

              {/* Horizontal Gridlines */}
              {[0, 0.2, 0.4, 0.6].map((tick) => {
                const y = mapY(tick);
                return (
                  <g key={tick}>
                    <line
                      x1={60}
                      y1={y}
                      x2={660}
                      y2={y}
                      className="stroke-slate-200 dark:stroke-slate-800"
                      strokeDasharray="4 4"
                    />
                    <text
                      x={50}
                      y={y + 4}
                      textAnchor="end"
                      className="fill-slate-500 text-[10px] dark:fill-slate-400"
                    >
                      {Math.round(tick * 100)}%
                    </text>
                  </g>
                );
              })}

              {/* Axes */}
              <line
                x1={60}
                y1={270}
                x2={660}
                y2={270}
                className="stroke-slate-300 dark:stroke-slate-700"
              />
              <line
                x1={60}
                y1={30}
                x2={60}
                y2={270}
                className="stroke-slate-300 dark:stroke-slate-700"
              />

              {/* Curve */}
              <polyline
                fill="none"
                stroke="#0284C7"
                strokeWidth="3"
                strokeLinejoin="round"
                points={polylinePoints}
              />

              {/* Band Markers */}
              {BANDS.map((band) => {
                const val =
                  bandReflectance[band.id as keyof typeof bandReflectance];
                const cx = mapX(band.nm);
                const cy = mapY(val);
                return (
                  <g key={band.id}>
                    <line
                      x1={cx}
                      y1={30}
                      x2={cx}
                      y2={270}
                      stroke={band.color}
                      strokeOpacity="0.22"
                    />
                    <circle
                      cx={cx}
                      cy={cy}
                      r={5.5}
                      fill={band.color}
                      stroke="#ffffff"
                      strokeWidth="1.5"
                    />
                    <text
                      x={cx}
                      y={288}
                      textAnchor="middle"
                      className="fill-slate-700 text-[10px] font-semibold dark:fill-slate-300"
                    >
                      {band.id}
                    </text>
                    <text
                      x={cx}
                      y={302}
                      textAnchor="middle"
                      className="fill-slate-500 text-[9px] dark:fill-slate-400"
                    >
                      {band.nm}nm
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Real-Time Tabular Spectral Indices */}
          <div className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-100 pt-4 sm:grid-cols-4 dark:border-slate-800">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                NDVI (Vegetation)
              </p>
              <p className="tabular-nums mt-1 text-lg font-bold text-slate-900 dark:text-slate-50">
                {metrics.ndvi.toFixed(3)}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                NDWI (Water)
              </p>
              <p className="tabular-nums mt-1 text-lg font-bold text-slate-900 dark:text-slate-50">
                {metrics.ndwi.toFixed(3)}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                NBR (Burn Ratio)
              </p>
              <p className="tabular-nums mt-1 text-lg font-bold text-slate-900 dark:text-slate-50">
                {metrics.nbr.toFixed(3)}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                SAVI (Soil-Adjusted)
              </p>
              <p className="tabular-nums mt-1 text-lg font-bold text-slate-900 dark:text-slate-50">
                {metrics.savi.toFixed(3)}
              </p>
            </div>
          </div>
        </section>

        {/* Right Control Deck (4 cols) */}
        <aside className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:col-span-4">
          <div className="space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Surface Biophysical Controls
              </h2>
              <button
                type="button"
                onClick={() => applyPreset("vegetation")}
                className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-sky-700 hover:underline dark:text-sky-400"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Reset</span>
              </button>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between text-xs">
                <label
                  htmlFor="slider-canopy"
                  className="font-medium text-slate-700 dark:text-slate-300"
                >
                  Chlorophyll &amp; Canopy Density
                </label>
                <span className="tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                  {canopyDensity}%
                </span>
              </div>
              <input
                id="slider-canopy"
                type="range"
                min={0}
                max={100}
                value={canopyDensity}
                onChange={(e) => setCanopyDensity(Number(e.target.value))}
                className="w-full accent-sky-600"
              />
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Increases Red absorption (B4) and NIR leaf cellular scattering (B8).
              </p>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between text-xs">
                <label
                  htmlFor="slider-moisture"
                  className="font-medium text-slate-700 dark:text-slate-300"
                >
                  Surface Water &amp; Moisture
                </label>
                <span className="tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                  {moistureLevel}%
                </span>
              </div>
              <input
                id="slider-moisture"
                type="range"
                min={0}
                max={100}
                value={moistureLevel}
                onChange={(e) => setMoistureLevel(Number(e.target.value))}
                className="w-full accent-sky-600"
              />
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Strongly absorbs NIR (B8) and SWIR (B11/B12), driving positive NDWI.
              </p>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between text-xs">
                <label
                  htmlFor="slider-burn"
                  className="font-medium text-slate-700 dark:text-slate-300"
                >
                  Wildfire Char / Ash Severity
                </label>
                <span className="tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                  {burnSeverity}%
                </span>
              </div>
              <input
                id="slider-burn"
                type="range"
                min={0}
                max={100}
                value={burnSeverity}
                onChange={(e) => setBurnSeverity(Number(e.target.value))}
                className="w-full accent-sky-600"
              />
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Drops NIR reflectance while elevating SWIR-2 (B12) response.
              </p>
            </div>
          </div>

          <div className="mt-6 rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs leading-relaxed text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
            <p className="font-semibold text-slate-900 dark:text-slate-100">
              SAR Backscatter Reference (Sentinel-1 C-Band)
            </p>
            <p className="mt-1.5">
              Calm water acts as a specular reflector (−22 dB, dark in SAR),
              dense crop/forest canopies produce depolarized VH volume scattering
              (−12 dB), and buildings create bright double-bounce corner echoes
              (−2 dB).
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
