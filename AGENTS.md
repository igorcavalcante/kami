# AGENTS.md — Guia para agentes de IA (Kami)

> Mapa de contexto do projeto. Leia antes de alterar código; atualize este arquivo quando mudar arquitetura, contratos ou convenções.

## 1. Visão geral
- **Kami**: app desktop local-first (Tauri v2) de análise gráfica + carteira da **B3** (ações, FIIs, ETFs, BDRs).
- **Frontend**: React 18 + TypeScript (strict) + Vite 6 + Zustand + TradingView `lightweight-charts` v5 + `lucide-react`.
- **Backend**: Rust 2021 em **Arquitetura Hexagonal** (domain / ports / application / adapters), SQLite embutido (`rusqlite` bundled, WAL), Yahoo Finance via `reqwest` + rustls.
- **Idioma**: UI, comentários, mensagens de erro e docs em **pt-BR**. Identificadores de código em inglês.
- Licença **GPL-3.0-or-later**. Manter a atribuição do TradingView (`attributionLogo: true` no chart e o modal "Sobre" em `App.tsx`).

## 2. Comandos
| Ação | Comando |
| :--- | :--- |
| Instalar deps JS | `make install` (`npm install`) |
| Dev (Vite :1420 + Tauri) | `make run` (`npm run tauri dev`) |
| Typecheck TS | `npm run typecheck` |
| Testes frontend (Vitest) | `npm test` |
| Build frontend | `npm run build` (gera `dist/`) |
| Testes Rust | `cargo test --manifest-path src-tauri/Cargo.toml` |
| Lint completo | `make check` (tsc + clippy) |
| Todos os testes | `make test` |
| Binário release | `make build` (sem bundle) / `make bundle` |

- `cargo` precisa de rede para baixar crates quando o cache local está incompleto; `--offline` falha neste ambiente. Os checks do frontend rodam offline.
- Validação mínima após mudanças no frontend: `npm run typecheck && npm test && npm run build`.

## 3. Mapa do repositório
```text
src/                                 Frontend
  App.tsx                            Shell: topbar com abas, sidebar de ativos, modal "Sobre"
  api/kamiApi.ts                     ÚNICO ponto de invoke() → comandos Tauri (wrappers tipados)
  store/useKamiStore.ts              Zustand: aba, ativo, vela, período, indicadores, ferramenta, mensagens
  types/kami.ts                      DTOs espelhados MANUALMENTE do Rust (manter em sincronia)
  styles/app.css                     Tema escuro único (variáveis CSS em :root)
  components/chart/
    ChartWorkspace.tsx               Estação gráfica (~1850 linhas): toolbar, chart, desenhos, snapshots, dump LLM
    geometry.ts                      Funções PURAS: opções de vela/período, compatibilidade, range visível,
                                     Fibonacci, hit-test, formatação BRL/%
    geometry.test.ts                 Vitest (geometria e hit-test)
    analysisDump.ts                  Funções PURAS: geração do dump Markdown da análise gráfica para LLM
    analysisDump.test.ts             Vitest (dump da análise e projeção de desenhos)
    primitives/DrawingOverlayPrimitive.ts  Render + hit-test das ferramentas de desenho (ISeriesPrimitive)
    primitives/VolumeProfilePrimitive.ts   Histograma VPVR/POC/VA
  components/portfolio/PortfolioView.tsx   Ativos, baseline, transações, eventos corporativos, sync geral
  components/projections/ProjectionsView.tsx  Horizonte 12/24/60m, cenários, simulador de compra
  components/snapshots/SnapshotsView.tsx   Estudos salvos, avaliação MFE/MAE, sobrepor no gráfico
src-tauri/
  migrations/000N_*.sql              Schema SQLite (embutido via include_str!)
  src/lib.rs                         Composition root (injeção de adapters) + generate_handler! + teste de integração
  src/domain/                        Puro: entities/, ticker.rs (B3Ticker), error.rs (DomainError),
                                     indicators/ (sma/ema/rsi/macd/bollinger/volume profile/patterns),
                                     services/ (position_engine, price_adjuster, income_engine, projection_engine)
  src/ports/                         Traits: repositories.rs (Asset/Portfolio/Candle/CorporateEvent/Drawing/
                                     Snapshot/Scenario), market_data_port.rs (FetchRange), snapshot_storage_port.rs
  src/application/                   Casos de uso: chart, market_sync, portfolio, projection, snapshot services
  src/adapters/inbound/tauri/mod.rs  AppState, DTOs de entrada e TODOS os #[tauri::command]
  src/adapters/outbound/sqlite/      SqliteStore: implementa TODOS os repositórios + migrações + testes
  src/adapters/outbound/yahoo/       YahooFinanceAdapter (MarketDataPort); sufixo .SA só existe aqui
  src/adapters/outbound/fs/          PNGs dos snapshots em <app_data>/snapshots
```
Ignorar: `dist/`, `node_modules/`, `src-tauri/target/`, `src-tauri/gen/`.

