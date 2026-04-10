"use client";

import { useState, useEffect, useRef, useCallback } from "react";

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */

interface UmapPoint {
  x: number;
  y: number;
  condition: string;
  mission: string;
  dataset: string;
  age: number;
  duration: number;
  gender: string;
  strain: string;
}

interface ClassifierData {
  mean_accuracy: number;
  std_accuracy: number;
  scores: number[];
  n_samples: number;
  n_pca_components: number;
  explained_variance: number;
  note: string;
}

/* ------------------------------------------------------------------ */
/*  Hooks                                                              */
/* ------------------------------------------------------------------ */

function useInView(threshold = 0.2) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) {
          setVisible(true);
          obs.disconnect();
        }
      },
      { threshold }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [threshold]);

  return { ref, visible };
}

function useCountUp(end: number, duration: number, start: boolean, decimals = 1) {
  const [value, setValue] = useState(0);
  useEffect(() => {
    if (!start) return;
    let raf: number;
    const t0 = performance.now();
    const step = (now: number) => {
      const p = Math.min((now - t0) / duration, 1);
      setValue(+(end * p).toFixed(decimals));
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [end, duration, start, decimals]);
  return value;
}

/* ------------------------------------------------------------------ */
/*  Color maps                                                         */
/* ------------------------------------------------------------------ */

const MISSION_COLOR_LIST = [
  "#3B82F6", "#FF6B35", "#10B981", "#F59E0B",
  "#8B5CF6", "#EC4899", "#06B6D4", "#EF4444",
  "#84CC16", "#F97316",
];
const DATASET_COLOR_LIST = [
  "#3B82F6", "#FF6B35", "#10B981", "#F59E0B",
  "#8B5CF6", "#EC4899", "#06B6D4", "#EF4444",
  "#84CC16", "#F97316", "#14B8A6", "#A855F7",
];

function getColorMap(items: string[], palette: string[]): Record<string, string> {
  const m: Record<string, string> = {};
  items.forEach((it, i) => {
    m[it] = palette[i % palette.length];
  });
  return m;
}

/* ------------------------------------------------------------------ */
/*  Canvas UMAP scatter                                                */
/* ------------------------------------------------------------------ */

function CanvasScatter({
  data,
  colorBy,
  missionColors,
  datasetColors,
}: {
  data: UmapPoint[];
  colorBy: "condition" | "mission" | "dataset";
  missionColors: Record<string, string>;
  datasetColors: Record<string, string>;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [tooltip, setTooltip] = useState<{
    point: UmapPoint;
    x: number;
    y: number;
  } | null>(null);
  const [dims, setDims] = useState({ w: 800, h: 500 });
  const containerRef = useRef<HTMLDivElement>(null);

  const getColor = useCallback(
    (p: UmapPoint) => {
      if (colorBy === "condition") return p.condition === "FLT" ? "#3B82F6" : "#FF6B35";
      if (colorBy === "mission") return missionColors[p.mission] || "#666";
      return datasetColors[p.dataset] || "#666";
    },
    [colorBy, missionColors, datasetColors]
  );

  const bounds = useRef({ xMin: 0, xMax: 1, yMin: 0, yMax: 1 });
  useEffect(() => {
    if (data.length === 0) return;
    let xMin = Infinity, xMax = -Infinity, yMin = Infinity, yMax = -Infinity;
    for (const p of data) {
      if (p.x < xMin) xMin = p.x;
      if (p.x > xMax) xMax = p.x;
      if (p.y < yMin) yMin = p.y;
      if (p.y > yMax) yMax = p.y;
    }
    const padX = (xMax - xMin) * 0.05;
    const padY = (yMax - yMin) * 0.05;
    bounds.current = {
      xMin: xMin - padX, xMax: xMax + padX,
      yMin: yMin - padY, yMax: yMax + padY,
    };
  }, [data]);

  useEffect(() => {
    const resize = () => {
      if (containerRef.current) {
        const w = containerRef.current.clientWidth;
        setDims({ w, h: Math.min(w * 0.6, 600) });
      }
    };
    resize();
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || data.length === 0) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = dims.w * dpr;
    canvas.height = dims.h * dpr;
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, dims.w, dims.h);

    const { xMin, xMax, yMin, yMax } = bounds.current;
    const pad = 40;
    const plotW = dims.w - pad * 2;
    const plotH = dims.h - pad * 2;

    for (const p of data) {
      const px = pad + ((p.x - xMin) / (xMax - xMin)) * plotW;
      const py = pad + ((p.y - yMin) / (yMax - yMin)) * plotH;
      ctx.beginPath();
      ctx.arc(px, py, 3, 0, Math.PI * 2);
      ctx.fillStyle = getColor(p);
      ctx.globalAlpha = 0.65;
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }, [data, dims, colorBy, getColor]);

  const handleMouse = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>) => {
      const canvas = canvasRef.current;
      if (!canvas || data.length === 0) return;
      const rect = canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const { xMin, xMax, yMin, yMax } = bounds.current;
      const pad = 40;
      const plotW = dims.w - pad * 2;
      const plotH = dims.h - pad * 2;

      let closest: UmapPoint | null = null;
      let minDist = Infinity;
      for (const p of data) {
        const px = pad + ((p.x - xMin) / (xMax - xMin)) * plotW;
        const py = pad + ((p.y - yMin) / (yMax - yMin)) * plotH;
        const d = Math.hypot(px - mx, py - my);
        if (d < minDist) { minDist = d; closest = p; }
      }
      if (closest && minDist < 15) {
        setTooltip({ point: closest, x: e.clientX - rect.left, y: e.clientY - rect.top });
      } else {
        setTooltip(null);
      }
    },
    [data, dims]
  );

  return (
    <div ref={containerRef} className="relative w-full">
      <canvas
        ref={canvasRef}
        style={{ width: dims.w, height: dims.h }}
        className="cursor-crosshair"
        onMouseMove={handleMouse}
        onMouseLeave={() => setTooltip(null)}
      />
      {tooltip && (
        <div
          className="absolute pointer-events-none bg-gray-900/95 border border-gray-700 rounded-lg px-3 py-2 text-xs z-50"
          style={{ left: tooltip.x + 12, top: tooltip.y - 10, maxWidth: 260 }}
        >
          <div className="font-bold" style={{ color: tooltip.point.condition === "FLT" ? "#3B82F6" : "#FF6B35" }}>
            {tooltip.point.condition}
          </div>
          <div>Mission: {tooltip.point.mission}</div>
          <div>Dataset: {tooltip.point.dataset}</div>
          <div>Age: {tooltip.point.age} wks &middot; Duration: {tooltip.point.duration} days</div>
          <div>Gender: {tooltip.point.gender} &middot; Strain: {tooltip.point.strain}</div>
        </div>
      )}
    </div>
  );
}

