import React, { useMemo, useState } from "react";
import {
  ArrowLeftRight,
  CalendarClock,
  LineChart,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";

import { kamiApi } from "../../api/kamiApi";
import { useKamiStore } from "../../store/useKamiStore";
import type {
  AssetType,
  CorporateEvent,
  CorporateEventType,
  PortfolioRow,
  PortfolioTransaction,
  TransactionType,
} from "../../types/kami";
import { formatBrl, formatNumber, formatPct } from "../chart/geometry";

type FilterMode = "ALL" | "OWNED" | "WATCHLIST";

export const PortfolioView: React.FC = () => {
  const {
    portfolio,
    refreshPortfolio,
    setSelectedAssetId,
    setActiveTab,
    setSyncMessage,
    setErrorMessage,
  } = useKamiStore();

  const [filter, setFilter] = useState<FilterMode>("ALL");
  const [syncingAll, setSyncingAll] = useState(false);

  // Modal Adicionar / Editar Baseline
  const [showAddModal, setShowAddModal] = useState(false);
  const [ticker, setTicker] = useState("");
  const [name, setName] = useState("");
  const [assetType, setAssetType] = useState<AssetType>("STOCK");
  const [sector, setSector] = useState("");
  const [qty, setQty] = useState("0");
  const [pm, setPm] = useState("");
  const [bDate, setBDate] = useState(() => new Date().toISOString().slice(0, 10));

  // Modal Lançamentos (Compra/Venda)
  const [txAsset, setTxAsset] = useState<PortfolioRow | null>(null);
  const [txList, setTxList] = useState<PortfolioTransaction[]>([]);
  const [txType, setTxType] = useState<TransactionType>("BUY");
  const [txDate, setTxDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [txQty, setTxQty] = useState("");
  const [txPrice, setTxPrice] = useState("");
  const [txFees, setTxFees] = useState("0");
  const [txNotes, setTxNotes] = useState("");

  // Modal Eventos Corporativos (Proventos / JCP / Splits / Bônus)
  const [evAsset, setEvAsset] = useState<PortfolioRow | null>(null);
  const [evList, setEvList] = useState<CorporateEvent[]>([]);
  const [evType, setEvType] = useState<CorporateEventType>("JCP");
  const [evDate, setEvDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [evAmount, setEvAmount] = useState("0");
  const [evFactor, setEvFactor] = useState("");
  const [evTax, setEvTax] = useState("0.15");
  const [evRecurring, setEvRecurring] = useState(true);

  const filtered = useMemo(() => {
    return portfolio.filter((row) => {
      const q = Number(row.position.quantity);
      if (filter === "OWNED") return q > 0;
      if (filter === "WATCHLIST") return q === 0;
      return true;
    });
  }, [portfolio, filter]);

  const totals = useMemo(() => {
    let invested = 0;
    let market = 0;
    let unrealized = 0;
    let dividends = 0;
    for (const r of portfolio) {
      invested += Number(r.position.cost_basis);
      market += Number(r.market_value);
      unrealized += Number(r.unrealized_pnl);
      dividends += Number(r.position.accrued_dividends_net);
    }
    return { invested, market, unrealized, dividends };
  }, [portfolio]);

  const openEditBaseline = (row?: PortfolioRow) => {
    if (row) {
      setTicker(row.asset.ticker);
      setName(row.asset.name);
      setAssetType(row.asset.asset_type);
      setSector(row.asset.sector ?? "");
      setQty(row.position.quantity);
      setPm(row.position.average_price ?? "");
      setBDate(row.position.first_position_date ?? new Date().toISOString().slice(0, 10));
    } else {
      setTicker("");
      setName("");
      setAssetType("STOCK");
      setSector("");
      setQty("0");
      setPm("");
      setBDate(new Date().toISOString().slice(0, 10));
    }
    setShowAddModal(true);
  };

  const handleSaveBaseline = async () => {
    try {
      const saved = await kamiApi.upsertWatchlistOrBaseline({
        ticker,
        name: name.trim() || undefined,
        asset_type: assetType,
        sector: sector.trim() || undefined,
        quantity: qty.trim() || "0",
        average_price: Number(qty.replace(",", ".")) > 0 ? pm.trim() || null : null,
        baseline_date: bDate,
      });
      setShowAddModal(false);
      await refreshPortfolio();
      setSelectedAssetId(saved.asset.id);
      setSyncMessage(`Ativo ${saved.asset.ticker} salvo com sucesso.`);
    } catch (err) {
      setErrorMessage(String(err));
    }
  };

  const openTransactionsModal = async (row: PortfolioRow) => {
    setTxAsset(row);
    try {
      const list = await kamiApi.listTransactions(row.asset.id);
      setTxList(list);
    } catch (err) {
      setErrorMessage(String(err));
    }
  };

  const handleAddTx = async () => {
    if (!txAsset) return;
    try {
      await kamiApi.addTransaction({
        asset_id: txAsset.asset.id,
        tx_type: txType,
        trade_date: txDate,
        quantity: txQty,
        unit_price: txPrice,
        fees: txFees || "0",
        notes: txNotes.trim() || undefined,
      });
      const list = await kamiApi.listTransactions(txAsset.asset.id);
      setTxList(list);
      setTxQty("");
      setTxPrice("");
      setTxNotes("");
      await refreshPortfolio();
      setSyncMessage(`Lançamento registrado em ${txAsset.asset.ticker}. PM recalculado.`);
    } catch (err) {
      setErrorMessage(String(err));
    }
  };

  const handleDeleteTx = async (txId: number) => {
    if (!txAsset) return;
    try {
      await kamiApi.deleteTransaction(txId);
      setTxList(await kamiApi.listTransactions(txAsset.asset.id));
      await refreshPortfolio();
    } catch (err) {
      setErrorMessage(String(err));
    }
  };

  const openEventsModal = async (row: PortfolioRow) => {
    setEvAsset(row);
    try {
      setEvList(await kamiApi.listCorporateEvents(row.asset.id));
    } catch (err) {
      setErrorMessage(String(err));
    }
  };

  const handleAddEvent = async () => {
    if (!evAsset) return;
    try {
      await kamiApi.upsertCorporateEvent({
        asset_id: evAsset.asset.id,
        event_type: evType,
        ex_date: evDate,
        amount_per_share: evAmount || "0",
        split_factor: evFactor.trim() || null,
        tax_rate: evTax || "0",
        is_recurring: evRecurring,
      });
      setEvList(await kamiApi.listCorporateEvents(evAsset.asset.id));
      await refreshPortfolio();
      setSyncMessage(`Evento registrado em ${evAsset.asset.ticker} e posição recalculada.`);
    } catch (err) {
      setErrorMessage(String(err));
    }
  };

  const handleReclassifyToJcp = async (ev: CorporateEvent) => {
    if (!evAsset) return;
    try {
      await kamiApi.upsertCorporateEvent({
        id: ev.id,
        asset_id: ev.asset_id,
        event_type: ev.event_type === "JCP" ? "DIVIDEND" : "JCP",
        ex_date: ev.ex_date,
        pay_date: ev.pay_date,
        amount_per_share: ev.amount_per_share,
        split_factor: ev.split_factor,
        tax_rate: ev.event_type === "JCP" ? "0" : "0.15",
        is_recurring: ev.is_recurring,
      });
      setEvList(await kamiApi.listCorporateEvents(evAsset.asset.id));
      await refreshPortfolio();
    } catch (err) {
      setErrorMessage(String(err));
    }
  };

  const handleSyncAll = async () => {
    setSyncingAll(true);
    try {
      const reports = await kamiApi.syncAllPortfolio();
      const okCount = reports.filter((r) => !r.status.startsWith("Erro")).length;
      setSyncMessage(`Sincronização concluída: ${okCount}/${reports.length} ativos atualizados.`);
      await refreshPortfolio();
    } catch (err) {
      setErrorMessage(String(err));
    } finally {
      setSyncingAll(false);
    }
  };

  const handleDeleteAsset = async (row: PortfolioRow) => {
    try {
      await kamiApi.deleteAsset(row.asset.id);
      await refreshPortfolio();
    } catch (err) {
      setErrorMessage(String(err));
    }
  };

  return (
    <div className="page-view">
      <div className="page-header">
        <div>
          <h2 className="page-title">Carteira B3 &amp; Acompanhamento</h2>
          <span style={{ color: "var(--text-secondary)", fontSize: 12 }}>
            Ativos com 0 cotas e sem preço médio ficam em modo acompanhamento. Splits e proventos são aplicados automaticamente.
          </span>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button className="btn" onClick={handleSyncAll} disabled={syncingAll || portfolio.length === 0}>
            <RefreshCw size={14} /> {syncingAll ? "Sincronizando..." : "Sync Todos"}
          </button>
          <button className="btn btn-primary" onClick={() => openEditBaseline()}>
            <Plus size={14} /> Novo Ativo
          </button>
        </div>
      </div>

      <div className="kpi-grid">
        <div className="kpi-card">
          <span className="kpi-label">Custo Investido</span>
          <span className="kpi-value">{formatBrl(totals.invested)}</span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">Valor de Mercado</span>
          <span className="kpi-value">{formatBrl(totals.market)}</span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">Lucro / Prej. Patrimonial</span>
          <span className={`kpi-value ${totals.unrealized >= 0 ? "pos" : "neg"}`}>
            {formatBrl(totals.unrealized)}
          </span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">Proventos Acumulados (Líq.)</span>
          <span className="kpi-value pos">{formatBrl(totals.dividends)}</span>
        </div>
      </div>

      <div style={{ display: "flex", gap: 6 }}>
        {(["ALL", "OWNED", "WATCHLIST"] as FilterMode[]).map((f) => (
          <button
            key={f}
            className={`btn btn-sm ${filter === f ? "btn-primary" : ""}`}
            onClick={() => setFilter(f)}
          >
            {f === "ALL" ? "Todos" : f === "OWNED" ? "Em Carteira" : "Acompanhamento (0 cotas)"}
          </button>
        ))}
      </div>

      <div className="card">
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Ativo</th>
                <th>Tipo</th>
                <th className="num">Qtd</th>
                <th className="num">PM Fiscal</th>
                <th className="num">PM Aj. Prov.</th>
                <th className="num">Cotação</th>
                <th className="num">Valor Atual</th>
                <th className="num">Resultado</th>
                <th className="num">Prov. Líq.</th>
                <th className="num">DY 12M</th>
                <th className="num">YoC 12M</th>
                <th className="num">Peso</th>
                <th>Padrão</th>
                <th>Ações</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={14} style={{ textAlign: "center", padding: 28, color: "var(--text-secondary)" }}>
                    Nenhum ativo encontrado. Clique em &ldquo;Novo Ativo&rdquo; para cadastrar ações, FIIs, ETFs ou BDRs da B3.
                  </td>
                </tr>
              ) : (
                filtered.map((row) => {
                  const isWatch = Number(row.position.quantity) === 0;
                  const pnlNum = Number(row.unrealized_pnl);
                  return (
                    <tr key={row.asset.id}>
                      <td>
                        <div style={{ display: "flex", flexDirection: "column" }}>
                          <span className="ticker">{row.asset.ticker}</span>
                          <span style={{ fontSize: 11, color: "var(--text-secondary)" }}>
                            {row.asset.name}
                          </span>
                        </div>
                      </td>
                      <td>
                        {isWatch ? (
                          <span className="badge badge-watch">WATCH</span>
                        ) : (
                          <span className="badge">{row.asset.asset_type}</span>
                        )}
                      </td>
                      <td className="num">{formatNumber(row.position.quantity, 0)}</td>
                      <td className="num">{formatBrl(row.position.average_price)}</td>
                      <td className="num">{formatBrl(row.position.adjusted_average_price)}</td>
                      <td className="num">{formatBrl(row.last_price)}</td>
                      <td className="num">{isWatch ? "—" : formatBrl(row.market_value)}</td>
                      <td className={`num ${pnlNum >= 0 ? "pos" : "neg"}`}>
                        {isWatch
                          ? "—"
                          : `${formatBrl(row.unrealized_pnl)} (${formatPct(row.unrealized_pnl_pct)})`}
                      </td>
                      <td className="num pos">
                        {isWatch ? "—" : formatBrl(row.position.accrued_dividends_net)}
                      </td>
                      <td className="num">{formatPct(row.dy_12m_pct)}</td>
                      <td className="num">{formatPct(row.yoc_12m_pct)}</td>
                      <td className="num">{formatPct(row.weight_pct)}</td>
                      <td>
                        {row.latest_pattern ? (
                          <span className="badge badge-blue">{row.latest_pattern}</span>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td>
                        <div style={{ display: "flex", gap: 2 }}>
                          <button
                            className="btn-icon"
                            title="Abrir Gráfico"
                            onClick={() => {
                              setSelectedAssetId(row.asset.id);
                              setActiveTab("chart");
                            }}
                          >
                            <LineChart size={15} />
                          </button>
                          <button
                            className="btn-icon"
                            title="Compras e Vendas (recalcula PM)"
                            onClick={() => openTransactionsModal(row)}
                          >
                            <ArrowLeftRight size={15} />
                          </button>
                          <button
                            className="btn-icon"
                            title="Proventos, JCP e Splits"
                            onClick={() => openEventsModal(row)}
                          >
                            <CalendarClock size={15} />
                          </button>
                          <button
                            className="btn-icon"
                            title="Editar posição inicial"
                            onClick={() => openEditBaseline(row)}
                          >
                            <Plus size={15} />
                          </button>
                          <button
                            className="btn-icon"
                            title="Remover ativo"
                            onClick={() => handleDeleteAsset(row)}
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Adicionar / Editar Baseline */}
      {showAddModal && (
        <div className="modal-backdrop">
          <div className="modal">
            <div className="modal-header">
              <h3>Cadastrar / Ajustar Ativo B3</h3>
              <button className="btn-icon" onClick={() => setShowAddModal(false)}>
                <X size={16} />
              </button>
            </div>
            <div className="modal-body">
              <div className="form-grid">
                <div className="field">
                  <label>Ticker B3</label>
                  <input
                    placeholder="Ex.: PETR4, HGLG11, BOVA11"
                    value={ticker}
                    onChange={(e) => setTicker(e.target.value.toUpperCase())}
                  />
                </div>
                <div className="field">
                  <label>Tipo</label>
                  <select
                    value={assetType}
                    onChange={(e) => setAssetType(e.target.value as AssetType)}
                  >
                    <option value="STOCK">Ação</option>
                    <option value="FII">FII</option>
                    <option value="ETF">ETF</option>
                    <option value="BDR">BDR</option>
                  </select>
                </div>
                <div className="field full">
                  <label>Nome (opcional — atualizado no Sync Yahoo)</label>
                  <input value={name} onChange={(e) => setName(e.target.value)} />
                </div>
                <div className="field">
                  <label>Quantidade (0 = acompanhamento)</label>
                  <input value={qty} onChange={(e) => setQty(e.target.value)} />
                </div>
                <div className="field">
                  <label>Preço Médio (R$ — vazio se 0 cotas)</label>
                  <input
                    placeholder="ex.: 35.40"
                    value={pm}
                    onChange={(e) => setPm(e.target.value)}
                    disabled={Number(qty.replace(",", ".")) === 0}
                  />
                </div>
                <div className="field">
                  <label>Data-base da Posição</label>
                  <input type="date" value={bDate} onChange={(e) => setBDate(e.target.value)} />
                </div>
                <div className="field">
                  <label>Setor (opcional)</label>
                  <input value={sector} onChange={(e) => setSector(e.target.value)} />
                </div>
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn" onClick={() => setShowAddModal(false)}>
                Cancelar
              </button>
              <button className="btn btn-primary" onClick={handleSaveBaseline}>
                Salvar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Compras e Vendas */}
      {txAsset && (
        <div className="modal-backdrop">
          <div className="modal wide">
            <div className="modal-header">
              <h3>Movimentações — {txAsset.asset.ticker}</h3>
              <button className="btn-icon" onClick={() => setTxAsset(null)}>
                <X size={16} />
              </button>
            </div>
            <div className="modal-body">
              <div className="form-grid" style={{ gridTemplateColumns: "1fr 1fr 1fr 1fr 1fr auto" }}>
                <div className="field">
                  <label>Tipo</label>
                  <select
                    value={txType}
                    onChange={(e) => setTxType(e.target.value as TransactionType)}
                  >
                    <option value="BUY">Compra</option>
                    <option value="SELL">Venda</option>
                  </select>
                </div>
                <div className="field">
                  <label>Data</label>
                  <input type="date" value={txDate} onChange={(e) => setTxDate(e.target.value)} />
                </div>
                <div className="field">
                  <label>Quantidade</label>
                  <input value={txQty} onChange={(e) => setTxQty(e.target.value)} placeholder="100" />
                </div>
                <div className="field">
                  <label>Preço (R$)</label>
                  <input value={txPrice} onChange={(e) => setTxPrice(e.target.value)} placeholder="36.00" />
                </div>
                <div className="field">
                  <label>Taxas (R$)</label>
                  <input value={txFees} onChange={(e) => setTxFees(e.target.value)} placeholder="0" />
                </div>
                <div className="field" style={{ justifyContent: "flex-end" }}>
                  <button className="btn btn-primary" onClick={handleAddTx}>
                    Lançar
                  </button>
                </div>
              </div>

              <div className="table-wrap card">
                <table>
                  <thead>
                    <tr>
                      <th>Data</th>
                      <th>Tipo</th>
                      <th className="num">Qtd</th>
                      <th className="num">Preço Unit.</th>
                      <th className="num">Taxas</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {txList.map((t) => (
                      <tr key={t.id}>
                        <td>{t.trade_date}</td>
                        <td>
                          <span
                            className={`badge ${
                              t.tx_type === "BUY"
                                ? "badge-bull"
                                : t.tx_type === "SELL"
                                  ? "badge-bear"
                                  : ""
                            }`}
                          >
                            {t.tx_type}
                          </span>
                        </td>
                        <td className="num">{formatNumber(t.quantity, 0)}</td>
                        <td className="num">{formatBrl(t.unit_price)}</td>
                        <td className="num">{formatBrl(t.fees)}</td>
                        <td>
                          <button className="btn-icon" onClick={() => handleDeleteTx(t.id)}>
                            <Trash2 size={14} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Eventos Corporativos (Proventos / JCP / Splits) */}
      {evAsset && (
        <div className="modal-backdrop">
          <div className="modal wide">
            <div className="modal-header">
              <h3>Eventos Corporativos — {evAsset.asset.ticker}</h3>
              <button className="btn-icon" onClick={() => setEvAsset(null)}>
                <X size={16} />
              </button>
            </div>
            <div className="modal-body">
              <div className="form-grid" style={{ gridTemplateColumns: "1.2fr 1fr 1fr 1fr 0.8fr auto" }}>
                <div className="field">
                  <label>Evento</label>
                  <select
                    value={evType}
                    onChange={(e) => {
                      const next = e.target.value as CorporateEventType;
                      setEvType(next);
                      setEvTax(next === "JCP" ? "0.15" : "0");
                    }}
                  >
                    <option value="DIVIDEND">Dividendo</option>
                    <option value="JCP">JCP (JSCP)</option>
                    <option value="FII_INCOME">Rendimento FII</option>
                    <option value="SPLIT">Desdobramento (Split)</option>
                    <option value="REVERSE_SPLIT">Grupamento</option>
                    <option value="BONUS">Bonificação</option>
                  </select>
                </div>
                <div className="field">
                  <label>Data-Ex</label>
                  <input type="date" value={evDate} onChange={(e) => setEvDate(e.target.value)} />
                </div>
                <div className="field">
                  <label>Valor/Cota (R$)</label>
                  <input value={evAmount} onChange={(e) => setEvAmount(e.target.value)} />
                </div>
                <div className="field">
                  <label>Fator Split/Bônus</label>
                  <input
                    placeholder="ex.: 4 ou 0.1"
                    value={evFactor}
                    onChange={(e) => setEvFactor(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>IR (0.15=15%)</label>
                  <input value={evTax} onChange={(e) => setEvTax(e.target.value)} />
                </div>
                <div className="field" style={{ justifyContent: "flex-end" }}>
                  <button className="btn btn-primary" onClick={handleAddEvent}>
                    Adicionar
                  </button>
                </div>
              </div>
              <label style={{ fontSize: 12, display: "flex", gap: 6, alignItems: "center" }}>
                <input
                  type="checkbox"
                  checked={evRecurring}
                  onChange={(e) => setEvRecurring(e.target.checked)}
                />
                Evento recorrente (considerado nas projeções anuais de proventos)
              </label>

              <div className="table-wrap card" style={{ maxHeight: 320, overflowY: "auto" }}>
                <table>
                  <thead>
                    <tr>
                      <th>Data-Ex</th>
                      <th>Tipo</th>
                      <th className="num">Valor/Cota</th>
                      <th className="num">Fator</th>
                      <th className="num">IR</th>
                      <th>Origem</th>
                      <th>Ação</th>
                    </tr>
                  </thead>
                  <tbody>
                    {evList.length === 0 ? (
                      <tr>
                        <td colSpan={7} style={{ textAlign: "center", padding: 18 }}>
                          Nenhum evento cadastrado. Sincronize com o Yahoo Finance ou adicione manualmente.
                        </td>
                      </tr>
                    ) : (
                      evList.map((ev) => (
                        <tr key={ev.id}>
                          <td>{ev.ex_date}</td>
                          <td>
                            <span className="badge">{ev.event_type}</span>
                          </td>
                          <td className="num">{formatBrl(ev.amount_per_share)}</td>
                          <td className="num">{ev.split_factor ?? "—"}</td>
                          <td className="num">{`${(Number(ev.tax_rate) * 100).toFixed(0)}%`}</td>
                          <td>{ev.source}</td>
                          <td>
                            {(ev.event_type === "DIVIDEND" || ev.event_type === "JCP") && (
                              <button
                                className="btn btn-sm"
                                onClick={() => handleReclassifyToJcp(ev)}
                              >
                                {ev.event_type === "JCP" ? "Marcar Dividendo" : "Marcar JCP (15%)"}
                              </button>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
