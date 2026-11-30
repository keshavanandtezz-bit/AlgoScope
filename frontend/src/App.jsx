import { useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import "./App.css";

// Override in frontend/.env.local with VITE_API_BASE_URL when running outside local dev.
const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || "http://127.0.0.1:8001").replace(/\/+$/, "");
const MAX_CSV_BYTES = 25 * 1024 * 1024;

const sampleVideo = {
  data_source: "sample",
  video_id: "algoscope_test_video_001",
  niche: "default",
  video_length_sec: 600,
  impressions: 10000,
  clicks: 600,
  views: 800,
  avg_view_duration_sec: 180,
  viewers_at_30s: 500,
  views_started: 800,
  likes: 50,
  comments: 10,
  shares: 15,
  views_last_24h: 300,
  baseline_daily_views: 150,
  age_hours: 48,
  content_type: "regular",
  video_topic_vec: [0.1, 0.2, 0.3],
  audience_vec: [0.2, 0.3, 0.4],
};

const signalLabels = {
  ctr: "Click-through rate",
  avd: "Average view duration",
  hook: "Audience retention",
  engagement: "Engagement",
  freshness: "Freshness",
  audience_match: "Audience match",
  velocity: "View velocity",
};

function clamp01(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.max(0, Math.min(1, number));
}

function getNumber(value) {
  if (typeof value === "number") return value;
  if (value && typeof value === "object") {
    return Number(
      value.normalized ??
      value.score ??
      value.value ??
      value.raw ??
      0
    ) || 0;
  }
  return Number(value) || 0;
}

function formatSignal(value) {
  return `${Math.round(clamp01(getNumber(value)) * 100)}%`;
}

function findNumericDeep(object, possibleKeys) {
  if (!object || typeof object !== "object") return null;

  for (const key of possibleKeys) {
    if (typeof object[key] === "number" && Number.isFinite(object[key])) {
      return object[key];
    }
  }

  for (const value of Object.values(object)) {
    if (value && typeof value === "object") {
      const found = findNumericDeep(value, possibleKeys);
      if (found !== null) return found;
    }
  }

  return null;
}

