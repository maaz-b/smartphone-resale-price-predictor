import { useEffect, useMemo, useState } from 'react';
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
  ScatterChart, Scatter, ZAxis, ReferenceLine,
  BarChart, Bar, Cell,
} from 'recharts';
import '../AdminMonitoring.css';

const BASE = import.meta.env.BASE_URL;

// Chart palette — matches the ResaleIQ dark theme
const C = {
  accent:   '#3dd6f5',   // cyan primary
  positive: '#34d399',   // green
  danger:   '#ff6b85',   // red
  purple:   '#9b5cff',   // brand purple
  gold:     '#f5c451',   // amber
  text:     '#e6ebff',
  muted:    '#9aa4c8',
  grid:     'rgba(120, 140, 190, 0.15)',
  panel:    '#0f1330',
  border:   'rgba(120, 140, 190, 0.22)',
};

const tooltipStyle = {
  background: 'rgba(15, 19, 48, 0.96)',
  border: `1px solid ${C.border}`,
  borderRadius: 10,
  color: C.text,
  fontSize: 13,
  padding: '8px 12px',
  boxShadow: '0 16px 40px -12px rgba(0, 0, 0, 0.8)',
};
const labelStyle = { color: C.muted, fontSize: 12, marginBottom: 4 };

const loadJSON = (name) =>
  fetch(`${BASE}data/${name}`).then((r) => {
    if (!r.ok) throw new Error(`Failed to load ${name}: ${r.status}`);
    return r.json();
  });

function KpiCard({ label, value, sublabel, tone = 'neutral' }) {
  return (
    <div className={`kpi-card kpi-${tone}`}>
      <div className="kpi-label">{label}</div>
      <div className="kpi-value">{value}</div>
      {sublabel && <div className="kpi-sublabel">{sublabel}</div>}
    </div>
  );
}

function ChartCard({ title, subtitle, children, height = 320 }) {
  return (
    <div className="card chart-card">
      <div className="chart-header">
        <h3>{title}</h3>
        {subtitle && <p className="chart-subtitle">{subtitle}</p>}
      </div>
      <div className="chart-body" style={{ height }}>
        <ResponsiveContainer>{children}</ResponsiveContainer>
      </div>
    </div>
  );
}

const formatPKR = (v) =>
  `₨ ${Number(v).toLocaleString('en-PK', { maximumFractionDigits: 0 })}`;

