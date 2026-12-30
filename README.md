# Kami — Análise Gráfica & Gestão de Carteira B3

[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-blue.svg)](./LICENSE)
![Platform](https://img.shields.io/badge/Platform-Linux%20%7C%20Windows%20%7C%20macOS-1f2937)
![Rust](https://img.shields.io/badge/Backend-Rust%20%2B%20SQLite-dea584)
![React](https://img.shields.io/badge/Frontend-React%20%2B%20TypeScript-61dafb)

**Kami** é uma aplicação **Desktop local-first** para análise técnica (gráfica), acompanhamento de ativos da **B3** (Ações, FIIs, ETFs e BDRs), apuração de carteira com ajuste automático de eventos corporativos, projeção de proventos e validação histórica de estudos gráficos (*snapshots*).

Todos os dados de carteira, lançamentos, desenhos técnicos, cenários e estudos permanecem armazenados **100% localmente** em banco **SQLite** embutido na máquina do usuário — sem contas em nuvem e sem telemetria.

> **Aviso Importante (Disclaimer Financeiro e Tributário)**
> O Kami é um software livre de caráter estritamente informativo, educacional e de organização pessoal. Nenhuma informação, indicador técnico, padrão gráfico, simulação ou projeção exibida pelo sistema constitui recomendação de compra, venda ou manutenção de valores mobiliários (nos termos da regulamentação da CVM), nem substitui consultoria contábil, jurídica ou tributária para apuração oficial de impostos.

---

## Sumário

- [Funcionalidades](#funcionalidades)
- [Arquitetura do Sistema](#arquitetura-do-sistema)
- [Estrutura de Diretórios](#estrutura-de-diretórios)
- [Dependências e Stack Tecnológica](#dependências-e-stack-tecnológica)
- [Pré-requisitos e Execução](#pré-requisitos-e-execução)
- [Build Único (Produção)](#build-único-produção)
- [Armazenamento Local de Dados](#armazenamento-local-de-dados)
- [Licença e Atribuições de Terceiros](#licença-e-atribuições-de-terceiros)

---

## Funcionalidades

### 1. Estação de Análise Gráfica (`Gráfico`)
- **Vela (intervalo de cada candle):** `15m`, `1H`, `1D` (diária), `1S` (semanal) e `1M` (mensal). Velas intradiárias exibem horários no fuso da B3 (`America/Sao_Paulo`).
- **Período (janela de tempo analisada):** `1D` (último pregão), `1S`, `1M`, `3M`, `1A`, `3A` e `Máx`, com troca instantânea da janela visível sem recarregar o gráfico. A cada troca de período (ou ao clicar no botão **Resetar Zoom** ao lado dos períodos), o gráfico reenquadra automaticamente os eixos de tempo e de preço em todos os painéis para exibir 100% do período selecionado.
- **Compatibilidade Automática Vela × Período:** combinações inviáveis são ajustadas automaticamente com aviso na barra superior (ex.: `3M` sobre velas de `15m` muda a vela para `1H`, por causa do limite de 60 dias do Yahoo Finance para dados de 15 minutos).
- **Sincronização Sob Demanda:** ao abrir uma vela ainda sem dados, o histórico é baixado automaticamente do Yahoo Finance (`15m`: até 60 dias; `1H`: até 2 anos; `1D`, `1S` e `1M`: histórico máximo). Ao escolher `3A` ou `Máx` com histórico diário curto, a série é expandida em segundo plano.
- **Série Ajustada (`ADJ`) ou Nominal (`NOM`):** alternância instantânea entre a série ajustada por proventos/desdobramentos e a série nominal.
- **Indicadores Técnicos Calculados Nativamente em Rust:**
  - **Médias Móveis:** `EMA` rápida (padrão 9), `EMA` lenta (padrão 21) e `SMA` longa (padrão 200).
  - **Volatilidade:** Bandas de Bollinger configuráveis (padrão 20 períodos, 2 desvios).
  - **Volume & Fluxo:** histograma de volume em quantidade de cotas ou **Volume Financeiro (`R$`)**, além de **Volume Profile dinâmico (`VPVR`)** calculado sob demanda para a janela visível do gráfico (destacando *Point of Control — POC*, *Value Area High — VAH* e *Value Area Low — VAL*).
  - **Osciladores em Painéis Dedicados:** `IFR / RSI` (com linhas de referência 30/50/70) e `MACD` parametrizável (*Fast*, *Slow*, *Signal* + histograma colorido por inclinação).
  - **Presets Rápidos:** alternância com um clique entre perfis *Limpo*, *Tendência* e *Completo*, com persistência local das preferências.
- **Detecção Automática de Padrões de Candle:** identificação em Rust de padrões de alta (*Bullish*), baixa (*Bearish*) e neutros (ex.: Martelo, Engolfo, Estrela Cadente, Doji, Marubozu), com filtro por viés e exibição no HUD ao passar o cursor.
- **Ferramentas de Desenho Persistidas por Ativo/Vela:**
  - Suporte / Resistência horizontal (`HLINE`)
  - Zona de Suporte / Resistência (`HZONE`)
  - Linha de Tendência (`TRENDLINE`)
  - Raio com extensão à direita (`RAY`)
  - Canal Paralelo de 3 pontos com linha mediana (`CHANNEL`)
  - Retração de Fibonacci (`FIB_RETRACE` — `0%`, `23.6%`, `38.2%`, `50%`, `61.8%`, `78.6%`, `100%` e extensões)
  - Linha Livre (`FREE_LINE`), com legendas de preço nas extremidades e variação percentual cronológica no ponto médio
  - **Ímã OHLC (*Magnet*):** *snap* automático dos pontos de ancoragem nas máximas, mínimas, aberturas ou fechamentos das velas.
  - **Menu de Contexto (botão direito):** sobre um desenho, permite editar sua **anotação / rótulo** (exibida no gráfico e na lista de desenhos), trocar a cor (paleta do tema e opção *multicor* para Fibonacci) ou apagá-lo. A lista **Desenhos** na barra superior mostra e exclui os desenhos da vela atual.
- **Dump da Análise para LLM (`Dump LLM`):** gera instantaneamente um documento Markdown estruturado e enxuto em tokens para colar em qualquer LLM, contendo contexto do ativo e da janela visível, estatísticas de preço/volume, leitura apenas dos indicadores ativos na tela, todos os desenhos técnicos traduzidos semanticamente (com níveis projetados na barra atual e anotações do usuário), estudo sobreposto (se houver), padrões/eventos na janela, tabela OHLCV dos últimos 30 candles e sua tese/pergunta opcional, com preview ao vivo e cópia em um clique para a área de transferência.

### 2. Gestão de Carteira B3 & Watchlist (`Carteira`)
- **Suporte Nativo a Tickers B3:** validação e normalização para `STOCK` (Ações), `FII` (Fundos Imobiliários), `ETF` e `BDR`, com sufixo `.SA` gerenciado automaticamente na integração com provedores externos.
- **Carteira + Acompanhamento (`WATCH`):** ativos cadastrados com `0 cotas` ficam automaticamente em modo *Watchlist* para análise gráfica e simulação sem distorcer o patrimônio investido.
- **Motor Cronológico e Idempotente de Posição (`position_engine`):**
  - Replay determinístico de posição inicial (*baseline*), compras (`BUY`), vendas (`SELL`), desdobramentos (`SPLIT`), grupamentos (`REVERSE_SPLIT`), bonificações (`BONUS`) e proventos.
  - Apuração simultânea do **Preço Médio Fiscal** e do **Preço Médio Ajustado por Proventos Líquidos**.
  - Cálculo de Custo Investido, Valor de Mercado, Resultado Patrimonial (`R$` e `%`), Proventos Líquidos Acumulados, **Dividend Yield 12M (`DY`)**, **Yield on Cost 12M (`YoC`)** e peso percentual na carteira.
- **Gestão de Eventos Corporativos & JCP:** sincronização automática via Yahoo Finance combinada com edição manual e reclassificação rápida entre **Dividendo** (isento) e **JCP / JSCP** (retenção padrão de `15%` de IR na fonte).

### 3. Projeção de Lucros & Renda Passiva (`Projeções`)
- **Horizontes de 12, 24 e 60 Meses:** estimativa de renda passiva anual/mensal líquida, ganho de capital e retorno total.
- **Calendário Mensal Estimado:** gráfico empilhado mês a mês separando **Dividendos**, **JCP (líquido de IR)** e **Rendimentos de FII** com base no histórico recorrente.
- **Cenários por Ativo:** comparação entre cenários *Conservador*, *Base* e *Otimista*, permitindo fixar preço-alvo e DPS anual esperado.
- **Simulador de Compra / Novo Aporte:** simula o impacto financeiro de comprar cotas de um ativo em *Watchlist* (ou reforçar posição atual), calculando desembolso, renda anual líquida adicional, DY estimado e novo peso na carteira.

### 4. Estudos Salvos & Revisão de Assertividade (`Estudos`)
- **Snapshots Imutáveis de Tese:** salva o contexto completo de uma operação/estudo — título, tese textual, direção esperada (`Alta`, `Baixa`, `Neutro`), preço de referência, alvo, stop, cópia congelada dos desenhos técnicos do momento e captura visual em **PNG**.
- **Sobreposição Histórica no Gráfico Atual:** projeta as linhas e níveis (`ESTUDO REF`, `ALVO`, `STOP`) de um estudo antigo diretamente sobre os candles atuais para inspecionar visualmente como o preço reagiu após a análise, restaurando a vela e o período em que o estudo foi salvo.
- **Métricas de Avaliação (*Backtesting* Discrecionário):** cálculo automático da variação desde o estudo, **MFE** (*Maximum Favorable Excursion* — melhor excursão a favor), **MAE** (*Maximum Adverse Excursion* — pior excursão contra) e estatísticas globais de taxa de acerto (*Win Rate* entre estudos encerrados como `HIT` vs. `INVALIDATED`).

---

## Arquitetura do Sistema

O backend em Rust segue estritamente a **Arquitetura Hexagonal (Ports & Adapters)**, isolando regras financeiras, cálculos matemáticos de indicadores e motores de carteira de qualquer detalhe de interface gráfica, banco de dados ou rede.

```mermaid
flowchart LR
    subgraph UI["Frontend Desktop (React + TypeScript)"]
        Views["Views: Gráfico, Carteira, Projeções, Estudos"]
        Store["Estado Global (Zustand)"]
        LWC["TradingView Lightweight Charts v5 + Primitives"]
        Api["Cliente IPC (kamiApi.ts)"]
        Views --> Store
        Views --> LWC
        Views --> Api
        Store --> Api
    end

    subgraph Inbound["Adapter Inbound (Tauri IPC)"]
        Cmds["Comandos Tauri (adapters/inbound/tauri)"]
    end

    subgraph Core["Núcleo Hexagonal em Rust (Agnóstico de UI/Infra)"]
        AppSvc["Application Services\n(Portfolio, Chart, MarketSync, Projection, Snapshot)"]
        Domain["Domain Layer\n(Entities, B3Ticker, PositionEngine, IncomeEngine,\nPriceAdjuster, ProjectionEngine, Indicators & Patterns)"]
        Ports["Ports (Traits)\n(Repositories, MarketDataPort, SnapshotStoragePort)"]
        AppSvc --> Domain
        AppSvc --> Ports
    end

    subgraph Outbound["Adapters Outbound (Infraestrutura)"]
        SQLite["SqliteStore\n(rusqlite bundled + WAL)"]
        Yahoo["YahooFinanceAdapter\n(reqwest + rustls)"]
        LocalFS["LocalFsSnapshotStorageAdapter\n(PNGs em disco local)"]
    end

    Api <-->|"IPC invoke()"| Cmds
    Cmds --> AppSvc
    SQLite -.->|"implementa"| Ports
    Yahoo -.->|"implementa"| Ports
    LocalFS -.->|"implementa"| Ports
```

### Princípios Arquiteturais Adotados
1. **Domínio Puro e Determinístico (`src-tauri/src/domain`):** nenhuma dependência de Tauri, SQL ou HTTP. Valores monetários, quantidades, fatores de *split* e alíquotas tributárias utilizam aritmética decimal exata (`rust_decimal::Decimal`), evitando erros de ponto flutuante na contabilidade da carteira.
2. **Inversão de Dependência (`src-tauri/src/ports`):** os serviços de aplicação (`application/`) operam exclusivamente sobre *traits* (`AssetRepository`, `CandleRepository`, `MarketDataPort`, `SnapshotStoragePort`), permitindo testes unitários e de integração rápidos em memória (`SqliteStore::open_in_memory` + mocks de mercado).
3. **Injeção no *Composition Root* (`src-tauri/src/lib.rs`):** na inicialização da aplicação desktop, o `lib.rs` instancia os adaptadores concretos (`SqliteStore`, `YahooFinanceAdapter`, `LocalFsSnapshotStorageAdapter`) e os injeta nos serviços gerenciados em `AppState`.
4. **Primitives Customizadas no Canvas (`src/components/chart/primitives`):** ferramentas de desenho vetorial (`DrawingOverlayPrimitive`) e o histograma horizontal de Volume Profile (`VolumeProfilePrimitive`) acoplam-se diretamente ao pipeline de renderização do `lightweight-charts` v5.

---

## Estrutura de Diretórios

```text
kami/
├── LICENSE                         # Licença GNU GPL v3.0 (GPL-3.0-or-later)
├── NOTICE                          # Avisos legais e atribuições obrigatórias de terceiros
├── THIRD_PARTY_LICENSES.md         # Textos completos das licenças de dependências
├── AGENTS.md                       # Guia de contexto e convenções para agentes de IA
├── Makefile                        # Atalhos de desenvolvimento, testes, lint e build
├── package.json                    # Manifesto frontend e scripts Vite / Vitest / Tauri
├── src/                            # Frontend React + TypeScript
│   ├── App.tsx                     # Shell principal, navegação lateral e avisos legais
│   ├── api/kamiApi.ts              # Camada tipada de comunicação IPC com comandos Rust
│   ├── store/useKamiStore.ts       # Estado global (Zustand) e persistência de preferências
│   ├── types/kami.ts               # Contratos e DTOs TypeScript espelhados do backend
│   ├── styles/app.css              # Tema escuro estilo terminal financeiro
│   └── components/
│       ├── chart/                  # Estação gráfica, geometria OHLC/Fibonacci e primitives 2D
│       ├── portfolio/              # Gestão de carteira, transações e eventos corporativos
│       ├── projections/            # Projeções de renda passiva, cenários e simulador
│       └── snapshots/              # Galeria, avaliação MFE/MAE e revisão de estudos salvos
└── src-tauri/                      # Backend Rust + Configuração Tauri v2
    ├── Cargo.toml                  # Dependências Rust e metadados do pacote
    ├── tauri.conf.json             # Configuração da janela desktop e empacotamento
    ├── migrations/                 # Migrações SQLite versionadas (embutidas no binário)
    │   ├── 0001_initial_schema.sql # Schema relacional inicial
    │   └── 0002_candle_intervals.sql # Velas intradiárias (15m/1h) e migração de dados legados
    └── src/
        ├── main.rs                 # Ponto de entrada do executável desktop
        ├── lib.rs                  # Composition Root e testes de integração hexagonais
        ├── domain/                 # Entidades, ticker B3, indicadores técnicos e motores de negócio
        ├── ports/                  # Traits de repositórios, dados de mercado e storage
        ├── application/            # Casos de uso (Chart, Portfolio, MarketSync, Projection, Snapshot)
        └── adapters/
            ├── inbound/tauri/      # Handlers #[tauri::command] e validação/parsing de DTOs
            └── outbound/           # Implementações SQLite, Yahoo Finance HTTP e arquivos PNG
```

---

## Dependências e Stack Tecnológica

### Backend (`src-tauri/Cargo.toml`)

| Crate | Versão | Papel na Arquitetura | Licença |
| :--- | :--- | :--- | :--- |
| `tauri` / `tauri-build` | `2.x` | Runtime desktop multiplataforma, janela nativa e IPC | `MIT OR Apache-2.0` |
| `rusqlite` (`bundled`) | `0.32` | Banco SQLite compilado estaticamente dentro do binário | `MIT` (SQLite: Domínio Público) |
| `rust_decimal` | `1.36` | Matemática financeira exata em base 10 (PM, cotas, IR, proventos) | `MIT` |
| `tokio` | `1.x` | Runtime assíncrono multi-thread para sincronização de mercado | `MIT` |
| `reqwest` (`rustls-tls`) | `0.12` | Cliente HTTPS com TLS puro em Rust (sem depender de OpenSSL do SO) | `MIT OR Apache-2.0` |
| `serde` / `serde_json` | `1.x` | Serialização de DTOs entre Rust, SQLite (JSON) e frontend | `MIT OR Apache-2.0` |
| `chrono` | `0.4` | Manipulação de datas de pregão, data-ex e agregação de períodos | `MIT OR Apache-2.0` |
| `thiserror` / `async-trait` | `1.x` / `0.1` | Tipagem ergonômica de erros de domínio e portas assíncronas | `MIT OR Apache-2.0` |
| `base64` | `0.22` | Codificação/decodificação de capturas PNG dos estudos salvos | `MIT OR Apache-2.0` |

### Frontend (`package.json`)

| Pacote | Versão | Papel na Arquitetura | Licença |
| :--- | :--- | :--- | :--- |
| `react` / `react-dom` | `18.3` | Renderização declarativa das telas, tabelas e modais | `MIT` |
| `lightweight-charts` | `5.x` | Canvas HTML5 de alta performance para candlesticks e escalas ([TradingView](https://www.tradingview.com/)) | `Apache-2.0` |
| `zustand` | `5.0` | Store reativa leve para ativo selecionado, período e indicadores | `MIT` |
| `@tauri-apps/api` | `2.2` | Chamadas `invoke` tipadas para o backend Rust | `Apache-2.0 OR MIT` |
| `lucide-react` | `0.469` | Conjunto de ícones da barra de ferramentas e ações | `ISC` / `MIT` |
| `vite` / `vitest` / `typescript` | `6.x` / `2.x` / `5.7` | Bundler frontend, suíte de testes unitários e verificação estática de tipos | `MIT` / `Apache-2.0` |

---

## Pré-requisitos e Execução

### 1. Dependências de Sistema
- **Rust** (`1.77+`, recomendado `1.80+` via `rustup`)
- **Node.js** (`20+`) e **npm**
- **Bibliotecas nativas da WebView no Linux:**
  - **Arch Linux / Manjaro:**
    ```bash
    sudo pacman -S --needed webkit2gtk-4.1 gtk3 libsoup3 base-devel
    ```
  - **Ubuntu / Debian:**
    ```bash
    sudo apt install libwebkit2gtk-4.1-dev build-essential curl wget file libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev
    ```
  - *(No Windows 10/11 o WebView2 já é nativo; no macOS o WKWebView já integra o sistema).*

### 2. Comandos Principais (`Makefile`)

```bash
# Instalar dependências JS do frontend
make install

# Executar em modo desenvolvimento (hot-reload Vite + compilação Rust)
make run

# Rodar suíte completa de testes (Vitest no frontend + Cargo Test no domínio/hexagonal)
make test

# Verificar tipagem TypeScript e lints do Rust (Clippy)
make check
```

---

## Build Único (Produção)

O Kami embute os assets compilados do frontend (`dist/`), o motor C do SQLite (`rusqlite` `bundled`), as migrações SQL (`include_str!`) e a pilha TLS (`rustls`) diretamente dentro de **um único executável nativo**:

```bash
# Gera apenas o binário executável único otimizado (sem pacotes .deb/.rpm)
make build
```

O executável final estará disponível em:
```text
src-tauri/target/release/kami
```
*(No Windows: `src-tauri\target\release\kami.exe`).* Esse binário pode ser copiado para qualquer diretório do `PATH` (ex.: `~/.local/bin/kami`) e executado diretamente, sem depender de Node.js, `node_modules` ou pasta `dist/` externa.

Caso deseje gerar instaladores/pacotes de distribuição da plataforma (`.AppImage`, `.deb`, `.msi`, `.dmg`):
```bash
make bundle
```

---

## Armazenamento Local de Dados

Na inicialização, o Kami cria automaticamente seu diretório de dados no caminho padrão do sistema operacional (`app_data_dir` para o identificador `com.kami.b3charts`):
- **Linux:** `~/.local/share/com.kami.b3charts/`
- **Windows:** `%APPDATA%\com.kami.b3charts\`
- **macOS:** `~/Library/Application Support/com.kami.b3charts/`

Dentro desse diretório ficam:
- `kami.db` — banco SQLite em modo `WAL` contendo ativos, transações, eventos corporativos, séries históricas de candles, desenhos gráficos, cenários e metadados de estudos.
- `snapshots/` — imagens `.png` capturadas no momento em que cada estudo gráfico é salvo.

Para fazer backup completo da sua carteira e estudos, basta copiar essa pasta.

---

## Licença e Atribuições de Terceiros

### Licença do Projeto (`GPL-3.0-or-later`)
Copyright © 2026 Kami Contributors.

Este programa é um software livre: você pode redistribuí-lo e/ou modificá-lo sob os termos da **GNU General Public License** conforme publicada pela Free Software Foundation, seja a **versão 3** da Licença, ou (a seu critério) qualquer versão posterior (`SPDX-License-Identifier: GPL-3.0-or-later`).

Este programa é distribuído na esperança de que seja útil, mas **SEM NENHUMA GARANTIA**; sem mesmo a garantia implícita de COMERCIALIZAÇÃO ou ADEQUAÇÃO A UM DETERMINADO FIM. Consulte o arquivo [LICENSE](./LICENSE) para obter mais detalhes.

### Créditos e Avisos de Terceiros
- **Gráficos Financeiros:** este projeto utiliza a biblioteca **[TradingView Lightweight Charts™](https://www.tradingview.com/lightweight-charts/)**, criada por **[TradingView, Inc.](https://www.tradingview.com/)** e licenciada sob a *Apache License, Version 2.0*. Conforme exigido pela licença da biblioteca e preservado nos termos da Seção 7(b) da GNU GPLv3, a atribuição e o link ao TradingView são mantidos na interface do gráfico e nos documentos legais do repositório.
- Consulte [NOTICE](./NOTICE) para o resumo de atribuições obrigatórias e [THIRD_PARTY_LICENSES.md](./THIRD_PARTY_LICENSES.md) para os textos integrais das licenças de todas as bibliotecas utilizadas.