/* ================================================================== */
/*  Narrative sections                                                 */
/* ================================================================== */

function SHero() {
  return (
    <section className="relative min-h-screen flex flex-col items-center justify-center text-center px-6">
      <div className="absolute inset-0 bg-gradient-to-b from-blue-950/30 via-transparent to-transparent" />
      <h1 className="relative text-4xl md:text-6xl lg:text-7xl font-bold max-w-4xl leading-tight tracking-tight">
        Why Space Biology Needs{" "}
        <span className="text-blue-400 glow">Foundation Models</span>
      </h1>
      <p className="relative mt-6 text-lg md:text-xl text-slate-400 max-w-2xl">
        An overnight analysis of NASA&apos;s BPS Benchmark Dataset
      </p>
      <p className="relative mt-4 text-sm text-slate-500">
        Aaron Bhattachan &middot; Biomedical Foundation Model Project &middot; NASA SLSTP
      </p>
      <div className="absolute bottom-12 scroll-indicator text-slate-500 text-3xl select-none">
        &#8595;
      </div>
    </section>
  );
}

/* ---- The Download ------------------------------------------------ */

function SDownload() {
  const { ref, visible } = useInView();
  return (
    <section ref={ref} className="max-w-3xl mx-auto px-6 py-20">
      <div className={`transition-all duration-700 ${visible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-8"}`}>
        <p className="text-slate-300 text-lg leading-relaxed mb-4">
          Last night I downloaded your BPS RNA-seq benchmark dataset from AWS. The full thing.
        </p>
        <p className="text-slate-400 leading-relaxed mb-4">
          5,636 samples. 25,000 genes. Six ISS and Space Shuttle missions.
        </p>
        <p className="text-slate-400 leading-relaxed mb-4">
          I know this dataset started as about 112 real mouse liver samples from 7 GeneLab
          studies: OSD-47, OSD-48, OSD-137, OSD-168, OSD-173, OSD-242, and OSD-245.
        </p>
        <p className="text-slate-400 leading-relaxed">
          You used a generative adversarial network to augment it up to over 6,000 samples
          to address the sample size problem. The training split I accessed has 5,636 of those.
        </p>
      </div>
    </section>
  );
}

