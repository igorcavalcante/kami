import React, { useEffect, useMemo, useState } from "react";
import { CheckCircle2, Eye, Layers, Trash2, X } from "lucide-react";

import { kamiApi } from "../../api/kamiApi";
import { useKamiStore } from "../../store/useKamiStore";
import type {
  ChartRange,
  ChartSnapshot,
  SnapshotDetail,
  SnapshotEvaluation,
  SnapshotStatus,
} from "../../types/kami";
import {
  formatBrl,
  formatCandleIntervalLabel,
  formatPct,
} from "../chart/geometry";

export const SnapshotsView: React.FC = () => {
  const {
    setActiveTab,
    setSelectedAssetId,
    setTimeframeDirect,
    setOverlaySnapshot,
    setErrorMessage,
  } = useKamiStore();

  const [snapshots, setSnapshots] = useState<ChartSnapshot[]>([]);
  const [filterStatus, setFilterStatus] = useState<SnapshotStatus | "ALL">("ALL");
  const [detail, setDetail] = useState<SnapshotDetail | null>(null);
  const [evaluation, setEvaluation] = useState<SnapshotEvaluation | null>(null);

  const load = async () => {
    try {
      const list = await kamiApi.listSnapshots(
        null,
        filterStatus === "ALL" ? null : filterStatus,
      );
      setSnapshots(list);
    } catch (err) {
      setErrorMessage(String(err));
    }
  };

  useEffect(() => {
    load();
  }, [filterStatus]);

  const stats = useMemo(() => {
    const closed = snapshots.filter(
      (s) => s.outcome_status === "HIT" || s.outcome_status === "INVALIDATED",
    );
    const hits = closed.filter((s) => s.outcome_status === "HIT").length;
    return {
      total: snapshots.length,
      open: snapshots.filter((s) => s.outcome_status === "OPEN").length,
      hits,
      closed: closed.length,
      winRate: closed.length > 0 ? (hits / closed.length) * 100 : null,
    };
  }, [snapshots]);

  const openDetail = async (snap: ChartSnapshot) => {
    try {
      const [d, ev] = await Promise.all([
        kamiApi.getSnapshotDetail(snap.id),
        kamiApi.evaluateSnapshot(snap.id, null),
      ]);
      setDetail(d);
      setEvaluation(ev);
      await load();
    } catch (err) {
      setErrorMessage(String(err));
    }
  };

  const handleOverlayOnChart = async (snap: ChartSnapshot) => {
    try {
      const d = await kamiApi.getSnapshotDetail(snap.id);
      let savedRange: ChartRange | undefined;
      try {
        const parsed = JSON.parse(snap.indicators_state_json) as {
          range?: ChartRange;
        };
        if (parsed && parsed.range) savedRange = parsed.range;
      } catch {
        savedRange = undefined;
      }
      setSelectedAssetId(snap.asset_id);
      setTimeframeDirect(snap.interval, savedRange);
      setOverlaySnapshot(d);
      setActiveTab("chart");
    } catch (err) {
      setErrorMessage(String(err));
    }
  };

  const handleSetStatus = async (status: SnapshotStatus) => {
    if (!detail) return;
    try {
      const ev = await kamiApi.evaluateSnapshot(detail.snapshot.id, status);
      setEvaluation(ev);
      setDetail({ ...detail, snapshot: ev.snapshot });
      await load();
    } catch (err) {
      setErrorMessage(String(err));
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await kamiApi.deleteSnapshot(id);
      if (detail?.snapshot.id === id) setDetail(null);
      await load();
    } catch (err) {
      setErrorMessage(String(err));
    }
  };

  return (
    <div className="page-view">
      <div className="page-header">
        <div>
          <h2 className="page-title">Estudos Salvos (Snapshots)</h2>
          <span style={{ color: "var(--text-secondary)", fontSize: 12 }}>
            Revise suas linhas, teses e alvos para medir se suas análises gráficas deram certo.
          </span>
        </div>
        <div style={{ display: "flex", gap: 6 }}>
          {(["ALL", "OPEN", "HIT", "INVALIDATED", "EXPIRED"] as const).map((st) => (
            <button
              key={st}
              className={`btn btn-sm ${filterStatus === st ? "btn-primary" : ""}`}
              onClick={() => setFilterStatus(st)}
            >
              {st === "ALL"
                ? "Todos"
                : st === "OPEN"
                  ? "Em Aberto"
                  : st === "HIT"
                    ? "Acertou"
                    : st === "INVALIDATED"
                      ? "Stop/Erro"
                      : "Expirado"}
            </button>
          ))}
        </div>
      </div>

      <div className="kpi-grid">
        <div className="kpi-card">
          <span className="kpi-label">Total de Estudos</span>
          <span className="kpi-value">{stats.total}</span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">Em Aberto</span>
          <span className="kpi-value">{stats.open}</span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">Acertos / Encerrados</span>
          <span className="kpi-value pos">
            {stats.hits} / {stats.closed}
          </span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">Taxa de Assertividade</span>
          <span className="kpi-value">{formatPct(stats.winRate)}</span>
        </div>
      </div>

      {snapshots.length === 0 ? (
        <div className="card empty-state">
          <Layers size={32} />
          <strong>Nenhum estudo salvo ainda</strong>
          <span>
            Desenhe suas linhas no gráfico e clique em &ldquo;Salvar Estudo&rdquo; para acompanhar a evolução.
          </span>
        </div>
      ) : (
        <div className="snap-grid">
          {snapshots.map((s) => (
            <div key={s.id} className="snap-card">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                  <span className="ticker">{s.ticker}</span>
                  <span className="badge">
                    {formatCandleIntervalLabel(s.interval)}
                  </span>
                </div>
                <span
                  className={`badge ${
                    s.outcome_status === "HIT"
                      ? "badge-bull"
                      : s.outcome_status === "INVALIDATED"
                        ? "badge-bear"
                        : "badge-blue"
                  }`}
                >
                  {s.outcome_status}
                </span>
              </div>
              <strong>{s.title}</strong>
              <span style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                {s.thesis || "Sem observações."}
              </span>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: "var(--text-secondary)" }}>
                <span>Ref: {formatBrl(s.ref_price)}</span>
                <span>Alvo: {formatBrl(s.target_price)}</span>
                <span>Stop: {formatBrl(s.stop_price)}</span>
              </div>
              <div style={{ display: "flex", gap: 6, marginTop: 4 }}>
                <button className="btn btn-sm btn-primary" onClick={() => handleOverlayOnChart(s)}>
                  <Layers size={13} /> Sobrepor
                </button>
                <button className="btn btn-sm" onClick={() => openDetail(s)}>
                  <Eye size={13} /> Avaliar
                </button>
                <button className="btn-icon" onClick={() => handleDelete(s.id)} title="Excluir">
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {detail && (
        <div className="modal-backdrop">
          <div className="modal wide">
            <div className="modal-header">
              <h3>
                Revisão: {detail.snapshot.ticker} — {detail.snapshot.title}
              </h3>
              <button className="btn-icon" onClick={() => setDetail(null)}>
                <X size={16} />
              </button>
            </div>
            <div className="modal-body">
              {detail.preview_base64 && (
                <img
                  src={detail.preview_base64}
                  alt="Snapshot salvo"
                  className="snap-preview"
                />
              )}
              {evaluation && (
                <div className="kpi-grid">
                  <div className="kpi-card">
                    <span className="kpi-label">Preço Atual</span>
                    <span className="kpi-value">{formatBrl(evaluation.current_price)}</span>
                  </div>
                  <div className="kpi-card">
                    <span className="kpi-label">Variação desde o Estudo</span>
                    <span
                      className={`kpi-value ${
                        (evaluation.change_pct ?? 0) >= 0 ? "pos" : "neg"
                      }`}
                    >
                      {formatPct(evaluation.change_pct)}
                    </span>
                  </div>
                  <div className="kpi-card">
                    <span className="kpi-label">Melhor Excursão (MFE)</span>
                    <span className="kpi-value pos">
                      {formatPct(evaluation.max_favorable_excursion_pct)}
                    </span>
                  </div>
                  <div className="kpi-card">
                    <span className="kpi-label">Pior Excursão (MAE)</span>
                    <span className="kpi-value neg">
                      {formatPct(evaluation.max_adverse_excursion_pct)}
                    </span>
                  </div>
                </div>
              )}
              <p style={{ margin: 0, color: "var(--text-secondary)", fontSize: 12 }}>
                {detail.snapshot.thesis || "Sem tese registrada."} ({detail.drawings.length} desenho(s) salvos)
              </p>
            </div>
            <div className="modal-footer">
              <button className="btn btn-sm" onClick={() => handleSetStatus("HIT")}>
                <CheckCircle2 size={14} /> Marcar Acertou
              </button>
              <button className="btn btn-sm btn-danger" onClick={() => handleSetStatus("INVALIDATED")}>
                Marcar Stop / Erro
              </button>
              <button
                className="btn btn-primary"
                onClick={() => {
                  const snap = detail.snapshot;
                  setDetail(null);
                  handleOverlayOnChart(snap);
                }}
              >
                Abrir Sobreposto no Gráfico
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