## 4. Fluxo de dados
Componente → `useKamiStore` / `kamiApi.*` → `invoke("comando")` → `#[tauri::command]` (inbound/tauri) → serviço em `AppState` → domínio + ports → `SqliteStore` / `YahooFinanceAdapter` / FS.

- Comandos retornam `Result<T, String>` (`DomainError` → `e.to_string()`, mensagens em pt-BR). O frontend exibe via `setErrorMessage(String(err))`.
- Parsing de entrada numérica/data fica no adapter inbound (`parse_dec_str` aceita vírgula; datas `YYYY-MM-DD`).
- `SqliteStore` é um único `Arc<Mutex<Connection>>` compartilhado por todos os repositórios.

## 5. Contratos Rust ⇄ TypeScript
- Enums serde em `SCREAMING_SNAKE_CASE` (`BUY`, `FII_INCOME`, `FIB_RETRACE`...). `CandleInterval` serializa como `"15m" | "1h" | "1d" | "1wk" | "1mo"`.
- `Decimal` (dinheiro, quantidades, fatores) trafega como **string** (`serde-with-str`) → `string` no TS. Preços de candle/indicadores são `f64` → `number`.
- Timestamps de candles/desenhos: **segundos Unix (UTC)**. Datas de negócio: `"YYYY-MM-DD"`.
- Argumentos do `invoke`: parâmetros escalares em camelCase no JS (`{ assetId }` → `asset_id`); structs vão embrulhadas (`{ input }`, `{ req }`, `{ drawing }`) com campos snake_case.

## 6. Conceitos centrais do gráfico
- **Vela (`CandleInterval`)**: duração do candle. Persistida (`candles.interval`; nas tabelas `chart_drawings` e `chart_snapshots` a coluna se chama **`period`**, nome legado). Desenhos são salvos por ativo + vela.
- **Período (`ChartRange`)**: janela visível, **só no frontend**: `"1D" | "1W" | "1M" | "3M" | "1A" | "3A" | "MAX"`. Persistido apenas dentro de `indicators_state_json.range` dos snapshots.
- Compatibilidade vela × período em `geometry.ts`: `isIntervalRangeCompatible`, `resolveRangeChange` (ajusta a vela) e `resolveIntervalChange` (ajusta o período), sempre com aviso (`notice`) exibido na topbar.
- `computeVisibleLogicalRange` converte período → range lógico (1D = último pregão em America/Sao_Paulo; demais = janela em dias corridos a partir do último candle).
- Limites do Yahoo (`MarketSyncService::default_range`): 15m → 60d, 1h → 730d (Yahoo usa `60m`), 1d → 5y ou max, 1wk/1mo → max.
- `ChartWorkspace`:
  - **recria o chart inteiro** quando `payload`, `indicatorVis` ou `indicatorParams` mudam. Callbacks leem estado via refs (`toolRef`, `payloadRef`...).
  - desenhos e overlay de snapshot são atualizados por `drawPrimitive.setState` sem recriar o chart.
  - auto-sync único por `asset:interval` quando não há candles (`autoSyncedKeysRef`); deep-sync diário em `3A`/`MAX` se o histórico for menor que ~760 dias.
- Indicadores e padrões são calculados no **Rust** a cada `get_chart_payload` (`IndicatorParams`). O Volume Profile é calculado por range visível (`get_volume_profile`, debounce de 180 ms).
- Série ajustada (`ADJ`): `price_adjuster::adjust_candles` aplica a razão `adj_close/close` ao OHLC e os splits ao volume. 1wk/1mo sem dados → agregação da série diária.
- Preferências persistidas em `localStorage["kami.chart.preferences.v1"]` (apenas `indicatorParams` e `indicatorVis`). Padrão: vela `1d`, período `1A`.

## 7. Regras de domínio (carteira/estudos)
- `B3Ticker`: 4 letras + 1–2 dígitos; remove `.SA` e o sufixo fracionário `F`. `AssetType::infer_from_ticker`: finais 32–35 → BDR, 11 → FII, demais → STOCK.
- `position_engine::replay_position` é **determinístico e idempotente**: reprocessa tudo a cada mutação (`PortfolioService::recalculate_position`). Ordem no mesmo dia: BASELINE → SPLIT/REVERSE_SPLIT/BONUS → BUY → proventos → SELL. Venda parcial preserva o PM; split preserva `cost_basis`; provento exige posição antes da data-ex.
- Quantidade 0 = watchlist (`WATCH`). Baseline é substituída (`replace_baseline`), não acumulada.
- JCP tem IR padrão de 15% (`CorporateEventType::default_tax_rate`). Dinheiro sempre em `Decimal`, nunca `f64`.
- Snapshot: salva PNG + clona os desenhos ativos (`snapshot_id IS NULL`) para o `snapshot_id`. A avaliação usa candles diários ajustados desde `created_at` (MFE/MAE, alvo/stop → HIT/INVALIDATED).
- Projeções: cenários padrão Conservador/Base/Otimista mesclados com overrides em `profit_scenarios`.

