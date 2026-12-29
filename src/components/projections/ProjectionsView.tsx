import React, { useEffect, useState } from "react";
import { Calculator } from "lucide-react";

import { kamiApi } from "../../api/kamiApi";
import { useKamiStore } from "../../store/useKamiStore";
import type { PortfolioProjectionReport, SimulationResult } from "../../types/kami";
import { formatBrl, formatPct } from "../chart/geometry";

export const ProjectionsView: React.FC = () => {
  const { setErrorMessage, setSyncMessage } = useKamiStore();
  const [horizon, setHorizon] = useState(12);
  const [report, setReport] = useState<PortfolioProjectionReport | null>(null);
  const [loading, setLoading] = useState(false);

  // Simulador para Watchlist / Novo Aporte
  const [simAssetId, setSimAssetId] = useState<number | null>(null);
  const [simQty, setSimQty] = useState("100");
  const [simPrice, setSimPrice] = useState("");
  const [simResult, setSimResult] = useState<SimulationResult | null>(null);

  const load = async (h: number) => {
    setLoading(true);
    try {
      const r = await kamiApi.getPortfolioProjections(h);
      setReport(r);
      if (!simAssetId && r.assets.length > 0) {
        const first = r.assets.find((a) => a.is_watchlist) ?? r.assets[0];
        setSimAssetId(first.asset_id);
        setSimPrice(first.last_price);
      }
    } catch (err) {
      setErrorMessage(String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load(horizon);
  }, [horizon]);

  const handleSimulate = async () => {
    if (!simAssetId) return;
    try {
      const res = await kamiApi.simulateWatchlistBuy(simAssetId, simQty, simPrice);
      setSimResult(res);
    } catch (err) {
      setErrorMessage(String(err));
    }
  };

  const handleSaveBaseScenario = async (assetId: number, target: string, dps: string) => {
    try {
      await kamiApi.upsertProfitScenario({
        asset_id: assetId,
        scenario_name: "Base",
        target_price: target,
        expected_annual_dps: dps,
        horizon_months: horizon,
      });
      setSyncMessage("Cenário Base salvo.");
      await load(horizon);
    } catch (err) {
      setErrorMessage(String(err));
    }
  };

  const maxMonth = Math.max(
    ...(report?.monthly_calendar.map((m) => Number(m.total_net)) ?? [0]),
    1,
  );

  return (
    <div className="page-view">
      <div className="page-header">
        <div>
          <h2 className="page-title">Projeção de Lucros &amp; Proventos</h2>
          <span style={{ color: "var(--text-secondary)", fontSize: 12 }}>
            Ganho patrimonial + Dividendos, JCP (líquido de 15% IR) e Rendimentos de FII.
          </span>
        </div>
        <div style={{ display: "flex", gap: 6 }}>
          {[12, 24, 60].map((m) => (
            <button
              key={m}
              className={`btn btn-sm ${horizon === m ? "btn-primary" : ""}`}
              onClick={() => setHorizon(m)}
            >
              {m} meses
            </button>
          ))}
        </div>
      </div>

      {loading && !report ? (
        <div className="empty-state">Calculando projeções...</div>
      ) : !report ? null : (
        <>
          <div className="kpi-grid">
            <div className="kpi-card">
              <span className="kpi-label">Renda Anual Est. (Base Líq.)</span>
              <span className="kpi-value pos">
                {formatBrl(report.projected_annual_income_base_net)}
              </span>
              <span style={{ fontSize: 11, color: "var(--text-secondary)" }}>
                Média {formatBrl(report.projected_monthly_avg_base_net)} / mês
              </span>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">Ganho Patrimonial Est. (Base)</span>
              <span
                className={`kpi-value ${
                  Number(report.projected_period_capital_gain_base) >= 0 ? "pos" : "neg"
                }`}
              >
                {formatBrl(report.projected_period_capital_gain_base)}
              </span>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">Retorno Total ({horizon}M Base)</span>
              <span
                className={`kpi-value ${
                  Number(report.projected_period_total_return_base) >= 0 ? "pos" : "neg"
                }`}
              >
                {formatBrl(report.projected_period_total_return_base)}
              </span>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">Proventos já Acumulados</span>
              <span className="kpi-value pos">
                {formatBrl(report.total_accrued_dividends_net)}
              </span>
            </div>
          </div>

          {/* Calendário mensal de proventos projetados */}
          <div className="card">
            <div
              style={{
                padding: "10px 14px",
                borderBottom: "1px solid var(--border)",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <strong style={{ fontSize: 12 }}>Calendário Mensal Estimado (Líquido)</strong>
              <div style={{ display: "flex", gap: 12, fontSize: 11, color: "var(--text-secondary)" }}>
                <span><span style={{ color: "#26a69a" }}>■</span> Dividendos</span>
                <span><span style={{ color: "#f59e0b" }}>■</span> JCP (líq.)</span>
                <span><span style={{ color: "#2962ff" }}>■</span> FIIs</span>
              </div>
            </div>
            <div className="bar-chart">
              {report.monthly_calendar.map((m) => {
                const divV = Number(m.dividends_net);
                const jcpV = Number(m.jcp_net);
                const fiiV = Number(m.fii_income_net);
                const tot = divV + jcpV + fiiV;
                const pctH = Math.min(100, (tot / maxMonth) * 100);
                return (
                  <div key={m.month} className="bar-col" title={`${m.label}: ${formatBrl(tot)}`}>
                    <span style={{ fontSize: 10, color: "var(--text-secondary)" }}>
                      {tot > 0 ? tot.toFixed(0) : ""}
                    </span>
                    <div className="bar-stack" style={{ height: `${Math.max(2, pctH)}%` }}>
                      <div style={{ background: "#26a69a", flexGrow: divV || 0 }} />
                      <div style={{ background: "#f59e0b", flexGrow: jcpV || 0 }} />
                      <div style={{ background: "#2962ff", flexGrow: fiiV || 0 }} />
                    </div>
                    <span style={{ fontSize: 11, color: "var(--text-secondary)" }}>{m.label}</span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Tabela de cenários por ativo */}
          <div className="card">
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Ativo</th>
                    <th>Status</th>
                    <th className="num">Preço Atual</th>
                    <th className="num">DPS 12M (Líq.)</th>
                    <th className="num">Conservador</th>
                    <th className="num">Base (Alvo / Retorno)</th>
                    <th className="num">Otimista</th>
                    <th className="num">YoC Base</th>
                    <th>Ajuste Rápido</th>
                  </tr>
                </thead>
                <tbody>
                  {report.assets.map((a) => {
                    const cons = a.scenarios.find((s) => s.scenario_name === "Conservador");
                    const base = a.scenarios.find((s) => s.scenario_name === "Base");
                    const opt = a.scenarios.find((s) => s.scenario_name === "Otimista");
                    return (
                      <tr key={a.asset_id}>
                        <td>
                          <span className="ticker">{a.ticker}</span>
                        </td>
                        <td>
                          {a.is_watchlist ? (
                            <span className="badge badge-watch">WATCH (1 cota)</span>
                          ) : (
                            <span className="badge badge-bull">{a.quantity} cotas</span>
                          )}
                        </td>
                        <td className="num">{formatBrl(a.last_price)}</td>
                        <td className="num">{formatBrl(a.ttm_dps_net)}</td>
                        <td className="num">
                          {cons ? formatBrl(cons.projected_total_return) : "—"}
                        </td>
                        <td className="num">
                          {base
                            ? `${formatBrl(base.target_price)} → ${formatBrl(base.projected_total_return)}`
                            : "—"}
                        </td>
                        <td className="num">
                          {opt ? formatBrl(opt.projected_total_return) : "—"}
                        </td>
                        <td className="num">{formatPct(base?.projected_yoc_pct ?? base?.projected_dy_pct)}</td>
                        <td>
                          <button
                            className="btn btn-sm"
                            onClick={() =>
                              handleSaveBaseScenario(
                                a.asset_id,
                                base?.target_price ?? a.last_price,
                                a.ttm_dps_gross,
                              )
                            }
                          >
                            Fixar Base
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Simulador de Aporte / Watchlist */}
          {report.assets.length > 0 && (
            <div className="card" style={{ padding: 14 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
                <Calculator size={16} />
                <strong>Simulador de Compra (ideal para ativos de acompanhamento)</strong>
              </div>
              <div className="form-grid" style={{ gridTemplateColumns: "1fr 1fr 1fr auto" }}>
                <div className="field">
                  <label>Ativo</label>
                  <select
                    value={simAssetId ?? ""}
                    onChange={(e) => {
                      const id = Number(e.target.value);
                      setSimAssetId(id);
                      const found = report.assets.find((x) => x.asset_id === id);
                      if (found) setSimPrice(found.last_price);
                    }}
                  >
                    {report.assets.map((a) => (
                      <option key={a.asset_id} value={a.asset_id}>
                        {a.ticker} {a.is_watchlist ? "(Acompanhamento)" : ""}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label>Quantidade a Simular</label>
                  <input value={simQty} onChange={(e) => setSimQty(e.target.value)} />
                </div>
                <div className="field">
                  <label>Preço de Compra (R$)</label>
                  <input value={simPrice} onChange={(e) => setSimPrice(e.target.value)} />
                </div>
                <div className="field" style={{ justifyContent: "flex-end" }}>
                  <button className="btn btn-primary" onClick={handleSimulate}>
                    Simular
                  </button>
                </div>
              </div>
              {simResult && (
                <div className="kpi-grid" style={{ marginTop: 12 }}>
                  <div className="kpi-card">
                    <span className="kpi-label">Aporte Estimado</span>
                    <span className="kpi-value">{formatBrl(simResult.simulated_cost)}</span>
                  </div>
                  <div className="kpi-card">
                    <span className="kpi-label">Renda Anual Est. (Líq.)</span>
                    <span className="kpi-value pos">
                      {formatBrl(simResult.estimated_annual_income_net)}
                    </span>
                  </div>
                  <div className="kpi-card">
                    <span className="kpi-label">DY Estimado</span>
                    <span className="kpi-value">{formatPct(simResult.estimated_dy_pct)}</span>
                  </div>
                  <div className="kpi-card">
                    <span className="kpi-label">Novo Peso na Carteira</span>
                    <span className="kpi-value">{formatPct(simResult.new_portfolio_weight_pct)}</span>
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
};