function App() {
  const [video, setVideo] = useState(sampleVideo);
  const [dataSource, setDataSource] = useState("demo");
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [activeTab, setActiveTab] = useState("overview");
  const [viralSeed, setViralSeed] = useState(1000);
  const [viralQuality, setViralQuality] = useState(0.7);
  const [viralShare, setViralShare] = useState(0.35);

  const [simCtr, setSimCtr] = useState(0.8);
  const [simHook, setSimHook] = useState(0.8);
  const [simResult, setSimResult] = useState(null);
  const [simLoading, setSimLoading] = useState(false);
  const [simError, setSimError] = useState("");

  const updateField = (field, value) => {
    setVideo((current) => ({
      ...current,
      [field]: Math.max(0, Number(value) || 0),
    }));

    setDataSource("manual");
    setResult(null);
  };

  async function analyzeVideo() {
    setLoading(true);
    setError("");
    setResult(null);

    try {
      const response = await fetch(`${API_BASE_URL}/api/analyze`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(video),
      });

      if (!response.ok) {
        const message = await response.text();
        throw new Error(message || `Backend returned ${response.status}`);
      }

      const data = await response.json();
      setResult(data);
    } catch (err) {
      setError(
        err.message?.includes("Failed to fetch")
          ? `Couldn't connect to the backend. Make sure FastAPI is running at ${API_BASE_URL}.`
          : err.message || "Analysis failed."
      );
    } finally {
      setLoading(false);
    }
  }

  async function runSimulation() {
    setSimLoading(true);
    setSimError("");
    setSimResult(null);

    try {
      const response = await fetch(`${API_BASE_URL}/api/simulate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          stats: video,
          changes: {
            ctr: simCtr,
            hook: simHook,
          },
        }),
      });

      if (!response.ok) {
        const message = await response.text();
        throw new Error(message || `Backend returned ${response.status}`);
      }

      const data = await response.json();
      setSimResult(data);
    } catch (err) {
      setSimError(
        err.message?.includes("Failed to fetch")
          ? "Couldn't connect to FastAPI. Check that the backend is running."
          : err.message || "Simulation failed."
      );
    } finally {
      setSimLoading(false);
    }
  }

  const ranking = result?.ranking ?? {};
  const signals = result?.signals ?? {};
  const diagnosis = result?.diagnosis ?? {};
  const unavailableSignals = Object.entries(signals)
    .filter(
      ([, signal]) =>
        signal == null ||
        signal.value == null ||
        signal.status === "missing" ||
        signal.status === "not_applicable"
    )
    .map(([key]) => signalLabels[key] || key);

  const displayDiagnosisSummary =
    unavailableSignals.length > 0
      ? `Analysis is limited because ${unavailableSignals.join(
          " and "
        )} ${unavailableSignals.length === 1 ? "is" : "are"} unavailable. Interpret the score using only the available signals.`
      : diagnosis.summary;
  const score = typeof ranking.score === "number" ? ranking.score : null;

  const simulationBaseline =
    findNumericDeep(simResult, ["baseline_score", "baseline", "baseline_model_score"]) ??
    findNumericDeep(simResult?.ranking, ["score"]) ??
    findNumericDeep(simResult?.baseline_ranking, ["score"]);

  const simulationScore =
    findNumericDeep(simResult, ["simulated_score", "simulation_score", "after_score", "new_score"]) ??
    findNumericDeep(simResult?.simulated, ["score"]) ??
    findNumericDeep(simResult?.simulated_ranking, ["score"]);

  const simulationDelta =
    findNumericDeep(simResult, ["score_delta", "delta", "delta_score"]) ??
    (simulationBaseline !== null && simulationScore !== null
      ? simulationScore - simulationBaseline
      : null);

  function goToTab(tab) {
    setActiveTab(tab);
    setSimError("");
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">A<span>•</span></div>
          <div>
            <div className="brand-name">ALGOSCOPE</div>
            <div className="brand-caption">CREATOR INTELLIGENCE</div>
          </div>
        </div>

        <div className="sidebar-label">WORKSPACE</div>
        <button
          className={`nav-item ${activeTab === "overview" ? "active" : ""}`}
          onClick={() => goToTab("overview")}
        >
          <span className="nav-icon">⌕</span> Case dashboard
        </button>
        <button
          className={`nav-item ${activeTab === "signals" ? "active" : ""}`}
          onClick={() => goToTab("signals")}
        >
          <span className="nav-icon">◈</span> Signal analysis
        </button>
        <button
          className={`nav-item ${activeTab === "simulation" ? "active" : ""}`}
          onClick={() => goToTab("simulation")}
        >
          <span className="nav-icon">↗</span> What-if lab
        </button>
        <button
          className={`nav-item ${activeTab === "retention" ? "active" : ""}`}
          onClick={() => goToTab("retention")}
        >
          <span className="nav-icon">⌄</span> Retention cliff
        </button>
        <button
          className={`nav-item ${activeTab === "viral" ? "active" : ""}`}
          onClick={() => goToTab("viral")}
        >
          <span className="nav-icon">⌁</span> Viral potential
        </button>
        <button
          className={`nav-item ${activeTab === "coldcase" ? "active" : ""}`}
          onClick={() => goToTab("coldcase")}
        >
          <span className="nav-icon">⌕</span> Cold case
        </button>
        <button
          className={`nav-item ${activeTab === "audience" ? "active" : ""}`}
          onClick={() => goToTab("audience")}
        >
          <span className="nav-icon">◎</span> Audience mismatch
        </button>
        <button
          className={`nav-item ${activeTab === "competitor" ? "active" : ""}`}
          onClick={() => goToTab("competitor")}
        >
          <span className="nav-icon">⇄</span> Competitor analysis
        </button>
        <button
          className={`nav-item ${activeTab === "import" ? "active" : ""}`}
          onClick={() => goToTab("import")}
        >
          <span className="nav-icon">⇧</span> Import CSV
        </button>
        <button
          className={`nav-item ${activeTab === "investigator" ? "active" : ""}`}
          onClick={() => goToTab("investigator")}
        >
          <span className="nav-icon">✦</span> AI investigator
        </button>

        <div className="sidebar-bottom">
          <div className="status-card">
            <div className="status-dot" />
            <div>
              <div className="status-title">Analysis engine</div>
              <div className="status-subtitle">Local API connection</div>
            </div>
          </div>
          <div className="sidebar-footer">
            <span>ALGOSCOPE v0.1</span>
            <span>◉</span>
          </div>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div className="breadcrumb">
            <span>WORKSPACE</span><span className="crumb-separator">/</span>
            <strong>{activeTab === "simulation" ? "WHAT-IF LAB" : activeTab === "viral" ? "VIRAL POTENTIAL" : activeTab === "retention" ? "RETENTION CLIFF" : activeTab === "coldcase" ? "COLD CASE" : activeTab === "audience" ? "AUDIENCE MISMATCH" : activeTab === "import" ? "CSV IMPORT" : activeTab === "competitor" ? "COMPETITOR ANALYSIS" : activeTab === "investigator" ? "AI CASE INVESTIGATOR" : activeTab === "signals" ? "SIGNAL ANALYSIS" : "CASE FILE 001"}</strong>
          </div>
          <div className="topbar-right">
            <span className="live-indicator"><span /> SYSTEM READY</span>
            <div className="avatar">A</div>
          </div>
        </header>

        <div className="page-content">
          {activeTab === "competitor" ? (
            <CompetitorAnalysisPage video={video} analysis={result} />
          ) : activeTab === "investigator" ? (
            <AICaseInvestigator video={video} analysis={result} />
          ) : activeTab === "import" ? (
            <CsvImportPage
              currentVideo={video}
              onImport={(data) => {
                setVideo(data);
                setDataSource("csv");
                setResult(null);
                setError("");
                goToTab("overview");
              }}
            />
          ) : activeTab === "audience" ? (
            <AudienceMismatchPage />
          ) : activeTab === "coldcase" ? (
            <ColdCasePage video={video} onAnalyze={analyzeVideo} loading={loading} result={result} diagnosis={result?.diagnosis ?? {}} ranking={result?.ranking ?? {}} />
          ) : activeTab === "retention" ? (
            <RetentionCliffPage video={video} />
          ) : activeTab === "viral" ? (
            <section className="simulation-page viral-page">
              <section className="page-heading">
                <div>
                  <div className="eyebrow"><span className="eyebrow-line" /> REACH SCENARIO SIMULATOR</div>
                  <h1>Could this video <em>take off?</em></h1>
                  <p className="page-subtitle">Explore illustrative reach curves under different sharing and audience-response assumptions. This is a scenario model, not a YouTube forecast.</p>
                </div>
                <div className="case-stamp"><span>CASE</span><strong>002</strong><span>LAB</span></div>
              </section>
              <section className="case-banner">
                <div className="case-banner-left"><div className="case-icon">⌁</div><div><div className="case-overline">VIRALITY SCENARIO</div><h2>Model the reach multiplier</h2><p>Change the starting audience and hypothetical response strength to compare curves.</p></div></div>
                <div className="case-banner-right"><button className="secondary-button" onClick={() => { setViralSeed(1000); setViralQuality(0.7); setViralShare(0.35); }}>RESET</button></div>
              </section>
              <div className="simulation-grid viral-grid">
                <section className="panel simulation-panel">
                  <div className="panel-header"><div><span className="panel-kicker">SCENARIO / 01</span><h3>Model inputs</h3></div><span className="score-badge">ASSUMPTIONS</span></div>
                  <label className="simulation-slider"><div className="signal-label-row"><span>Initial audience</span><strong>{viralSeed.toLocaleString()}</strong></div><input type="range" min="100" max="10000" step="100" value={viralSeed} onChange={e=>setViralSeed(Number(e.target.value))}/><div className="slider-scale"><span>100</span><span>10,000</span></div><span className="slider-hint">Starting seed audience for the hypothetical scenario.</span></label>
                  <label className="simulation-slider"><div className="signal-label-row"><span>Audience response</span><strong>{Math.round(viralQuality*100)}%</strong></div><input type="range" min="0.1" max="1" step="0.01" value={viralQuality} onChange={e=>setViralQuality(Number(e.target.value))}/><div className="slider-scale"><span>Low</span><span>High</span></div><span className="slider-hint">Combined illustrative quality/response factor; not a measured platform signal.</span></label>
                  <label className="simulation-slider"><div className="signal-label-row"><span>Sharing amplification</span><strong>{Math.round(viralShare*100)}%</strong></div><input type="range" min="0" max="1" step="0.01" value={viralShare} onChange={e=>setViralShare(Number(e.target.value))}/><div className="slider-scale"><span>None</span><span>Strong</span></div><span className="slider-hint">Assumed additional spread from sharing, represented as a scenario multiplier.</span></label>
                </section>
                <section className="panel simulation-panel outcome-panel">
                  <div className="panel-header"><div><span className="panel-kicker">SCENARIO / 02</span><h3>Reach over 7 days</h3></div><span className="score-badge">SIMULATED</span></div>
                  {(() => {
                    const factor = Math.max(0.25, viralQuality * 1.45 + viralShare * 1.25);
                    const points = Array.from({length:8},(_,day)=>Math.round(viralSeed * (1 + factor * day) * Math.pow(1 + factor * 0.12, day)));
                    const max = Math.max(...points,1);
                    const path = points.map((v,i)=>`${i===0?'M':'L'} ${24+i*48} ${180-(v/max)*145}`).join(' ');
                    const cautious = points.map(v=>Math.round(v*0.65));
                    const high = points.map(v=>Math.round(v*1.5));
                    return <>
                      <div className="viral-stat"><strong>{points[7].toLocaleString()}</strong><span>Illustrative cumulative reach by day 7</span></div>
                      <div className="viral-chart"><svg viewBox="0 0 360 205" role="img" aria-label="Illustrative reach curve over seven days"><path d="M24 20 V180 H348" fill="none" stroke="#30343d" strokeWidth="1"/><path d={path} fill="none" stroke="#c4f36b" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/>{points.map((v,i)=><circle key={i} cx={24+i*48} cy={180-(v/max)*145} r="3.5" fill="#c4f36b"/>)}{points.map((v,i)=><text key={`d${i}`} x={24+i*48} y="198" textAnchor="middle" fill="#777f8e" fontSize="9">{i===0?'0':i}</text>)}</svg><div className="slider-scale"><span>DAY 0</span><span>DAY 7</span></div></div>
                      <div className="scenario-compare"><div><span>Conservative</span><strong>{cautious[7].toLocaleString()}</strong></div><div><span>Base scenario</span><strong>{points[7].toLocaleString()}</strong></div><div><span>Amplified</span><strong>{high[7].toLocaleString()}</strong></div></div>
                    </>;
                  })()}
                  <div className="disclaimer"><span>ⓘ</span><p>All reach values are generated by a transparent illustrative formula using your selected assumptions. They are not real analytics, platform predictions, or guarantees of virality.</p></div>
                </section>
              </div>
            </section>
          ) : activeTab === "signals" ? (
            <section className="simulation-page signal-analysis-page">
              <section className="page-heading">
                <div>
                  <div className="eyebrow"><span className="eyebrow-line" /> SIGNAL INVESTIGATION</div>
                  <h1>Investigate the <em>signals.</em></h1>
                  <p className="page-subtitle">Review each available performance signal, inspect missing evidence, and understand the limits of the current analysis.</p>
                </div>
                <div className="case-stamp"><span>CASE</span><strong>001</strong><span>SIGNALS</span></div>
              </section>

              <section className="case-banner">
                <div className="case-banner-left">
                  <div className="case-icon">◈</div>
                  <div>
                    <div className="case-overline">ACTIVE INVESTIGATION</div>
                    <h2>{video.video_id || "Video case"}</h2>
                    <p>{score != null ? "Analysis result is ready. Signal availability is shown below." : "Run an investigation to calculate the available signals."}</p>
                  </div>
                </div>
                <div className="case-banner-right">
                  <button className="analyze-button" onClick={analyzeVideo} disabled={loading}>
                    {loading ? "ANALYZING..." : "◈ ANALYZE VIDEO"}
                  </button>
                </div>
              </section>

              {error && <div className="error-message">⚠ {error}</div>}

              <div className="dashboard-grid">
                <section className="panel signals-panel">
                  <div className="panel-header">
                    <div><span className="panel-kicker">EVIDENCE / 01</span><h3>Signal breakdown</h3></div>
                    <span className="score-badge">{score != null ? `${Math.round(score)} / 100` : "AWAITING"}</span>
                  </div>
                  <div className="signal-list">
                    {Object.entries(signalLabels).map(([key, label]) => {
                      const signal = signals[key];
                      const available = signal != null && signal.value != null && signal.status !== "missing" && signal.status !== "not_applicable";
                      const normalized = available ? clamp01(getNumber(signal)) : null;
                      const percent = normalized == null ? 0 : normalized * 100;
                      return (
                        <div className="signal-row" key={key}>
                          <div className="signal-label-row">
                            <span>{label}</span>
                            <strong>{available ? `${Math.round(percent)}%` : "N/A"}</strong>
                          </div>
                          <div className="signal-track">
                            {available && <div className="signal-fill" style={{ width: `${percent}%` }} />}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <div className="signal-footnote"><span className="tiny-dot" /> Missing signals remain unavailable; they are not estimated.</div>
                </section>

                <section className="panel diagnosis-panel">
                  <div className="panel-header">
                    <div><span className="panel-kicker">EVIDENCE / 02</span><h3>Detective's notes</h3></div>
                    <span className="notes-icon">✎</span>
                  </div>
                  {score != null ? (
                    <div className="diagnosis-result">
                      <div className="finding-label">CASE SUMMARY</div>
                      <p>{displayDiagnosisSummary || diagnosis.summary || "Analysis completed using the available signals."}</p>
                      {Array.isArray(diagnosis.findings) && diagnosis.findings.length > 0 && <>
                        <div className="finding-label">FINDINGS</div>
                        <ul>{diagnosis.findings.slice(0, 5).map((item, index) => <li key={index}>{typeof item === "string" ? item : item.message ?? JSON.stringify(item)}</li>)}</ul>
                      </>}
                    </div>
                  ) : (
                    <div className="empty-notes"><div className="empty-notes-icon">⌕</div><p>No analysis available yet.</p><span>Run an investigation to populate the signal breakdown.</span></div>
                  )}
                  <div className="disclaimer"><span>ⓘ</span><p>AlgoScope is an illustrative diagnostic model, not YouTube's private recommendation algorithm.</p></div>
                </section>
              </div>

              <section className="panel input-panel">
                <div className="panel-header"><div><span className="panel-kicker">CASE INPUTS</span><h3>Current evidence</h3></div><span className="input-hint">Active video case</span></div>
                <div className="input-grid">
                  <label><span>Impressions</span><input type="number" min="0" value={video.impressions ?? 0} readOnly /></label>
                  <label><span>Clicks</span><input type="number" min="0" value={video.clicks ?? 0} readOnly /></label>
                  <label><span>Views</span><input type="number" min="0" value={video.views ?? 0} readOnly /></label>
                  <label><span>Avg. view duration (sec)</span><input type="number" min="0" value={video.avg_view_duration_sec ?? 0} readOnly /></label>
                  <label><span>Viewers at 30 sec</span><input type="number" min="0" value={video.viewers_at_30s ?? 0} readOnly /></label>
                  <label><span>Views started</span><input type="number" min="0" value={video.views_started ?? ""} readOnly /></label>
                </div>
              </section>
            </section>
          ) : activeTab === "simulation" ? (
            <section className="simulation-page">
              <section className="page-heading">
                <div>
                  <div className="eyebrow"><span className="eyebrow-line" /> COUNTERFACTUAL INVESTIGATION</div>
                  <h1>What if <em>you changed the signal?</em></h1>
                  <p className="page-subtitle">
                    Adjust normalized signal values and compare the model score.
                    This is a hypothetical scenario, not a forecast of actual views.
                  </p>
                </div>
                <div className="case-stamp"><span>CASE</span><strong>001</strong><span>LAB</span></div>
              </section>

              <section className="case-banner">
                <div className="case-banner-left">
                  <div className="case-icon">↗</div>
                  <div>
                    <div className="case-overline">COUNTERFACTUAL TEST</div>
                    <h2>Change one signal. Test the outcome.</h2>
                    <p>Values are normalized from 0 to 1 (0%–100%), not raw YouTube CTR percentages.</p>
                  </div>
                </div>
                <div className="case-banner-right">
                  <button className="secondary-button" onClick={() => { setSimCtr(0.8); setSimHook(0.8); setSimResult(null); setSimError(""); }}>
                    RESET SLIDERS
                  </button>
                  <button className="analyze-button" onClick={runSimulation} disabled={simLoading}>
                    {simLoading ? "SIMULATING..." : "RUN SIMULATION →"}
                  </button>
                </div>
              </section>

              {simError && <div className="error-message">⚠ {simError}</div>}

              <div className="simulation-grid">
                <section className="panel simulation-panel">
                  <div className="panel-header">
                    <div><span className="panel-kicker">EXPERIMENT / 01</span><h3>Signal controls</h3></div>
                    <span className="score-badge">MODEL INPUT</span>
                  </div>

                  <label className="simulation-slider">
                    <div className="signal-label-row"><span>Click-through rate signal</span><strong>{Math.round(simCtr * 100)}%</strong></div>
                    <input type="range" min="0" max="1" step="0.01" value={simCtr} onChange={(e) => { setSimCtr(Number(e.target.value)); setSimResult(null); }} />
                    <div className="slider-scale"><span>0%</span><span>100%</span></div>
                    <span className="slider-hint">Normalized CTR signal value used by AlgoScope's scoring model.</span>
                  </label>

                  <label className="simulation-slider">
                    <div className="signal-label-row"><span>Audience retention signal</span><strong>{Math.round(simHook * 100)}%</strong></div>
                    <input type="range" min="0" max="1" step="0.01" value={simHook} onChange={(e) => { setSimHook(Number(e.target.value)); setSimResult(null); }} />
                    <div className="slider-scale"><span>0%</span><span>100%</span></div>
                    <span className="slider-hint">Normalized hook/retention signal value passed to the simulation.</span>
                  </label>

                  <div className="simulation-actions">
                    <button className="analyze-button" onClick={runSimulation} disabled={simLoading}>
                      {simLoading ? "SIMULATING..." : "RUN SIMULATION →"}
                    </button>
                  </div>
                </section>

                <section className="panel simulation-panel outcome-panel">
                  <div className="panel-header">
                    <div><span className="panel-kicker">EXPERIMENT / 02</span><h3>Model outcome</h3></div>
                    <span className="score-badge">COMPARISON</span>
                  </div>

                  {simResult ? (
                    <>
                      <div className="comparison-scores">
                        <div className="comparison-score">
                          <span>BASELINE</span>
                          <strong>{simulationBaseline !== null ? simulationBaseline.toFixed(1) : "—"}</strong>
                        </div>
                        <div className="comparison-arrow">→</div>
                        <div className="comparison-score simulated">
                          <span>SIMULATED</span>
                          <strong>{simulationScore !== null ? simulationScore.toFixed(1) : "—"}</strong>
                        </div>
                      </div>
                      {simulationBaseline !== null && simulationScore !== null && (
                        <div className="score-chart" aria-label="Baseline and simulated model score comparison">
                          <div className="score-chart-row">
                            <span>Baseline</span><div className="score-chart-track"><div className="score-chart-bar baseline-bar" style={{ width: `${Math.max(0, Math.min(100, simulationBaseline))}%` }} /></div><strong>{simulationBaseline.toFixed(1)}</strong>
                          </div>
                          <div className="score-chart-row">
                            <span>Simulated</span><div className="score-chart-track"><div className="score-chart-bar simulated-bar" style={{ width: `${Math.max(0, Math.min(100, simulationScore))}%` }} /></div><strong>{simulationScore.toFixed(1)}</strong>
                          </div>
                          <div className="score-chart-scale"><span>0</span><span>100 model points</span></div>
                        </div>
                      )}
                      <div className={`delta-card ${simulationDelta !== null && simulationDelta >= 0 ? "positive" : "negative"}`}>
                        <span>MODEL SCORE CHANGE</span>
                        <strong>{simulationDelta !== null ? `${simulationDelta >= 0 ? "+" : ""}${simulationDelta.toFixed(2)}` : "See response details below"}</strong>
                      </div>
                      <div className="experiment-inputs">
                        <div className="finding-label">EXPERIMENT INPUTS</div>
                        <div><span>CTR signal</span><strong>{Math.round(simCtr * 100)}%</strong></div>
                        <div><span>Retention signal</span><strong>{Math.round(simHook * 100)}%</strong></div>
                        <p>These are the values submitted for this run. The chart compares model scores; it does not isolate each signal's individual causal contribution.</p>
                      </div>
                      {simResult.interpretation && <p className="simulation-interpretation">{simResult.interpretation}</p>}
                      <details className="raw-result">
                        <summary>View complete simulation response</summary>
                        <pre>{JSON.stringify(simResult, null, 2)}</pre>
                      </details>
                    </>
                  ) : (
                    <div className="empty-notes simulation-empty">
                      <div className="empty-notes-icon">↗</div>
                      <p>Waiting for experiment</p>
                      <span>Adjust the signals and run the simulation to compare scores.</span>
                    </div>
                  )}
                  <div className="disclaimer"><span>ⓘ</span><p>AlgoScope's score is an illustrative model. A higher score does not guarantee more YouTube views or recommendations.</p></div>
                </section>
              </div>
            </section>
          ) : (
            <>
              <section className="page-heading">
                <div>
                  <div className="eyebrow"><span className="eyebrow-line" /> VIDEO PERFORMANCE INVESTIGATION</div>
                  <h1>Every view has <em>a cause.</em></h1>
                  <p className="page-subtitle">Investigate the signals behind your video performance. Find the bottleneck. Test your next move.</p>
                </div>
                <div className="case-stamp"><span>CASE</span><strong>001</strong><span>OPEN</span></div>
              </section>

              <section className="case-banner">
                <div className="case-banner-left">
                  <div className="case-icon">▤</div>
                  <div>
                    <div className="case-overline">ACTIVE INVESTIGATION</div>
                    <h2>Video performance case</h2>
                    <p>
                      {dataSource === "csv"
                        ? `CSV analytics loaded · ${video.video_id}`
                        : dataSource === "manual"
                        ? "Case metrics manually edited · Ready for analysis"
                        : "Sample evidence loaded · Replace with your video analytics"}
                    </p>
                  </div>
                </div>
                <div className="case-banner-right">
                  <span className="demo-tag">
                    {dataSource === "csv"
                      ? "CSV IMPORTED"
                      : dataSource === "manual"
                      ? "MANUAL DATA"
                      : "DEMO DATA"}
                  </span>
                  <button className="analyze-button" onClick={analyzeVideo} disabled={loading}>
                    {loading ? "ANALYZING..." : "◈ ANALYZE VIDEO"}
                  </button>
                </div>
              </section>

              {error && <div className="error-message">⚠ {error}</div>}

              <div className="dashboard-grid">
                <section className="panel video-panel">
                  <div className="panel-header"><div><span className="panel-kicker">EVIDENCE / 01</span><h3>Video evidence</h3></div><span className="panel-menu">•••</span></div>
                  <div className="video-placeholder"><div className="play-button">▶</div><div className="video-placeholder-label">VIDEO CASE FILE</div><div className="video-duration">10:00</div></div>
                  <div className="video-title">Your video performance investigation</div>
                  <div className="video-id">{video.video_id}</div>
                  <div className="video-stats">
                    <div><span>IMPRESSIONS</span><strong>{video.impressions.toLocaleString()}</strong></div>
                    <div><span>VIEWS</span><strong>{video.views.toLocaleString()}</strong></div>
                    <div><span>CTR</span><strong>{((video.clicks / Math.max(video.impressions, 1)) * 100).toFixed(1)}%</strong></div>
                  </div>
                </section>

                <section className="panel score-panel">
                  <div className="panel-header"><div><span className="panel-kicker">EVIDENCE / 02</span><h3>Performance score</h3></div><span className="score-badge">MODEL SCORE</span></div>
                  <div className="score-display">
                    <div className="score-ring">
                      <svg viewBox="0 0 160 160">
                        <circle className="ring-track" cx="80" cy="80" r="67" />
                        <circle className="ring-progress" cx="80" cy="80" r="67" strokeDasharray={`${(score ?? 0) * 4.21} 421`} />
                      </svg>
                      <div className="score-number"><strong>{score != null ? Math.round(score) : "—"}</strong><span>/ 100</span></div>
                    </div>
                  </div>
                  <div className="score-caption">{score != null ? "Analysis complete" : "Awaiting analysis"}</div>
                  <p className="score-description">{score != null ? "Your video has been evaluated against the configured signal model." : "Run an analysis to calculate your illustrative performance score."}</p>
                  <div className="score-meta">
                    <div><span>Signal coverage</span><strong>{ranking.coverage != null ? formatSignal(ranking.coverage) : "—"}</strong></div>
                    <div><span>Evidence coverage</span><strong>{ranking.evidence_coverage != null ? formatSignal(ranking.evidence_coverage) : "—"}</strong></div>
                  </div>
                </section>

                <section className="panel signals-panel">
                  <div className="panel-header"><div><span className="panel-kicker">EVIDENCE / 03</span><h3>Signal breakdown</h3></div><span className="panel-menu">↗</span></div>
                  <div className="signal-list">
                    {Object.entries(signalLabels).map(([key, label]) => {
                      const signal = signals[key];

                      const available =
                        signal != null &&
                        signal.value != null &&
                        signal.status !== "missing" &&
                        signal.status !== "not_applicable";

                      const value = available ? Number(signal.value) : null;

                      const percent =
                        value == null
                          ? 0
                          : Math.max(0, Math.min(100, value * 100));

                      return (
                        <div className="signal-row" key={key}>
                          <div className="signal-label-row">
                            <span>{label}</span>
                            <strong>
                              {available ? `${Math.round(percent)}%` : "N/A"}
                            </strong>
                          </div>

                          <div className="signal-track">
                            {available && (
                              <div
                                className="signal-fill"
                                style={{ width: `${percent}%` }}
                              />
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <div className="signal-footnote"><span className="tiny-dot" /> Values appear after analysis</div>
                </section>

                <section className="panel diagnosis-panel">
                  <div className="panel-header"><div><span className="panel-kicker">EVIDENCE / 04</span><h3>Detective's notes</h3></div><span className="notes-icon">✎</span></div>
                  {diagnosis.summary ? (
                    <div className="diagnosis-result">
                      <div className="finding-label">CASE SUMMARY</div><p>{displayDiagnosisSummary}</p>
                      {Array.isArray(diagnosis.findings) && diagnosis.findings.length > 0 && <>
                        <div className="finding-label">FINDINGS</div>
                        <ul>{diagnosis.findings.slice(0, 4).map((item, index) => <li key={index}>{typeof item === "string" ? item : item.message ?? JSON.stringify(item)}</li>)}</ul>
                      </>}
                    </div>
                  ) : (
                    <div className="empty-notes"><div className="empty-notes-icon">⌕</div><p>No findings yet.</p><span>Analyze the evidence to generate your case notes.</span></div>
                  )}
                  <div className="disclaimer"><span>ⓘ</span><p>AlgoScope is an illustrative diagnostic model, not YouTube's private recommendation algorithm.</p></div>
                </section>
              </div>

              <section className="panel input-panel">
                <div className="panel-header"><div><span className="panel-kicker">CASE INPUTS</span><h3>Evidence details</h3></div><span className="input-hint">Edit the sample values before analyzing</span></div>
                <div className="input-grid">
                  <label><span>Impressions</span><input type="number" min="0" value={video.impressions} onChange={(e) => updateField("impressions", e.target.value)} /></label>
                  <label><span>Clicks</span><input type="number" min="0" value={video.clicks} onChange={(e) => updateField("clicks", e.target.value)} /></label>
                  <label><span>Views</span><input type="number" min="0" value={video.views} onChange={(e) => updateField("views", e.target.value)} /></label>
                  <label><span>Avg. view duration (sec)</span><input type="number" min="0" value={video.avg_view_duration_sec} onChange={(e) => updateField("avg_view_duration_sec", e.target.value)} /></label>
                  <label><span>Viewers at 30 sec</span><input type="number" min="0" value={video.viewers_at_30s} onChange={(e) => updateField("viewers_at_30s", e.target.value)} /></label>
                  <label><span>Views in last 24h</span><input type="number" min="0" value={video.views_last_24h} onChange={(e) => updateField("views_last_24h", e.target.value)} /></label>
                </div>
                <div className="input-footer">
                  <span><span className="tiny-dot" /> Sample values are editable</span>
                  <button className="analyze-button" onClick={analyzeVideo} disabled={loading}>{loading ? "ANALYZING..." : "RUN INVESTIGATION →"}</button>
                </div>
              </section>

              <footer className="page-footer"><span>ALGOSCOPE — EVERY VIEW HAS A CAUSE.</span><span>BUILT FOR THE CURIOUS.</span></footer>
            </>
          )}
        </div>
      </main>
    </div>
  );
}





function CompetitorAnalysisPage({ video, analysis }) {
  const [competitor, setCompetitor] = useState(() => ({
    ...video,
    video_id: "competitor_video",
    // Do not assume a competitor has the same audience/topic vectors as the active video.
    video_topic_vec: null,
    audience_vec: null,
  }));
  const [comparison, setComparison] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const integerFields = new Set([
    "impressions", "clicks", "views", "views_started",
    "viewers_at_30s", "likes", "comments", "shares",
  ]);

  const fields = [
    ["video_id", "Video ID", "text"],
    ["impressions", "Impressions", "number"],
    ["clicks", "Clicks", "number"],
    ["views", "Views", "number"],
    ["video_length_sec", "Video length (seconds)", "number"],
    ["avg_view_duration_sec", "Average view duration (seconds)", "number"],
    ["views_started", "Views started", "number"],
    ["viewers_at_30s", "Viewers at 30 seconds", "number"],
    ["likes", "Likes", "number"],
    ["comments", "Comments", "number"],
    ["shares", "Shares", "number"],
    ["views_last_24h", "Views in last 24 hours", "number"],
    ["age_hours", "Video age (hours)", "number"],
  ];

  function updateCompetitor(field, value, type) {
    setCompetitor(current => ({
      ...current,
      [field]: type === "number"
        ? (value === ""
            ? 0
            : (integerFields.has(field)
                ? Math.round(Math.max(0, Number(value) || 0))
                : Math.max(0, Number(value) || 0)))
        : value,
    }));
    setComparison(null);
  }

  async function analyzeStats(stats) {
    const response = await fetch(`${API_BASE_URL}/api/analyze`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(stats),
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(
        data.detail
          ? JSON.stringify(data.detail)
          : `Analysis failed with status ${response.status}`
      );
    }

    return data;
  }

  async function compareVideos() {
    setError("");
    setComparison(null);

    const impressions = Number(competitor.impressions || 0);
    const clicks = Number(competitor.clicks || 0);
    const starts = competitor.views_started == null
      ? null
      : Number(competitor.views_started);
    const viewersAt30 = competitor.viewers_at_30s == null
      ? null
      : Number(competitor.viewers_at_30s);

    if (!String(competitor.video_id || "").trim()) {
      setError("Enter a competitor video ID or a descriptive video name.");
      return;
    }
    if (!Number.isFinite(Number(competitor.video_length_sec)) || Number(competitor.video_length_sec) <= 0) {
      setError("Video length must be greater than 0 seconds.");
      return;
    }
    if (clicks > impressions) {
      setError("Clicks cannot exceed impressions. Check the competitor metrics.");
      return;
    }
    if (starts != null && viewersAt30 != null && viewersAt30 > starts) {
      setError("Viewers at 30 seconds cannot exceed views started.");
      return;
    }

    setBusy(true);
    try {
      const baselinePromise = analysis
        ? Promise.resolve(analysis)
        : analyzeStats(video);

      const [baseline, other] = await Promise.all([
        baselinePromise,
        analyzeStats(competitor),
      ]);

      setComparison({ baseline, competitor: other });
    } catch (e) {
      setError(
        e.message?.includes("Failed to fetch")
          ? "Cannot connect to AlgoScope's backend. Check that FastAPI is running on port 8001."
          : e.message || "Comparison failed."
      );
    } finally {
      setBusy(false);
    }
  }

  const baselineScore = comparison?.baseline?.ranking?.score;
  const competitorScore = comparison?.competitor?.ranking?.score;

  const signalKeys = [
    "ctr",
    "avd",
    "hook",
    "engagement",
    "freshness",
    "audience_match",
    "velocity",
  ];

  return (
    <section className="simulation-page competitor-page">
      <section className="page-heading">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-line" /> VIDEO PERFORMANCE COMPARISON
          </div>
          <h1>How does your video <em>compare?</em></h1>
          <p className="page-subtitle">
            Compare two videos using AlgoScope's configured signal model.
            Results are model scores, not YouTube rankings or forecasts.
          </p>
        </div>
        <div className="case-stamp">
          <span>CASE</span><strong>009</strong><span>COMPARE</span>
        </div>
      </section>

      <div className="simulation-grid">
        <section className="panel simulation-panel">
          <div className="panel-header">
            <div>
              <span className="panel-kicker">VIDEO / 01</span>
              <h3>Current video</h3>
            </div>
            <span className="score-badge">ACTIVE CASE</span>
          </div>

          <div className="competitor-current">
            <strong>{video.video_id || "Current video"}</strong>
            <p>
              {Number(video.views || 0).toLocaleString()} views ·{" "}
              {Number(video.impressions || 0).toLocaleString()} impressions
            </p>
            <p>
              CTR: {video.impressions
                ? `${(100 * Number(video.clicks || 0) / Number(video.impressions)).toFixed(2)}%`
                : "Unavailable"}
            </p>
          </div>
        </section>

        <section className="panel simulation-panel">
          <div className="panel-header">
            <div>
              <span className="panel-kicker">VIDEO / 02</span>
              <h3>Competitor metrics</h3>
            </div>
            <span className="score-badge">EDIT INPUTS</span>
          </div>

          <div
            className="competitor-fields"
            style={{
              display: "grid",
              gridTemplateColumns: "minmax(0, 1fr)",
              gap: "12px",
              width: "100%",
              minWidth: 0,
              marginTop: "18px",
            }}
          >
            {fields.map(([field, label, type]) => (
              <label
                key={field}
                style={{
                  display: "grid",
                  gridTemplateColumns: "minmax(0, 1fr) minmax(120px, 1fr)",
                  alignItems: "center",
                  gap: "12px",
                  width: "100%",
                  minWidth: 0,
                  margin: 0,
                }}
              >
                <span style={{ minWidth: 0, lineHeight: 1.4, overflowWrap: "anywhere" }}>
                  {label}
                </span>
                <input
                  type={type}
                  min={type === "number" ? "0" : undefined}
                  step={type === "number" ? (integerFields.has(field) ? "1" : "any") : undefined}
                  value={competitor[field] ?? ""}
                  onChange={e => updateCompetitor(field, e.target.value, type)}
                  style={{
                    display: "block",
                    width: "100%",
                    minWidth: 0,
                    boxSizing: "border-box",
                    padding: "10px 12px",
                    border: "1px solid #30343d",
                    borderRadius: "8px",
                    background: "#0b0d11",
                    color: "#f3f5f8",
                    font: "inherit",
                    outlineOffset: "2px",
                  }}
                />
              </label>
            ))}
          </div>

          <button
            className="analyze-button"
            onClick={compareVideos}
            disabled={busy}
            style={{ width: "100%", marginTop: "18px" }}
          >
            {busy ? "COMPARING VIDEOS…" : "RUN COMPARISON →"}
          </button>
        </section>
      </div>

      {error && <div className="error-message">{error}</div>}

      {comparison && (
        <section className="panel competitor-results">
          <div className="panel-header">
            <div>
              <span className="panel-kicker">COMPARISON RESULTS</span>
              <h3>Model score comparison</h3>
            </div>
            <span className="score-badge">ANALYZED</span>
          </div>

          <div className="comparison-scores">
            <div className="comparison-score">
              <span>CURRENT VIDEO</span>
              <strong>
                {typeof baselineScore === "number"
                  ? baselineScore.toFixed(1)
                  : "—"}
              </strong>
            </div>
            <div className="comparison-arrow">→</div>
            <div className="comparison-score simulated">
              <span>COMPETITOR</span>
              <strong>
                {typeof competitorScore === "number"
                  ? competitorScore.toFixed(1)
                  : "—"}
              </strong>
            </div>
          </div>

          <div className="csv-table-wrap">
            <table className="csv-table">
              <thead>
                <tr>
                  <th>Signal</th>
                  <th>Current video</th>
                  <th>Competitor</th>
                </tr>
              </thead>
              <tbody>
                {signalKeys.map(key => {
                  const a = comparison.baseline?.signals?.[key];
                  const b = comparison.competitor?.signals?.[key];

                  return (
                    <tr key={key}>
                      <td>{signalLabels[key]}</td>
                      <td>
                        {a?.value == null
                          ? "N/A"
                          : `${(a.value * 100).toFixed(1)}%`}
                      </td>
                      <td>
                        {b?.value == null
                          ? "N/A"
                          : `${(b.value * 100).toFixed(1)}%`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <p className="slider-hint">
            Each signal is analyzed independently using the same configured
            model. N/A means the signal was unavailable for that video.
            A higher model score does not guarantee more views.
          </p>
        </section>
      )}
    </section>
  );
}

function AICaseInvestigator({ video, analysis }) {
  const [messages,setMessages]=useState([]);
  const [question,setQuestion]=useState("");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const prompts=[
    "What is the biggest issue in this video's performance?",
    "What should I investigate first, and why?",
    "Suggest one title or thumbnail experiment.",
    "Explain my signal scores in simple terms."
  ];
  async function ask(text=question) {
    const q=text.trim(); if(!q||busy)return;
    const prior=messages.slice(-8);
    setMessages(prev=>[...prev,{role:"user",content:q}]);
    setQuestion("");setBusy(true);setError("");
    try {
      const response=await fetch(`${API_BASE_URL}/api/investigate`,{
        method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({stats:video,analysis:analysis||null,question:q,history:prior})
      });
      const data=await response.json().catch(()=>({}));
      if(!response.ok)throw new Error(data.detail||`Backend returned ${response.status}`);
      setMessages(prev=>[...prev,{role:"assistant",content:data.answer,model:data.model}]);
    }catch(e){setError(e.message?.includes("Failed to fetch")?"Couldn't connect to FastAPI. Make sure the backend is running.":e.message||"AI request failed.");}
    finally{setBusy(false);}
  }
  return <section className="simulation-page investigator-page">
    <section className="page-heading"><div><div className="eyebrow"><span className="eyebrow-line"/> GROQ-POWERED CASE ASSISTANT</div>
      <h1>Interrogate the <em>evidence.</em></h1>
      <p className="page-subtitle">Ask about your current video using its analytics and AlgoScope's latest findings. The AI distinguishes evidence from hypotheses.</p>
    </div><div className="case-stamp"><span>CASE</span><strong>008</strong><span>AI</span></div></section>
    <div className="investigator-layout">
      <section className="panel investigator-chat">
        <div className="panel-header"><div><span className="panel-kicker">INVESTIGATION ROOM</span><h3>AI Case Investigator</h3></div><button className="secondary-button" disabled={busy} onClick={()=>{setMessages([]);setError("");}}>CLEAR CHAT</button></div>
        <div className="investigator-evidence-strip">
          <span><small>VIDEO</small><strong>{video.video_id||"Current case"}</strong></span>
          <span><small>VIEWS</small><strong>{Number(video.views||0).toLocaleString()}</strong></span>
          <span><small>CTR</small><strong>{video.impressions?`${(100*Number(video.clicks||0)/Number(video.impressions)).toFixed(1)}%`:"—"}</strong></span>
          <span><small>ANALYSIS</small><strong>{analysis?"Available":"Not run"}</strong></span>
        </div>
        <div className="investigator-messages">
          {messages.length===0?<div className="investigator-welcome"><div className="investigator-spark">✦</div><h2>What does the evidence say?</h2><p>Ask about performance, weak signals, missing evidence, or your next experiment.</p>
            <div className="investigator-suggestions">{prompts.map(p=><button key={p} disabled={busy} onClick={()=>ask(p)}>{p}<span>↗</span></button>)}</div></div>
          :messages.map((m,i)=><div className={`investigator-message ${m.role}`} key={i}><div className="investigator-message-role">{m.role==="assistant"?"ALGOSCOPE AI":"YOU"}</div><div className="investigator-message-body">{m.role === "assistant" ? <ReactMarkdown remarkPlugins={[remarkGfm]}>{m.content}</ReactMarkdown> : m.content}</div></div>)}
          {busy&&<div className="investigator-thinking">✦ Reviewing case evidence…</div>}
        </div>
        {error&&<div className="investigator-error">{error}</div>}
        <form className="investigator-composer" onSubmit={e=>{e.preventDefault();ask();}}>
          <textarea rows={2} maxLength={2000} disabled={busy} value={question} onChange={e=>setQuestion(e.target.value)} placeholder="Ask the investigator about this video…"/>
          <button className="primary-button" type="submit" disabled={busy||!question.trim()}>{busy?"THINKING…":"ASK INVESTIGATOR ↗"}</button>
        </form>
        <p className="investigator-footnote">AI can make mistakes. Verify advice with your analytics. AlgoScope does not access YouTube's private recommendation system.</p>
      </section>
      <aside className="panel investigator-context"><span className="panel-kicker">CASE CONTEXT</span><h3>Evidence available</h3>
        {[["Impressions",Number(video.impressions||0).toLocaleString()],["Views",Number(video.views||0).toLocaleString()],["Average view duration",`${Number(video.avg_view_duration_sec||0)} sec`],["Likes / comments / shares",`${video.likes||0} / ${video.comments||0} / ${video.shares||0}`]].map(([k,v])=><div className="investigator-context-row" key={k}><span>{k}</span><strong>{v}</strong></div>)}
        <div className="investigator-context-note">{analysis?"Latest analysis is included with each question.":"Run Case Dashboard analysis first for signal and diagnosis context."}</div>
        <div className="investigator-key-note"><strong>Evidence rule</strong><p>Missing metrics are not invented. The investigator should call out uncertainty and suggest what to measure next.</p></div>
      </aside>
    </div>
  </section>;
}

function CsvImportPage({ currentVideo, onImport }) {
  const [headers, setHeaders] = useState([]);
  const [rows, setRows] = useState([]);
  const [selected, setSelected] = useState(0);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  function parseCSV(text) {
    // RFC-4180-style parser: supports quoted commas, escaped quotes and newlines.
    const source = String(text ?? "").replace(/^\uFEFF/, "");
    const records = [];
    let row = [];
    let cell = "";
    let inQuotes = false;
    let quoteClosed = false;

    const pushCell = () => {
      row.push(cell.trim());
      cell = "";
      quoteClosed = false;
    };
    const pushRow = () => {
      pushCell();
      if (row.some(value => value !== "")) records.push(row);
      row = [];
    };

    for (let i = 0; i < source.length; i += 1) {
      const ch = source[i];
      const next = source[i + 1];

      if (inQuotes) {
        if (ch === "\"" && next === "\"") {
          cell += "\"";
          i += 1;
        } else if (ch === "\"") {
          inQuotes = false;
          quoteClosed = true;
        } else {
          cell += ch;
        }
        continue;
      }

      if (quoteClosed && ch !== "," && ch !== "\n" && ch !== "\r" && !/\s/.test(ch)) {
        throw new Error("CSV has unexpected text after a closing quote. Check the file's quotation marks.");
      }

      if (ch === "\"") {
        if (cell.trim() !== "") {
          throw new Error("CSV contains a quote inside an unquoted field. Check the file format.");
        }
        cell = "";
        inQuotes = true;
      } else if (ch === ",") {
        pushCell();
      } else if (ch === "\n" || ch === "\r") {
        if (ch === "\r" && next === "\n") i += 1;
        pushRow();
      } else if (!quoteClosed) {
        cell += ch;
      }
    }

    if (inQuotes) {
      throw new Error("CSV has an unclosed quoted field. Please re-export or repair the CSV.");
    }
    if (cell !== "" || row.length > 0) pushRow();
    return records;
  }

  function normalizeHeader(value) {
    return String(value || "").toLowerCase().replace(/[\uFEFF]/g, "").replace(/[^a-z0-9]/g, "");
  }
  function findColumn(headerList, aliases) {
    const normalized = headerList.map(normalizeHeader);
    for (const alias of aliases) {
      const index = normalized.indexOf(normalizeHeader(alias));
      if (index >= 0) return index;
    }
    return -1;
  }
  function numeric(value) {
    if (value == null || String(value).trim() === "") return null;
    const source = String(value).trim();
    const cleaned = source.replace(/,/g, "").replace(/%$/, "").trim();
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(cleaned)) return null;
    const number = Number(cleaned);
    return Number.isFinite(number) ? number : null;
  }

  function durationSeconds(value) {
    if (value == null || String(value).trim() === "") return null;
    const source = String(value).trim();
    const parts = source.split(":");
    if (parts.length === 1) return numeric(source);
    if (parts.length !== 2 && parts.length !== 3) return null;
    if (parts.some(part => !/^\d+(?:\.\d+)?$/.test(part))) return null;
    const numbers = parts.map(Number);
    if (numbers.some(number => !Number.isFinite(number) || number < 0)) return null;
    if (numbers.slice(1).some(number => number >= 60)) return null;
    return parts.length === 3
      ? numbers[0] * 3600 + numbers[1] * 60 + numbers[2]
      : numbers[0] * 60 + numbers[1];
  }

  async function loadFile(file) {
    setError(""); setMessage("");
    setHeaders([]); setRows([]); setSelected(0);
    if (!file.name.toLowerCase().endsWith(".csv")) {
      setError("Please choose a .csv file exported from YouTube Analytics or another video analytics tool.");
      return;
    }
    if (file.size > MAX_CSV_BYTES) {
      setError("This CSV is larger than 25 MB. Export a smaller date range or a single report.");
      return;
    }
    try {
      const records = parseCSV(await file.text());
      if (records.length < 2) throw new Error("CSV needs a header row and at least one data row.");
      const cleanHeaders = records[0].map(value => String(value || "").replace(/^\uFEFF/, "").trim());
      const dataRows = records.slice(1);

      // Drop trailing empty export columns only when every row is empty in that column.
      while (cleanHeaders.length > 0 && cleanHeaders[cleanHeaders.length - 1] === "" &&
        dataRows.every(row => !String(row[cleanHeaders.length - 1] ?? "").trim())) {
        cleanHeaders.pop();
        dataRows.forEach(row => row.pop());
      }
      if (!cleanHeaders.length || cleanHeaders.some(header => !header)) {
        throw new Error("Every CSV column must have a header. Remove blank columns and try again.");
      }
      const normalizedHeaders = cleanHeaders.map(normalizeHeader);
      const duplicateHeaders = normalizedHeaders.filter((header, index) => normalizedHeaders.indexOf(header) !== index);
      if (duplicateHeaders.length) {
        throw new Error("CSV contains duplicate column names. Keep one column for each metric and re-export.");
      }
      const badRow = dataRows.findIndex(row => row.length !== cleanHeaders.length);
      if (badRow >= 0) {
        throw new Error(`CSV row ${badRow + 2} has ${dataRows[badRow].length} fields; expected ${cleanHeaders.length}. Check commas and quotation marks.`);
      }
      if (findColumn(cleanHeaders, ["impressions"]) < 0) {
        throw new Error("Could not find an Impressions column. Check the CSV header row.");
      }
      if (findColumn(cleanHeaders, ["views", "video views"]) < 0) {
        throw new Error("Could not find a Views column. Check the CSV header row.");
      }
      if (findColumn(cleanHeaders, ["clicks", "click count", "impressions clicks"]) < 0 &&
          findColumn(cleanHeaders, ["impressions click-through rate", "impressions ctr", "ctr", "click through rate"]) < 0) {
        throw new Error("CSV must contain either Clicks or an Impressions click-through rate (CTR) column.");
      }
      setHeaders(cleanHeaders);
      setRows(dataRows);
      setSelected(0);
      setMessage(`Loaded ${dataRows.length} valid data row(s) from ${file.name}. Select a row and review the detected fields before importing.`);
    } catch (e) {
      setError(e.message || "Could not read this CSV.");
    }
  }

  function importRow() {
    const row = rows[selected];
    if (!row) {
      setError("Select a data row first.");
      return;
    }

    setError("");
    setMessage("");

    const get = (aliases) => {
      const index = findColumn(headers, aliases);
      if (index < 0) return null;
      const value = row[index];
      return value == null || String(value).trim() === "" ? null : value;
    };

    try {
      const readNumber = (aliases, label, round = false) => {
        const raw = get(aliases);
        if (raw === null) return null;
        const value = numeric(raw);
        if (value === null || value < 0) {
          throw new Error(`${label} must be a valid non-negative number.`);
        }
        if (round && !Number.isInteger(value)) {
          throw new Error(`${label} must be a whole number.`);
        }
        return value;
      };

      const videoId = get(["video id", "video_id", "content", "video"]);
      if (get(["impressions"]) === null) {
        throw new Error("Impressions is blank in this row. Choose a row with a numeric impressions value.");
      }
      if (get(["views", "video views"]) === null) {
        throw new Error("Views is blank in this row. Choose a row with a numeric views value.");
      }
      const impressions = readNumber(["impressions"], "Impressions", true);
      const views = readNumber(["views", "video views"], "Views", true);

      const explicitClicks = readNumber(
        ["clicks", "click count", "impressions clicks"],
        "Clicks",
        true
      );
      const ctrRaw = get([
        "impressions click-through rate",
        "impressions ctr",
        "ctr",
        "click through rate",
      ]);

      let clicks = explicitClicks;
      if (explicitClicks === null && ctrRaw !== null) {
        const ctr = numeric(ctrRaw);
        if (ctr === null || ctr < 0 || ctr > 100) {
          throw new Error("CTR must be a valid percentage between 0 and 100 (or a fraction from 0 to 1).");
        }
        const fraction = String(ctrRaw).includes("%") || ctr > 1 ? ctr / 100 : ctr;
        if (impressions === 0 && fraction > 0) {
          throw new Error("CTR cannot be greater than 0 when impressions are 0.");
        }
        clicks = Math.round(impressions * fraction);
      }
      if (clicks === null) {
        throw new Error("This row needs a Clicks value or a CTR value.");
      }
      if (clicks > impressions) {
        setError("Clicks cannot exceed impressions. Please check the CSV row.");
        return;
      }

      const length = get([
        "video length",
        "video duration",
        "duration",
        "video length seconds",
        "video_length_sec",
      ]);
      const lengthSec = durationSeconds(length);

      if (lengthSec === null || !Number.isFinite(lengthSec) || lengthSec <= 0) {
        setError(
          "CSV must include a valid video length (seconds, mm:ss, or hh:mm:ss)."
        );
        return;
      }
      const videoLength = lengthSec;

      const avdSeconds = durationSeconds(get([
        "average view duration",
        "avg view duration",
        "average view duration (seconds)",
        "avg_view_duration_sec",
      ]));
      if (avdSeconds !== null && (!Number.isFinite(avdSeconds) || avdSeconds < 0)) {
        throw new Error("Average view duration must be a valid non-negative duration.");
      }

      const viewsStarted = readNumber([
        "views started",
        "views_started",
        "views started total",
      ], "Views started", true);

      const viewersAt30 = readNumber([
        "viewers at 30 seconds",
        "30 second retention viewers",
        "viewers at 30s",
        "viewers_at_30s",
      ], "Viewers at 30 seconds", true);

      if (viewsStarted !== null && viewersAt30 !== null && viewersAt30 > viewsStarted) {
        throw new Error("30-second viewers cannot exceed views started.");
      }

      const imported = {
        data_source: "csv",
        video_id: videoId && String(videoId).trim()
          ? String(videoId).trim()
          : `csv_video_${selected + 1}`,
        niche: currentVideo.niche || "default",
        video_length_sec: videoLength,
        impressions,
        clicks,
        views,
        avg_view_duration_sec: avdSeconds ?? 0,
        views_started: viewsStarted,
        viewers_at_30s: viewersAt30,
        likes: readNumber(["likes"], "Likes", true),
        comments: readNumber(["comments"], "Comments", true),
        shares: readNumber(["shares"], "Shares", true),
        views_last_24h: readNumber([
          "views last 24 hours",
          "views last 24h",
          "views_last_24h",
        ], "Views last 24 hours") ?? 0,
        baseline_daily_views: 0,
        age_hours: readNumber([
          "age hours",
          "video age hours",
          "age_hours",
        ], "Age hours") ?? 0,
        content_type: currentVideo.content_type || "regular",
        // Do not reuse sample audience vectors for an imported video.
        video_topic_vec: null,
        audience_vec: null,
      };

      onImport(imported);
    } catch (err) {
      setError(err.message || "Could not import this CSV row.");
    }
  }
  const preview = rows[selected] || [];
  const mapping = [
    ["Impressions", ["impressions"]],
    ["Clicks", ["clicks", "click count"]],
    ["CTR", ["impressions click-through rate", "impressions ctr", "ctr", "click through rate"]],
    ["Views", ["views", "video views"]],
    ["Views started", ["views started", "views_started", "views started total"]],
    ["30-second viewers", ["viewers at 30 seconds", "30 second retention viewers", "viewers at 30s", "viewers_at_30s"]],
    ["Average view duration", ["average view duration", "avg view duration", "average view duration (seconds)", "avg_view_duration_sec"]],
    ["Video length", ["video length", "video duration", "duration", "video length seconds", "video_length_sec"]],
    ["Likes", ["likes"]], ["Comments", ["comments"]], ["Shares", ["shares"]]
  ];
  return <section className="simulation-page csv-import-page">
    <section className="page-heading"><div>
      <div className="eyebrow"><span className="eyebrow-line" /> EVIDENCE INGESTION</div>
      <h1>Bring in your <em>video data.</em></h1>
      <p className="page-subtitle">Import a YouTube Analytics CSV, review the detected columns, and load one row into AlgoScope's existing analysis tools.</p>
    </div><div className="case-stamp"><span>CASE</span><strong>007</strong><span>IMPORT</span></div></section>
    <section className="case-banner csv-banner"><div className="case-banner-left"><div className="case-icon">⇧</div><div><div className="case-overline">CSV IMPORT</div><h2>Load analytics evidence</h2><p>Choose a CSV file. AlgoScope parses it locally in your browser; the selected row populates the current case.</p></div></div>
      <label className="primary-button csv-file-button">CHOOSE CSV FILE<input type="file" accept=".csv,text/csv" onChange={e=>e.target.files?.[0] && loadFile(e.target.files[0])}/></label>
    </section>
    {error && <div className="error-message">{error}</div>}
    {message && <div className="csv-success">{message}</div>}
    {rows.length > 0 && <div className="csv-grid">
      <section className="panel csv-panel"><div className="panel-header"><div><span className="panel-kicker">IMPORT / 01</span><h3>Review data row</h3></div><span className="score-badge">{rows.length} ROWS</span></div>
        <label className="csv-select-label">Choose row to import<select value={selected} onChange={e=>setSelected(Number(e.target.value))}>{rows.map((r,i)=><option value={i} key={i}>Row {i+1}{r[0] ? ` — ${r[0].slice(0,45)}` : ""}</option>)}</select></label>
        <div className="csv-table-wrap"><table className="csv-table"><thead><tr>{headers.map((h,i)=><th key={i}>{h || `Column ${i+1}`}</th>)}</tr></thead><tbody><tr>{headers.map((h,i)=><td key={i}>{preview[i] || "—"}</td>)}</tr></tbody></table></div>
        <button className="primary-button csv-import-button" onClick={importRow}>IMPORT SELECTED ROW →</button>
      </section>
      <section className="panel csv-panel"><div className="panel-header"><div><span className="panel-kicker">IMPORT / 02</span><h3>Detected fields</h3></div><span className="score-badge">AUTO MAP</span></div>
        <div className="csv-mapping">{mapping.map(([name,aliases])=>{const idx=findColumn(headers,aliases);return <div key={name}><span>{name}</span><strong className={idx<0?"csv-missing":""}>{idx<0?"Not found":headers[idx]}</strong></div>;})}</div>
        <p className="csv-note">Imported analytics are rebuilt from the selected CSV row so old demo metrics are not carried over. Explicit clicks are used when present; otherwise CTR is converted using impressions. Video length is required. Durations accept seconds, mm:ss, or hh:mm:ss. Views started is not guessed; without it the 30-second hook signal stays unavailable.</p>
      </section>
    </div>}
    <section className="panel csv-help"><h3>Supported data</h3><p>Recognized columns include Impressions, Impressions click-through rate, Views, Average view duration, Likes, Comments, Shares, Video ID, and optional video length / retention fields. Exported CSVs may contain extra summary rows; choose a file whose first row is the column header and following rows are video records.</p><p><strong>Privacy:</strong> file parsing happens in this browser. Only when you click import does the selected row become the active case; analysis still runs through your local AlgoScope API.</p></section>
  </section>;
}

function AudienceMismatchPage() {
  const [topicAudience, setTopicAudience] = useState(65);
  const [titlePromise, setTitlePromise] = useState(70);
  const [retention, setRetention] = useState(62);
  const [trafficFit, setTrafficFit] = useState(55);
  const average = Math.round((topicAudience + titlePromise + retention + trafficFit) / 4);
  const gap = Math.abs(titlePromise - retention);
  const checks = [
    { name: "Topic ↔ intended audience", value: topicAudience, detail: "Does the subject match what the intended viewers usually seek?" },
    { name: "Title promise ↔ content payoff", value: titlePromise, detail: "Does the video deliver the specific promise made by its title?" },
    { name: "Opening retention", value: retention, detail: "Do viewers stay long enough to receive the promised context?" },
    { name: "Traffic source fit", value: trafficFit, detail: "Compare browse, search, suggested, and external traffic separately." },
  ];
  const weakest = checks.reduce((a, b) => a.value < b.value ? a : b);
  const level = average >= 75 ? "Signals look aligned" : average >= 55 ? "Possible mismatch to investigate" : "Strong mismatch clues";
  return (
    <section className="simulation-page audience-page">
      <section className="page-heading">
        <div>
          <div className="eyebrow"><span className="eyebrow-line" /> AUDIENCE ALIGNMENT INVESTIGATION</div>
          <h1>Is the video reaching <em>the right audience?</em></h1>
          <p className="page-subtitle">Compare topic, title promise, retention, and traffic-source fit. This checklist-style score is an investigation aid, not a platform audience classification.</p>
        </div>
        <div className="case-stamp"><span>CASE</span><strong>006</strong><span>CHECK</span></div>
      </section>
      <section className="panel audience-summary">
        <div><span className="panel-kicker">ALIGNMENT REVIEW</span><h3>{level}</h3><p>Overall alignment indicator from your selected assumptions.</p></div>
        <div className="audience-score"><strong>{average}</strong><span>/100</span></div>
      </section>
      <div className="audience-grid">
        <section className="panel audience-controls">
          <div className="panel-heading"><div><span className="panel-kicker">INVESTIGATION / 01</span><h3>Alignment controls</h3></div><span className="panel-tag">ASSUMPTIONS</span></div>
          {checks.map((item, index) => {
            const setter = [setTopicAudience, setTitlePromise, setRetention, setTrafficFit][index];
            return <div className="audience-control" key={item.name}>
              <div className="audience-label"><span>{item.name}</span><strong>{item.value}%</strong></div>
              <input type="range" min="0" max="100" value={item.value} onChange={e => setter(Number(e.target.value))} />
              <p>{item.detail}</p>
            </div>;
          })}
        </section>
        <section className="panel audience-findings">
          <div className="panel-heading"><div><span className="panel-kicker">INVESTIGATION / 02</span><h3>Mismatch clues</h3></div><span className="panel-tag">REVIEW</span></div>
          <div className="audience-weak"><span className="panel-kicker">LOWEST ALIGNMENT</span><h2>{weakest.name}</h2><strong>{weakest.value}%</strong><p>{weakest.detail}</p></div>
          <div className="audience-gap"><span>Promise-to-retention gap</span><strong>{gap} pts</strong><p>A large gap can be a clue that the opening does not quickly satisfy the title/thumbnail expectation.</p></div>
          <h4>Suggested checks</h4>
          <ul><li>Compare the title and thumbnail with the actual first minute.</li><li>Review retention and CTR by traffic source, not only overall averages.</li><li>Check whether the topic and wording match the audience's search or viewing intent.</li><li>Change one packaging element at a time and compare results after enough data accrues.</li></ul>
          <p className="audience-disclaimer">Inputs are user-adjusted illustrative ratings. AlgoScope does not know YouTube's private recommendation decisions.</p>
        </section>
      </div>
    </section>
  );
}

function ColdCasePage({ video, onAnalyze, loading, result, diagnosis = {}, ranking = {} }) {
  const [checks, setChecks] = useState({
    title: true, thumbnail: true, opening: true, audience: false, topic: true, sample: false,
  });
  const [notes, setNotes] = useState("");
  const evidence = [
    { key: "title", title: "Title clarity", detail: "Does the title make a specific, believable promise?", priority: "High" },
    { key: "thumbnail", title: "Thumbnail match", detail: "Does the thumbnail communicate the same promise as the title?", priority: "High" },
    { key: "opening", title: "First 30 seconds", detail: "Does the opening quickly deliver on the viewer's expectation?", priority: "High" },
    { key: "audience", title: "Audience fit", detail: "Is the video reaching the intended audience?", priority: "Medium" },
    { key: "topic", title: "Topic demand", detail: "Is there a clear audience need or curiosity for this topic?", priority: "Medium" },
    { key: "sample", title: "Enough data", detail: "Are impressions and views sufficient to interpret the signals?", priority: "High" },
  ];
  const missing = evidence.filter(item => !checks[item.key]);
  const ctr = video.impressions > 0 ? video.clicks / video.impressions : null;
  const retention30 = video.views_started > 0 ? video.viewers_at_30s / video.views_started : null;
  const dataFlags = [
    { label: "CTR evidence", value: ctr == null ? "Unavailable" : `${(ctr * 100).toFixed(1)}%`, status: ctr == null ? "missing" : ctr < 0.04 ? "review" : "present", note: "Clicks ÷ impressions; interpret in context of topic and traffic source." },
    { label: "30-second retention", value: retention30 == null ? "Unavailable" : `${(retention30 * 100).toFixed(1)}%`, status: retention30 == null ? "missing" : retention30 < 0.5 ? "review" : "present", note: "Viewers at 30 sec ÷ starts; sample values may be synthetic." },
    { label: "Recent velocity", value: `${Number(video.views_last_24h || 0).toLocaleString()} views`, status: Number(video.views_last_24h || 0) === 0 ? "review" : "present", note: "Recent views alone do not reveal why distribution changed." },
  ];
  const actions = [
    { title: "Validate the packaging promise", body: "Compare title and thumbnail against the actual payoff. Test one clear alternative, not several changes at once." },
    { title: "Inspect the opening segment", body: "Review the first 30 seconds for delayed context, repeated setup, or a mismatch with the title." },
    { title: "Check the audience source", body: "Separate browse, search, suggested, and external traffic before interpreting CTR or retention." },
    { title: "Collect a stronger evidence sample", body: "If impressions or views are low, treat weak rates as uncertain and gather more data before concluding." },
  ];
  const completed = evidence.length - missing.length;
  return (
    <section className="simulation-page coldcase-page">
      <section className="page-heading">
        <div>
          <div className="eyebrow"><span className="eyebrow-line" /> UNDERPERFORMING VIDEO INVESTIGATION</div>
          <h1>Reopen the <em>cold case.</em></h1>
          <p className="page-subtitle">Review the available evidence, find what is missing, and prioritize the next investigation. This is a diagnostic checklist—not a claim about YouTube's private algorithm.</p>
        </div>
        <div className="case-stamp"><span>CASE</span><strong>005</strong><span>REVIEW</span></div>
      </section>
      <section className="panel coldcase-intro">
        <div><span className="panel-kicker">CASE STATUS</span><h3>{completed}/{evidence.length} evidence checks marked reviewed</h3><p>Mark an item reviewed only after you inspect the video or its analytics. Unchecked items become evidence gaps.</p></div>
        <div className="coldcase-progress"><div><span style={{width:`${completed/evidence.length*100}%`}} /></div><strong>{Math.round(completed/evidence.length*100)}%</strong></div>
      </section>
      <div className="coldcase-grid">
        <section className="panel simulation-panel">
          <div className="panel-header"><div><span className="panel-kicker">EVIDENCE / 01</span><h3>Investigation checklist</h3></div><span className="mini-tag">USER REVIEW</span></div>
          <div className="coldcase-checks">{evidence.map(item=><label className="coldcase-check" key={item.key}><input type="checkbox" checked={checks[item.key]} onChange={e=>setChecks(current=>({...current,[item.key]:e.target.checked}))}/><span><strong>{item.title}</strong><small>{item.detail}</small></span><em className={item.priority.toLowerCase()}>{item.priority}</em></label>)}</div>
          <label className="coldcase-notes"><span>Investigator notes</span><textarea value={notes} onChange={e=>setNotes(e.target.value)} placeholder="Record observations from the video or analytics…" rows={4}/></label>
        </section>
        <section className="panel simulation-panel">
          <div className="panel-header"><div><span className="panel-kicker">EVIDENCE / 02</span><h3>Signal audit</h3></div><span className="mini-tag">CURRENT INPUTS</span></div>
          <div className="coldcase-data">{dataFlags.map(flag=><div className="coldcase-data-row" key={flag.label}><div><strong>{flag.label}</strong><small>{flag.note}</small></div><span className={`coldcase-status ${flag.status}`}>{flag.value}</span></div>)}</div>
          <button className="analyze-button coldcase-analyze" onClick={onAnalyze} disabled={loading}>{loading ? "ANALYZING EVIDENCE…" : "RUN VIDEO ANALYSIS →"}</button>
          {result && <div className="coldcase-result"><span className="finding-label">LATEST MODEL RESULT</span><strong>{ranking.score != null ? Number(ranking.score).toFixed(1) : "Analysis complete"}{ranking.score != null ? "/100" : ""}</strong><p>{diagnosis.summary || "Review the findings in Signal Analysis for the current case."}</p></div>}
        </section>
      </div>
      <section className="panel coldcase-actions">
        <div className="panel-header"><div><span className="panel-kicker">LEAD / 03</span><h3>Recommended next investigations</h3></div><span className="mini-tag">PRIORITIZED</span></div>
        {missing.length > 0 && <div className="coldcase-gap"><strong>Evidence gaps ({missing.length})</strong><p>{missing.map(item=>item.title).join(" · ")}. Verify these before making a strong diagnosis.</p></div>}
        <div className="coldcase-action-list">{actions.map((action,index)=><div className="coldcase-action" key={action.title}><span>{String(index+1).padStart(2,"0")}</span><div><strong>{action.title}</strong><p>{action.body}</p></div></div>)}</div>
        <div className="disclaimer"><span>ⓘ</span><p>AlgoScope can prioritize investigation steps from the supplied evidence. It cannot confirm the cause of low performance without reliable analytics and creator review.</p></div>
      </section>
      <footer className="page-footer"><span>ALGOSCOPE — EVERY VIEW HAS A CAUSE.</span><span>REOPEN. REVIEW. REASON.</span></footer>
    </section>
  );
}


function RetentionCliffPage({ video }) {
  const [retention, setRetention] = useState([100, 72, 61, 55, 43, 39, 34, 30]);
  const labels = ["0:00", "0:30", "1:00", "1:30", "2:00", "2:30", "3:00", "3:30"];
  const isImported = video?.data_source === "csv";
  const starts = Number(video?.views_started ?? (isImported ? 0 : video?.views ?? 0));
  const viewersAt30 = video?.viewers_at_30s == null ? null : Number(video.viewers_at_30s);
  const measuredRetention = starts > 0 && viewersAt30 != null && Number.isFinite(viewersAt30)
    ? Math.max(0, Math.min(100, (viewersAt30 / starts) * 100))
    : null;

  // The editable curve is intentionally only a sample experiment. Imported
  // analytics show only checkpoints that are actually present in the CSV.
  const drops = retention.slice(1).map((value, index) => ({
    from: labels[index],
    to: labels[index + 1],
    drop: retention[index] - value,
  }));
  const biggest = drops.reduce((a, b) => b.drop > a.drop ? b : a, drops[0]);
  const points = retention.map((value, index) => `${24 + index * 45},${180 - value * 1.45}`).join(" ");

  return (
    <section className="simulation-page retention-page">
      <section className="page-heading">
        <div>
          <div className="eyebrow"><span className="eyebrow-line" /> AUDIENCE BEHAVIOR INVESTIGATION</div>
          <h1>Find the <em>retention cliff.</em></h1>
          <p className="page-subtitle">Inspect measured audience-retention checkpoints when available. Use the sample experiment only to explore hypothetical curves.</p>
        </div>
        <div className="case-stamp"><span>CASE</span><strong>003</strong><span>LAB</span></div>
      </section>

      {isImported ? (
        <>
          <section className="case-banner">
            <div className="case-banner-left">
              <div className="case-icon">⌄</div>
              <div>
                <div className="case-overline">IMPORTED RETENTION EVIDENCE</div>
                <h2>Measured checkpoint</h2>
                <p>Values below come from the active CSV case. AlgoScope won't fill missing checkpoints with sample data.</p>
              </div>
            </div>
          </section>
          <div className="simulation-grid retention-grid">
            <section className="panel simulation-panel">
              <div className="panel-header">
                <div><span className="panel-kicker">EVIDENCE / 01</span><h3>At 0:30</h3></div>
                <span className="mini-tag">CSV DATA</span>
              </div>
              {measuredRetention == null ? (
                <div className="empty-notes">
                  <h3>30-second retention unavailable</h3>
                  <p>This CSV row needs a viewers-at-30-seconds count and a views-started count to calculate this checkpoint.</p>
                </div>
              ) : (
                <div className="cliff-alert">
                  <span className="finding-label">30-SECOND RETENTION</span>
                  <strong>{measuredRetention.toFixed(1)}%</strong>
                  <p>{Math.round(viewersAt30).toLocaleString()} viewers at 30 seconds ÷ {Math.round(starts).toLocaleString()} views started.</p>
                </div>
              )}
              <div className="disclaimer">
                <span>ⓘ</span>
                <p>0:00 is the starting audience denominator. The CSV currently provides a measured value at 0:30 only.</p>
              </div>
            </section>
            <section className="panel simulation-panel outcome-panel">
              <div className="panel-header">
                <div><span className="panel-kicker">EVIDENCE / 02</span><h3>Retention curve</h3></div>
                <span className="mini-tag">PARTIAL DATA</span>
              </div>
              <div className="empty-notes">
                <h3>Full curve not available</h3>
                <p>There is not enough imported data to identify a steepest drop. Add actual retention percentages at later timestamps to plot a real curve.</p>
              </div>
              <div className="disclaimer">
                <span>ⓘ</span>
                <p>No drop or timestamp is inferred from the single 30-second checkpoint.</p>
              </div>
            </section>
          </div>
        </>
      ) : (
        <>
          <section className="case-banner">
            <div className="case-banner-left"><div className="case-icon">⌄</div><div><div className="case-overline">RETENTION CLUE</div><h2>Where are viewers leaving?</h2><p>Adjust these illustrative checkpoints. They are sample values, not imported YouTube analytics.</p></div></div>
            <button className="secondary-button" onClick={() => setRetention([100,72,61,55,43,39,34,30])}>RESET CURVE</button>
          </section>
          <div className="simulation-grid retention-grid">
            <section className="panel simulation-panel">
              <div className="panel-header"><div><span className="panel-kicker">EXPERIMENT / 01</span><h3>Retention checkpoints</h3></div><span className="mini-tag">SAMPLE INPUT</span></div>
              {retention.slice(1).map((value, index) => <label className="simulation-slider" key={index}><div className="signal-label-row"><span>At {labels[index + 1]}</span><strong>{value}%</strong></div><input type="range" min="0" max={retention[index]} step="1" value={value} onChange={e => setRetention(current => current.map((v,i) => i === index + 1 ? Number(e.target.value) : i > index + 1 ? Math.min(v, Number(e.target.value)) : v))}/><div className="slider-scale"><span>0%</span><span>{retention[index]}% max</span></div></label>)}
            </section>
            <section className="panel simulation-panel outcome-panel">
              <div className="panel-header"><div><span className="panel-kicker">EXPERIMENT / 02</span><h3>Retention curve</h3></div><span className="mini-tag">SAMPLE DATA</span></div>
              <div className="retention-chart"><svg viewBox="0 0 360 205" role="img" aria-label="Illustrative sample audience retention curve"><path d="M24 20 V180 H340" fill="none" stroke="#30343d" strokeWidth="1"/><polyline points={points} fill="none" stroke="#c4f36b" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/>{retention.map((v,i)=><g key={i}><circle cx={24+i*45} cy={180-v*1.45} r="4" fill="#c4f36b"/><text x={24+i*45} y="198" textAnchor="middle" fill="#778092" fontSize="9">{i===0?"0":i}</text></g>)}</svg><div className="slider-scale"><span>START</span><span>CHECKPOINT 7</span></div></div>
              <div className="cliff-alert"><span className="finding-label">STEEPEST SAMPLE DROP</span><strong>-{biggest.drop} pts</strong><p>Between {biggest.from} and {biggest.to}. This result applies only to the editable sample curve.</p></div>
              <div className="disclaimer"><span>ⓘ</span><p>Use this sample experiment to explore hypothetical retention changes; it does not represent the active imported video.</p></div>
            </section>
          </div>
        </>
      )}
    </section>
  );
}

export default App;