## 8. Checklists de alterações comuns
**Novo comando Tauri**
1. Método no serviço (`application/`) e, se precisar de persistência, método no trait (`ports/repositories.rs`) + impl em `SqliteStore`.
2. DTO + `#[tauri::command]` em `adapters/inbound/tauri/mod.rs`.
3. Registrar em `generate_handler!` **e** no `use` de `src-tauri/src/lib.rs`.
4. Tipos em `src/types/kami.ts` e wrapper em `src/api/kamiApi.ts`.

> Em **qualquer** checklist abaixo, o último passo é revisar o `README.md` (veja §10).

**Novo Período (`ChartRange`)**: `types/kami.ts` → `CHART_RANGE_OPTIONS` → `isIntervalRangeCompatible` → `resolveRangeChange` → `computeVisibleLogicalRange` → testes em `geometry.test.ts`. Revisar o deep-sync de `3A`/`MAX` em `ChartWorkspace.tsx`. Não exige backend.

**Nova Vela (`CandleInterval`)**: migração SQL (CHECK de `candles.interval` e de `period` em drawings/snapshots) → enum Rust (`as_str`/`from_db`) → `yahoo_interval_str` → `default_range` (e `sync_asset`, se fizer parte do sync completo) → `types/kami.ts` → `CANDLE_INTERVAL_OPTIONS` → regras de compatibilidade → testes.

**Migração SQLite**: criar `migrations/000N_*.sql`, adicionar `const` com `include_str!` e um bloco `if version < N` em `SqliteStore::init`, terminando com `PRAGMA user_version = N`. Para recriar tabela com CHECK novo, siga o padrão de `0002` (tabela `_v2` + `INSERT SELECT` + rename, com `foreign_keys = OFF`). Adicionar teste em `sqlite/mod.rs`. `0001` roda sempre (`CREATE IF NOT EXISTS`).

**Novo indicador**: função pura em `domain/indicators/` (+ teste) → campo em `ChartPayload` e parâmetro em `IndicatorParams` (Rust e TS, incluindo `DEFAULT_INDICATOR_PARAMS`) → série no `ChartWorkspace` + chave em `IndicatorVisibility`/`CLEAN_INDICATOR_VIS` + checkbox no popover.

## 9. Testes
- Frontend: `src/components/chart/geometry.test.ts` e `src/components/chart/analysisDump.test.ts`. Coloque lógica testável em módulos de funções puras (`geometry.ts`, `analysisDump.ts`), não no componente.
- Rust: testes unitários em `domain/` (ticker, indicadores, position_engine, price_adjuster), `sqlite/mod.rs` (roundtrip + migração v1→v2 com `open_in_memory`) e integração hexagonal em `lib.rs` com `MockMarketDataPort`.
- Rede/Yahoo nunca é usada em testes. Use mocks do `MarketDataPort`.

## 10. Convenções
- TS strict com `noUnusedLocals`/`noUnusedParameters`. Componentes funcionais. Estado global no Zustand e estado local de UI em `useState`.
- Estilo: classes em `app.css` (`.btn`, `.period-btn`, `.popover`, `.modal`, `.badge-*`), cores via variáveis CSS (`--bull`, `--bear`, `--accent`...).
- Rust: erros via `DomainError` (thiserror), sem `unwrap` em caminhos de produção, clippy limpo.
- Não adicionar dependências sem necessidade clara. Commits no estilo `feat: ...`.
- **Documentação obrigatória:** toda vez que uma funcionalidade for criada ou alterada, revise o `README.md` (principalmente a seção "Funcionalidades" e a árvore de diretórios) e atualize-o se necessário. Se a mudança afetar arquitetura, contratos, comandos ou convenções, atualize também este `AGENTS.md`.

## 11. Armadilhas conhecidas
- `types/kami.ts` não é gerado: mudar um struct serde sem atualizar o TS quebra em runtime, não na compilação.
- Coluna `period` (drawings/snapshots) guarda **vela**, não período. `CandleInterval::from_db` mapeia valores legados (`1W`, `1M`, `1A`, `TOTAL`).
- Horários intradiários são exibidos em America/Sao_Paulo (formatters `B3_*` no `ChartWorkspace`); o banco guarda UTC.
- Dados do usuário: `~/.local/share/com.kami.b3charts/` (`kami.db` + `snapshots/`). Nunca apagar ou alterar em testes.
