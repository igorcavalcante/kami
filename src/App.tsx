import React, { useEffect, useState } from "react";
import {
  Briefcase,
  CandlestickChart,
  Info,
  Layers,
  Plus,
  TrendingUp,
  X,
} from "lucide-react";

import { useKamiStore, type AppTab } from "./store/useKamiStore";
import { ChartWorkspace } from "./components/chart/ChartWorkspace";
import { PortfolioView } from "./components/portfolio/PortfolioView";
import { ProjectionsView } from "./components/projections/ProjectionsView";
import { SnapshotsView } from "./components/snapshots/SnapshotsView";
import { formatBrl, formatPct } from "./components/chart/geometry";

const TABS: Array<{ id: AppTab; label: string; icon: React.ReactNode }> = [
  { id: "chart", label: "Gráfico", icon: <CandlestickChart size={15} /> },
  { id: "portfolio", label: "Carteira", icon: <Briefcase size={15} /> },
  { id: "projections", label: "Projeções", icon: <TrendingUp size={15} /> },
  { id: "snapshots", label: "Estudos", icon: <Layers size={15} /> },
];

export const App: React.FC = () => {
  const {
    activeTab,
    portfolio,
    selectedAssetId,
    syncMessage,
    errorMessage,
    setActiveTab,
    setSelectedAssetId,
    setSyncMessage,
    setErrorMessage,
    refreshPortfolio,
  } = useKamiStore();
  const [showAbout, setShowAbout] = useState(false);

  useEffect(() => {
    refreshPortfolio();
  }, [refreshPortfolio]);

  // Limpa notificações automaticamente após alguns segundos
  useEffect(() => {
    if (!syncMessage) return;
    const id = window.setTimeout(() => setSyncMessage(null), 5000);
    return () => window.clearTimeout(id);
  }, [syncMessage, setSyncMessage]);

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-dot" />
          <span>Kami</span>
          <span className="badge">B3</span>
        </div>

        <nav className="nav-tabs">
          {TABS.map((t) => (
            <button
              key={t.id}
              className={`nav-tab ${activeTab === t.id ? "active" : ""}`}
              onClick={() => setActiveTab(t.id)}
            >
              {t.icon}
              <span>{t.label}</span>
            </button>
          ))}
        </nav>

        <div className="topbar-right">
          {errorMessage && (
            <button
              className="status-pill error"
              title={errorMessage}
              onClick={() => setErrorMessage(null)}
            >
              {errorMessage}
            </button>
          )}
          {!errorMessage && syncMessage && (
            <span className="status-pill">{syncMessage}</span>
          )}
        </div>
      </header>

      <div className="app-body">
        <aside className="sidebar">
          <div className="sidebar-header">
            <span>Ativos ({portfolio.length})</span>
            <button
              className="btn-icon"
              title="Gerenciar ativos na carteira"
              onClick={() => setActiveTab("portfolio")}
            >
              <Plus size={14} />
            </button>
          </div>
          <div className="asset-list">
            {portfolio.length === 0 ? (
              <div style={{ padding: 12, color: "var(--text-secondary)", fontSize: 12 }}>
                Nenhum ativo cadastrado. Vá em <strong>Carteira</strong> para adicionar tickers B3.
              </div>
            ) : (
              portfolio.map((row) => {
                const isWatch = Number(row.position.quantity) === 0;
                const chg = row.day_change_pct ?? 0;
                return (
                  <button
                    key={row.asset.id}
                    className={`asset-item ${
                      selectedAssetId === row.asset.id ? "active" : ""
                    }`}
                    onClick={() => setSelectedAssetId(row.asset.id)}
                  >
                    <div className="asset-item-top">
                      <span className="ticker">{row.asset.ticker}</span>
                      <span className="price-mono">
                        {formatBrl(row.last_price)}
                      </span>
                    </div>
                    <div className="asset-item-sub">
                      <span>
                        {isWatch ? (
                          <span className="badge badge-watch">WATCH</span>
                        ) : (
                          `${row.position.quantity} cotas`
                        )}
                      </span>
                      <span className={chg >= 0 ? "pos" : "neg"}>
                        {formatPct(row.day_change_pct)}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
          <div className="sidebar-footer">
            <span>Kami v0.1.0 • GPLv3</span>
            <button
              className="btn-icon"
              title="Sobre, Licença GPLv3 e Créditos de Terceiros"
              onClick={() => setShowAbout(true)}
            >
              <Info size={14} />
            </button>
          </div>
        </aside>

        <main style={{ minHeight: 0, height: "100%", overflow: "hidden" }}>
          {activeTab === "chart" && <ChartWorkspace />}
          {activeTab === "portfolio" && <PortfolioView />}
          {activeTab === "projections" && <ProjectionsView />}
          {activeTab === "snapshots" && <SnapshotsView />}
        </main>
      </div>

      {showAbout && (
        <div className="modal-backdrop">
          <div className="modal">
            <div className="modal-header">
              <h3>Sobre o Kami &amp; Avisos Legais</h3>
              <button className="btn-icon" onClick={() => setShowAbout(false)}>
                <X size={16} />
              </button>
            </div>
            <div className="modal-body" style={{ fontSize: 12, lineHeight: 1.55 }}>
              <p style={{ margin: 0 }}>
                <strong>Kami v0.1.0</strong> — Sistema Desktop de Análise Gráfica e Gestão de Carteira B3.
                <br />
                Copyright &copy; 2026 Kami Contributors.
              </p>
              <p style={{ margin: 0, color: "var(--text-secondary)" }}>
                Este programa é um software livre licenciado sob a{" "}
                <strong>GNU General Public License v3.0 ou posterior (GPL-3.0-or-later)</strong>.
                Este software é distribuído <strong>SEM NENHUMA GARANTIA</strong>, nem mesmo a garantia
                implícita de comercialização ou adequação a uma finalidade específica. Consulte os
                arquivos <code>LICENSE</code>, <code>NOTICE</code> e{" "}
                <code>THIRD_PARTY_LICENSES.md</code> do projeto.
              </p>
              <p style={{ margin: 0, color: "var(--text-secondary)" }}>
                <strong>Atribuição de Gráficos:</strong> a visualização de gráficos financeiros é
                desenvolvida com <strong>TradingView Lightweight Charts™</strong>, criado por{" "}
                <a
                  href="https://www.tradingview.com/"
                  target="_blank"
                  rel="noreferrer"
                  style={{ color: "#70a5ff" }}
                >
                  TradingView, Inc. (https://www.tradingview.com/)
                </a>{" "}
                e licenciado sob a <em>Apache License, Version 2.0</em>.
              </p>
              <p style={{ margin: 0, color: "var(--text-secondary)" }}>
                <strong>Aviso Financeiro:</strong> dados, indicadores e projeções exibidos têm caráter
                exclusivamente informativo e educacional, não constituindo recomendação de investimento.
              </p>
            </div>
            <div className="modal-footer">
              <button className="btn btn-primary" onClick={() => setShowAbout(false)}>
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
export default App;
