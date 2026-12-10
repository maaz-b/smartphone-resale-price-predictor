import { useEffect, useMemo, useState } from 'react';
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
  ScatterChart, Scatter, ZAxis, ReferenceLine,
  BarChart, Bar, Cell,
} from 'recharts';
import '../AdminMonitoring.css';

const BASE = import.meta.env.BASE_URL;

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
    <div className="chart-card">
      <div className="chart-header">
        <h3>{title}</h3>
        {subtitle && <p className="chart-subtitle">{subtitle}</p>}
      </div>
      <div style={{ width: '100%', height }}>
        <ResponsiveContainer>{children}</ResponsiveContainer>
      </div>
    </div>
  );
}

const formatPKR = (v) =>
  `₨ ${Number(v).toLocaleString('en-PK', { maximumFractionDigits: 0 })}`;

export default function AdminMonitoring() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    Promise.all([
      loadJSON('history.json'),
      loadJSON('latest_metrics.json'),
      loadJSON('pred_vs_actual.json'),
      loadJSON('residuals.json'),
      loadJSON('error_by_band.json'),
      loadJSON('feature_importance.json'),
    ])
      .then(([history, latest, predVsActual, residuals, errByBand, featImp]) =>
        setData({ history, latest, predVsActual, residuals, errByBand, featImp }),
      )
      .catch((e) => setError(e.message));
  }, []);

  const historyChartData = useMemo(() => {
    if (!data?.history) return [];
    return data.history.map((r, i) => ({
      run: i + 1,
      mape: Number(r.mape) * 100,
      r2: Number(r.r2),
    }));
  }, [data]);

  if (error) return <div className="admin-monitoring"><p className="error">Error: {error}</p></div>;
  if (!data) return <div className="admin-monitoring"><p>Loading monitoring data…</p></div>;

  const { latest, predVsActual, residuals, errByBand, featImp } = data;

  return (
    <div className="admin-monitoring">
      <header className="mon-header">
        <h1>Model Monitoring</h1>
        <p>Live performance of the production price-prediction model, updated every automated retraining run.</p>
        {latest?.saved_at_utc && (
          <p className="mon-meta">
            Last trained: {String(latest.saved_at_utc).slice(0, 19)} UTC
            &nbsp;·&nbsp; Training samples: {latest.n_samples ?? '—'}
          </p>
        )}
      </header>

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
          <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
          <XAxis dataKey="run" label={{ value: 'Run #', position: 'insideBottom', offset: -4 }} />
          <YAxis yAxisId="left" label={{ value: 'MAPE (%)', angle: -90, position: 'insideLeft' }} />
          <YAxis yAxisId="right" orientation="right" domain={[0, 1]}
                 label={{ value: 'R²', angle: 90, position: 'insideRight' }} />
          <Tooltip formatter={(v, name) => name === 'MAPE (%)' ? `${v.toFixed(2)}%` : Number(v).toFixed(3)} />
          <Legend />
          <Line yAxisId="left" type="monotone" dataKey="mape" name="MAPE (%)"
                stroke="#2563eb" strokeWidth={2.5} dot={{ r: 4 }} />
          <Line yAxisId="right" type="monotone" dataKey="r2" name="R²"
                stroke="#16a34a" strokeWidth={2.5} strokeDasharray="5 4" dot={{ r: 3 }} />
        </LineChart>
      </ChartCard>

      <ChartCard title="Predicted vs. actual price"
                 subtitle="Hold-out sample (500 listings). Points on the dashed line are perfect predictions."
                 height={420}>
        <ScatterChart margin={{ top: 10, right: 20, bottom: 20, left: 10 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
          <XAxis type="number" dataKey="actual" name="Actual (PKR)" scale="log"
                 domain={['auto', 'auto']} tickFormatter={(v) => `${(v / 1000).toFixed(0)}k`}
                 label={{ value: 'Actual price (PKR, log)', position: 'insideBottom', offset: -10 }} />
          <YAxis type="number" dataKey="predicted" name="Predicted (PKR)" scale="log"
                 domain={['auto', 'auto']} tickFormatter={(v) => `${(v / 1000).toFixed(0)}k`}
                 label={{ value: 'Predicted (PKR, log)', angle: -90, position: 'insideLeft' }} />
          <ZAxis range={[30, 30]} />
          <Tooltip formatter={(v, n) => [formatPKR(v), n]} />
          <Scatter data={predVsActual} fill="#2563eb" fillOpacity={0.4} />
          <ReferenceLine segment={[{ x: 5000, y: 5000 }, { x: 500000, y: 500000 }]}
                         stroke="#111827" strokeDasharray="5 4" />
        </ScatterChart>
      </ChartCard>

      <div className="two-col">
        <ChartCard title="Error by price band"
                   subtitle="Absolute percentage error across quintiles.">
          <BarChart data={errByBand}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
            <XAxis dataKey="band" tick={{ fontSize: 11 }} />
            <YAxis tickFormatter={(v) => `${v.toFixed(0)}%`} />
            <Tooltip formatter={(v) => `${v.toFixed(1)}%`} />
            <Legend />
            <Bar dataKey="median" name="Median APE" fill="#2563eb" />
            <Bar dataKey="mean" name="Mean APE" fill="#f59e0b" />
          </BarChart>
        </ChartCard>

        <ChartCard title="Residual distribution"
                   subtitle="Positive = overpredicted, negative = underpredicted.">
          <BarChart data={residuals}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
            <XAxis dataKey="bin" tickFormatter={(v) => `${v.toFixed(0)}%`}
                   interval={Math.ceil(residuals.length / 8)} />
            <YAxis />
            <Tooltip formatter={(v) => [`${v} listings`, 'Count']}
                     labelFormatter={(v) => `Residual ≈ ${Number(v).toFixed(1)}%`} />
            <ReferenceLine x={0} stroke="#111827" strokeDasharray="3 3" />
            <Bar dataKey="count">
              {residuals.map((r, i) => (
                <Cell key={i} fill={r.bin >= 0 ? '#dc2626' : '#2563eb'} fillOpacity={0.75} />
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
          <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" horizontal={false} />
          <XAxis type="number" />
          <YAxis type="category" dataKey="feature" width={90} tick={{ fontSize: 12 }} />
          <Tooltip formatter={(v) => v.toFixed(4)} />
          <Bar dataKey="importance" fill="#7c3aed" radius={[0, 4, 4, 0]} />
        </BarChart>
      </ChartCard>

      <footer className="mon-footer">
        <p>
          Source: <code>public/data/*.json</code>, refreshed by the weekly retraining
          workflow. Charts render from pre-computed exports — no live inference.
        </p>
      </footer>
    </div>
  );
}