export default function AdminMonitoring({ onBack }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    Promise.allSettled([
      loadJSON('history.json'),
      loadJSON('latest_metrics.json'),
      loadJSON('pred_vs_actual.json'),
      loadJSON('residuals.json'),
      loadJSON('error_by_band.json'),
      loadJSON('feature_importance.json'),
    ]).then((results) => {
      const get = (i, fb) => (results[i].status === 'fulfilled' ? results[i].value : fb);
      setData({
        history:      get(0, []),
        latest:       get(1, {}),
        predVsActual: get(2, []),
        residuals:    get(3, []),
        errByBand:    get(4, []),
        featImp:      get(5, []),
      });
      // surface the first failure (if any) as a soft banner, not a hard error
      const failed = results.find((r) => r.status === 'rejected');
      if (failed) setError(failed.reason?.message || 'Some data failed to load');
    });
  }, []);

  const historyChartData = useMemo(() => {
    if (!data?.history) return [];
    return data.history.map((r, i) => ({
      run: i + 1,
      mape: Number(r.mape) * 100,
      r2: Number(r.r2),
    }));
  }, [data]);

  if (!data) {
    return (
      <div className="screen">
        <div className="backdrop backdrop-form" />
        <div className="container mon-page">
          <p className="mon-loading">Loading monitoring data…</p>
        </div>
      </div>
    );
  }

  const { latest, predVsActual, residuals, errByBand, featImp } = data;

  return (
    <div className="screen">
      <div className="backdrop backdrop-form" />

      <div className="container mon-page">
        <header className="header mon-nav">
          <button className="logo" onClick={onBack} type="button">
            <span className="logo-mark" />
            Resale<span className="logo-accent">IQ</span>
          </button>
          <button className="btn2 mon-back" onClick={onBack} type="button">
            ← Back
          </button>
        </header>

        <div className="mon-inner">
          <div className="page-head">
            <h1 className="page-title">Model Monitoring</h1>
            <p className="page-lead">
              Live performance of the production price-prediction model, updated every automated retraining run.
            </p>
            {latest?.saved_at_utc && (
              <p className="mon-meta">
                Last trained: {String(latest.saved_at_utc).slice(0, 19)} UTC
                &nbsp;·&nbsp; Training samples: {latest.n_samples ?? '—'}
              </p>
            )}
          </div>

          {error && (
            <div className="mon-warn">
              ⚠ {error} — showing what loaded.
            </div>
          )}

          <section className="kpi-grid">
            <KpiCard label="MAPE" value={`${(Number(latest.mape) * 100).toFixed(1)}%`}
                     sublabel="Mean absolute % error"
                     tone={Number(latest.mape) < 0.20 ? 'good' : 'warn'} />
            <KpiCard label="MAE" value={formatPKR(latest.mae)} sublabel="Mean absolute error" />
            <KpiCard label="R²" value={Number(latest.r2).toFixed(3)}
                     sublabel="Coefficient of determination"
                     tone={Number(latest.r2) > 0.85 ? 'good' : 'warn'} />
            <KpiCard label="RMSE" value={formatPKR(latest.rmse)} sublabel="Root mean squared error" />
          </section>

          <ChartCard title="Performance across retraining runs"
                     subtitle="MAPE (left axis) and R² (right axis) since project inception."
                     height={340}>
            <LineChart data={historyChartData} margin={{ top: 10, right: 40, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={C.grid} />
              <XAxis dataKey="run" stroke={C.muted}
                     label={{ value: 'Run #', position: 'insideBottom', offset: -4, fill: C.muted }} />
              <YAxis yAxisId="left" stroke={C.muted}
                     label={{ value: 'MAPE (%)', angle: -90, position: 'insideLeft', fill: C.muted }} />
              <YAxis yAxisId="right" orientation="right" domain={[0, 1]} stroke={C.muted}
                     label={{ value: 'R²', angle: 90, position: 'insideRight', fill: C.muted }} />
              <Tooltip contentStyle={tooltipStyle} labelStyle={labelStyle} itemStyle={{ color: C.text }}
                       formatter={(v, name) => name === 'MAPE (%)' ? `${v.toFixed(2)}%` : Number(v).toFixed(3)} />
              <Legend wrapperStyle={{ color: C.text, fontSize: 13 }} />
              <Line yAxisId="left" type="monotone" dataKey="mape" name="MAPE (%)"
                    stroke={C.accent} strokeWidth={2.5} dot={{ r: 4, fill: C.accent }} />
              <Line yAxisId="right" type="monotone" dataKey="r2" name="R²"
                    stroke={C.positive} strokeWidth={2.5} strokeDasharray="5 4"
                    dot={{ r: 3, fill: C.positive }} />
            </LineChart>
          </ChartCard>

          <ChartCard title="Predicted vs. actual price"
                     subtitle="Hold-out sample (500 listings). Points on the dashed line are perfect predictions."
                     height={420}>
            <ScatterChart margin={{ top: 10, right: 20, bottom: 20, left: 10 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={C.grid} />
              <XAxis type="number" dataKey="actual" name="Actual (PKR)" scale="log"
                     domain={['auto', 'auto']} stroke={C.muted}
                     tickFormatter={(v) => `${(v / 1000).toFixed(0)}k`}
                     label={{ value: 'Actual price (PKR, log)', position: 'insideBottom', offset: -10, fill: C.muted }} />
              <YAxis type="number" dataKey="predicted" name="Predicted (PKR)" scale="log"
                     domain={['auto', 'auto']} stroke={C.muted}
                     tickFormatter={(v) => `${(v / 1000).toFixed(0)}k`}
                     label={{ value: 'Predicted (PKR, log)', angle: -90, position: 'insideLeft', fill: C.muted }} />
              <ZAxis range={[30, 30]} />
              <Tooltip contentStyle={tooltipStyle} labelStyle={labelStyle} itemStyle={{ color: C.text }}
                       formatter={(v, n) => [formatPKR(v), n]} />
              <Scatter data={predVsActual} fill={C.accent} fillOpacity={0.45} />
              <ReferenceLine segment={[{ x: 5000, y: 5000 }, { x: 500000, y: 500000 }]}
                             stroke={C.muted} strokeDasharray="5 4" />
            </ScatterChart>
          </ChartCard>

          <div className="two-col">
            <ChartCard title="Error by price band"
                       subtitle="Absolute percentage error across quintiles.">
              <BarChart data={errByBand}>
                <CartesianGrid strokeDasharray="3 3" stroke={C.grid} />
                <XAxis dataKey="band" tick={{ fontSize: 11, fill: C.muted }} stroke={C.muted} />
                <YAxis stroke={C.muted} tickFormatter={(v) => `${v.toFixed(0)}%`} />
                <Tooltip contentStyle={tooltipStyle} labelStyle={labelStyle} itemStyle={{ color: C.text }}
                         formatter={(v) => `${v.toFixed(1)}%`} />
                <Legend wrapperStyle={{ color: C.text, fontSize: 13 }} />
                <Bar dataKey="median" name="Median APE" fill={C.accent} radius={[4, 4, 0, 0]} />
                <Bar dataKey="mean"   name="Mean APE"   fill={C.gold}   radius={[4, 4, 0, 0]} />
              </BarChart>
            </ChartCard>

            <ChartCard title="Residual distribution"
                       subtitle="Positive = overpredicted, negative = underpredicted.">
              <BarChart data={residuals}>
                <CartesianGrid strokeDasharray="3 3" stroke={C.grid} />
                <XAxis dataKey="bin" stroke={C.muted}
                       tickFormatter={(v) => `${v.toFixed(0)}%`}
                       interval={Math.ceil(residuals.length / 8)} />
                <YAxis stroke={C.muted} />
                <Tooltip contentStyle={tooltipStyle} labelStyle={labelStyle} itemStyle={{ color: C.text }}
                         formatter={(v) => [`${v} listings`, 'Count']}
                         labelFormatter={(v) => `Residual ≈ ${Number(v).toFixed(1)}%`} />
                <ReferenceLine x={0} stroke={C.muted} strokeDasharray="3 3" />
                <Bar dataKey="count">
                  {residuals.map((r, i) => (
                    <Cell key={i} fill={r.bin >= 0 ? C.danger : C.accent} fillOpacity={0.8} />
                  ))}
                </Bar>
              </BarChart>
            </ChartCard>
          </div>

          <ChartCard title="Feature importance"
                     subtitle="Permutation importance on the hold-out set."
                     height={420}>
            <BarChart data={featImp} layout="vertical"
                      margin={{ top: 10, right: 40, left: 100, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={C.grid} horizontal={false} />
              <XAxis type="number" stroke={C.muted} />
              <YAxis type="category" dataKey="feature" width={90}
                     tick={{ fontSize: 12, fill: C.muted }} stroke={C.muted} />
              <Tooltip contentStyle={tooltipStyle} labelStyle={labelStyle} itemStyle={{ color: C.text }}
                       formatter={(v) => v.toFixed(4)} />
              <Bar dataKey="importance" fill={C.purple} radius={[0, 4, 4, 0]} />
            </BarChart>
          </ChartCard>

          <footer className="mon-footer">
            <p>
              Source: <code>public/data/*.json</code>, refreshed by the weekly retraining
              workflow. Charts render from pre-computed exports — no live inference.
            </p>
          </footer>
        </div>
      </div>
    </div>
  );
}