/* ---- The Numbers ------------------------------------------------- */

function SNumbers() {
  const { ref, visible } = useInView();
  const samples = useCountUp(5636, 1800, visible, 0);
  const genes = useCountUp(25000, 2000, visible, 0);
  const real = useCountUp(112, 2200, visible, 0);

  return (
    <section ref={ref} className="max-w-5xl mx-auto px-6 py-16">
      <div className={`transition-all duration-700 ${visible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-8"}`}>
        <div className="grid grid-cols-3 gap-4 md:gap-8">
          <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-6 md:p-8 text-center">
            <div className="text-3xl md:text-5xl font-bold text-blue-400">
              {visible ? samples.toLocaleString() : "0"}
            </div>
            <div className="text-xs md:text-sm text-slate-500 mt-2">total samples</div>
          </div>
          <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-6 md:p-8 text-center">
            <div className="text-3xl md:text-5xl font-bold text-blue-400">
              {visible ? genes.toLocaleString() : "0"}
            </div>
            <div className="text-xs md:text-sm text-slate-500 mt-2">genes per sample</div>
          </div>
          <div className="bg-slate-900/60 border border-red-900/40 rounded-2xl p-6 md:p-8 text-center">
            <div className="text-3xl md:text-5xl font-bold text-red-400">
              ~{visible ? real : "0"}
            </div>
            <div className="text-xs md:text-sm text-slate-500 mt-2">real biological samples</div>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ---- The Analysis ------------------------------------------------ */

function SAnalysis() {
  const { ref, visible } = useInView();
  return (
    <section ref={ref} className="max-w-3xl mx-auto px-6 py-20">
      <div className={`transition-all duration-700 ${visible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-8"}`}>
        <p className="text-slate-300 text-lg leading-relaxed mb-4">
          I loaded the full gene expression matrix. 1.37 gigabytes.
        </p>
        <p className="text-slate-400 leading-relaxed mb-4">
          Compressed the 25,000 genes down to 50 principal components using incremental PCA.
          Those 50 components captured 99.8% of all the variance in the dataset.
        </p>
        <p className="text-slate-400 leading-relaxed mb-4">
          Then I trained a Random Forest, which is an ensemble of 100 decision trees
          that each vote on whether a sample is spaceflight or ground control. I evaluated
          it with 5-fold cross-validation, which means every sample gets tested on a model
          that never saw it during training.
        </p>
        <p className="text-slate-300 text-lg leading-relaxed">
          The result was surprising.
        </p>
      </div>
    </section>
  );
}

/* ---- The Result -------------------------------------------------- */

function SResult({ clf }: { clf: ClassifierData | null }) {
  const { ref, visible } = useInView();
  const acc = useCountUp(clf ? clf.mean_accuracy * 100 : 49.9, 2000, visible, 1);

  return (
    <section ref={ref} className="max-w-3xl mx-auto px-6 py-16 text-center">
      <div className={`transition-all duration-700 ${visible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-8"}`}>
        <div className="bg-slate-900/60 border border-red-900/40 rounded-2xl p-10 max-w-md mx-auto mb-8">
          <div className="text-sm text-slate-500 uppercase tracking-widest mb-3">
            Classifier Accuracy
          </div>
          <div className="text-6xl md:text-7xl font-bold text-red-400">
            {visible ? acc.toFixed(1) : "0.0"}%
          </div>
          {clf && (
            <p className="text-slate-500 text-sm mt-4">
              &plusmn;{(clf.std_accuracy * 100).toFixed(1)}% / {clf.n_pca_components} PCA
              components / {(clf.explained_variance * 100).toFixed(1)}% variance
            </p>
          )}
        </div>
        <p className="text-xl font-semibold text-red-400 mb-4">Coin flip.</p>
        <p className="text-slate-400 leading-relaxed max-w-xl mx-auto">
          The model cannot distinguish a mouse that went to space from one that stayed on the ground.
        </p>
      </div>
    </section>
  );
}

/* ---- The UMAP ---------------------------------------------------- */

function SUMAPIntro() {
  const { ref, visible } = useInView();
  return (
    <section ref={ref} className="max-w-3xl mx-auto px-6 pt-20 pb-4">
      <div className={`transition-all duration-700 ${visible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-8"}`}>
        <p className="text-slate-300 text-lg leading-relaxed mb-4">
          Then I ran UMAP to visualize all 5,636 samples in two dimensions.
        </p>
        <p className="text-slate-400 leading-relaxed">
          That is where it got interesting.
        </p>
      </div>
    </section>
  );
}

function SUMAPChart({
  data,
  missionColors,
  datasetColors,
  missions,
  datasets,
}: {
  data: UmapPoint[];
  missionColors: Record<string, string>;
  datasetColors: Record<string, string>;
  missions: string[];
  datasets: string[];
}) {
  const { ref, visible } = useInView(0.1);
  const [colorBy, setColorBy] = useState<"condition" | "mission" | "dataset">("condition");

  const legendItems =
    colorBy === "condition"
      ? [
          { label: "FLT (Flight)", color: "#3B82F6" },
          { label: "GC (Ground Control)", color: "#FF6B35" },
        ]
      : colorBy === "mission"
      ? missions.map((m) => ({ label: m, color: missionColors[m] }))
      : datasets.map((d) => ({ label: d, color: datasetColors[d] }));

  return (
    <section ref={ref} className="max-w-7xl mx-auto px-6 py-12">
      <div className={`transition-all duration-700 ${visible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-8"}`}>

        <div className="flex items-center justify-center gap-2 mb-6 flex-wrap">
          <span className="text-slate-500 text-sm mr-2">Color by:</span>
          {(["condition", "mission", "dataset"] as const).map((opt) => (
            <button
              key={opt}
              onClick={() => setColorBy(opt)}
              className={`px-4 py-1.5 rounded-full text-sm font-medium transition-all ${
                colorBy === opt
                  ? "bg-blue-500 text-white"
                  : "bg-slate-800 text-slate-400 hover:bg-slate-700"
              }`}
            >
              {opt.charAt(0).toUpperCase() + opt.slice(1)}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 mb-4 text-xs">
          {legendItems.map((it) => (
            <span key={it.label} className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full inline-block" style={{ background: it.color }} />
              {it.label}
            </span>
          ))}
        </div>

        <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-4 overflow-hidden">
          {data.length > 0 && (
            <CanvasScatter
              data={data}
              colorBy={colorBy}
              missionColors={missionColors}
              datasetColors={datasetColors}
            />
          )}
        </div>
      </div>
    </section>
  );
}

/* ---- Batch Effects ----------------------------------------------- */

function SBatchEffects() {
  const { ref, visible } = useInView();
  return (
    <section ref={ref} className="max-w-3xl mx-auto px-6 py-20">
      <div className={`transition-all duration-700 ${visible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-8"}`}>
        <p className="text-slate-300 text-lg leading-relaxed mb-4">
          The samples do cluster. But they cluster by mission, not by condition.
        </p>
        <p className="text-slate-400 leading-relaxed mb-4">
          RR9 samples group together. STS-135 groups together. RR6 groups together.
        </p>
        <p className="text-slate-400 leading-relaxed mb-4">
          The dominant structure in the data is not the biology of spaceflight.
          It is the batch effects. Which sequencing facility processed the samples.
          Which mouse strain was used. Which library prep method. How long the mission was.
        </p>
        <p className="text-slate-400 leading-relaxed">
          The technical variation across missions overwhelms the biological signal.
        </p>
      </div>
    </section>
  );
}

/* ---- The 99.8% --------------------------------------------------- */

function SVariance() {
  const { ref, visible } = useInView();
  return (
    <section ref={ref} className="max-w-3xl mx-auto px-6 py-20">
      <div className={`transition-all duration-700 ${visible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-8"}`}>
        <p className="text-slate-300 text-lg leading-relaxed mb-4">
          And then I thought about that 99.8% number.
        </p>
        <p className="text-slate-400 leading-relaxed mb-4">
          In real, messy biological RNA-seq data, you would typically need far more than 50
          components to capture that much variance.
        </p>
        <p className="text-slate-400 leading-relaxed mb-4">
          The fact that 50 components get you nearly everything tells me the GAN learned a
          smooth, low-dimensional representation of the data. It successfully generated
          thousands of new samples. But those samples live on a simpler manifold than real
          biology does.
        </p>
        <p className="text-slate-400 leading-relaxed">
          The quantity increased. But the biological complexity did not come with it.
        </p>
      </div>
    </section>
  );
}

/* ---- The Click --------------------------------------------------- */

function SClick() {
  const { ref, visible } = useInView();
  return (
    <section ref={ref} className="max-w-3xl mx-auto px-6 py-20">
      <div className={`transition-all duration-700 ${visible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-8"}`}>
        <p className="text-slate-300 text-xl leading-relaxed mb-6 font-medium">
          That is when the project clicked for me.
        </p>
        <p className="text-slate-400 leading-relaxed mb-4">
          You cannot solve this by generating more of the same synthetic data.
          The GAN can only remix patterns it already saw.
          It cannot inject biological knowledge it never had.
        </p>
        <p className="text-slate-400 leading-relaxed mb-4">
          What you need is a model that already understands biology at a deep level.
          What gene regulatory networks look like.
          What stress response pathways look like.
          What inflammation signatures look like.
        </p>
        <p className="text-slate-400 leading-relaxed">
          Learned from millions of real biological samples across thousands of different
          conditions. Independent of any specific sequencing platform or mission design.
        </p>
      </div>
    </section>
  );
}

/* ---- Foundation Models ------------------------------------------- */

function SFoundation() {
  const { ref, visible } = useInView();
  return (
    <section ref={ref} className="max-w-3xl mx-auto px-6 py-20">
      <div className={`transition-all duration-700 ${visible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-8"}`}>
        <p className="text-slate-300 text-lg leading-relaxed mb-4">
          That is a foundation model.
        </p>
        <p className="text-slate-400 leading-relaxed mb-4">
          Something like Geneformer, pre-trained on 30 million real transcriptomes.
        </p>
        <p className="text-slate-400 leading-relaxed mb-4">
          When you fine-tune it on even a handful of real spaceflight samples, it can find
          the FLT versus GC signal that my Random Forest completely missed. Not because it
          has more data, but because it has more knowledge.
        </p>

        <div className="grid md:grid-cols-3 gap-4 my-10">
          {[
            { title: "Pre-trained on 30M cells", text: "Deep biological knowledge from real transcriptomes across thousands of conditions." },
            { title: "Fine-tuned on spaceflight", text: "Transfer learning finds the FLT vs GC signal that classical ML misses entirely." },
            { title: "Deployed to the ISS", text: "Model updates travel between Earth and spacecraft. Raw data never leaves." },
          ].map((c) => (
            <div key={c.title} className="bg-slate-900/60 border border-slate-800 rounded-2xl p-5 hover:border-blue-500/40 transition-colors">
              <h3 className="text-sm font-semibold text-blue-400 mb-2">{c.title}</h3>
              <p className="text-slate-400 text-sm leading-relaxed">{c.text}</p>
            </div>
          ))}
        </div>

        <p className="text-slate-400 leading-relaxed mb-4">
          And then your federated learning architecture makes it deployable.
          The model updates travel between Earth and the ISS.
          The raw astronaut health data never leaves the spacecraft.
          You solve the bandwidth problem and the privacy problem simultaneously.
        </p>
        <p className="text-slate-400 leading-relaxed">
          That is the full pipeline. Foundation model for biological intelligence.
          Federated learning for deployment. And it is exactly what this project is building.
        </p>
      </div>
    </section>
  );
}

/* ---- Closing ----------------------------------------------------- */

function SClosing() {
  const { ref, visible } = useInView();
  return (
    <section ref={ref} className="max-w-3xl mx-auto px-6 py-24">
      <div className={`transition-all duration-700 ${visible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-8"}`}>
        <div className="border-t border-slate-800 pt-12">
          <p className="text-slate-300 text-lg leading-relaxed mb-4">
            I did not solve your benchmark last night.
          </p>
          <p className="text-slate-300 text-lg leading-relaxed mb-4">
            I hit the wall. But I understand why the wall is there.
          </p>
          <p className="text-slate-300 text-lg leading-relaxed mb-4">
            And I want to spend the summer helping build the thing that gets over it.
          </p>
          <p className="text-slate-300 text-xl leading-relaxed font-medium mt-8">
            That is why I applied.
          </p>
        </div>
      </div>
    </section>
  );
}

/* ================================================================== */
/*  Main page                                                          */
/* ================================================================== */

export default function Home() {
  const [umapData, setUmapData] = useState<UmapPoint[]>([]);
  const [clf, setClf] = useState<ClassifierData | null>(null);
  const [missionColors, setMissionColors] = useState<Record<string, string>>({});
  const [datasetColors, setDatasetColors] = useState<Record<string, string>>({});
  const [missionList, setMissionList] = useState<string[]>([]);
  const [datasetList, setDatasetList] = useState<string[]>([]);

  useEffect(() => {
    fetch("/data/viz4_classifier.json")
      .then((r) => r.json())
      .then((d: ClassifierData) => setClf(d));

    fetch("/data/viz3_umap.json")
      .then((r) => r.json())
      .then((d: UmapPoint[]) => {
        setUmapData(d);
        const ms = [...new Set(d.map((p) => p.mission))];
        const ds = [...new Set(d.map((p) => p.dataset))];
        setMissionList(ms);
        setDatasetList(ds);
        setMissionColors(getColorMap(ms, MISSION_COLOR_LIST));
        setDatasetColors(getColorMap(ds, DATASET_COLOR_LIST));
      });
  }, []);

  return (
    <main className="min-h-screen">
      <SHero />
      <SDownload />
      <SNumbers />
      <SAnalysis />
      <SResult clf={clf} />
      <SUMAPIntro />
      <SUMAPChart
        data={umapData}
        missionColors={missionColors}
        datasetColors={datasetColors}
        missions={missionList}
        datasets={datasetList}
      />
      <SBatchEffects />
      <SVariance />
      <SClick />
      <SFoundation />
      <SClosing />
    </main>
  );
}
