import type {
  IChartApiBase,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  PrimitiveHoveredItem,
  SeriesAttachedParameter,
  Time,
} from "lightweight-charts";
import type {
  AnchorPoint,
  ChartDrawing,
  ChartSnapshot,
  DrawingToolType,
} from "../../../types/kami";
import {
  FIB_MULTICOLOR_VALUE,
  FREE_LINE_BADGE_HEIGHT,
  computeFibonacciPrices,
  computeFreeLineEndpointBadgeRects,
  computeFreeLineMidpointBadgeRect,
  computeFreeLinePctDiff,
  findDrawingAtPoint,
  formatFreeLinePrice,
  formatPct,
  getContrastTextColor,
  hexToRgba,
  type BadgeRect,
  type DrawingHitResult,
} from "../geometry";

type DrawTarget = Parameters<IPrimitivePaneRenderer["draw"]>[0];

export interface DraftDrawing {
  toolType: DrawingToolType;
  points: AnchorPoint[];
  color: string;
}

export interface SnapshotOverlayMeta {
  snapshot: ChartSnapshot;
  drawings: ChartDrawing[];
}

class DrawingOverlayRenderer implements IPrimitivePaneRenderer {
  constructor(
    private readonly chart: IChartApiBase<Time> | null,
    private readonly series: ISeriesApi<"Candlestick", Time> | null,
    private readonly drawings: ChartDrawing[],
    private readonly selectedId: number | null,
    private readonly hoveredId: number | null,
    private readonly draft: DraftDrawing | null,
    private readonly snapshotOverlay: SnapshotOverlayMeta | null,
  ) {}

  draw(target: DrawTarget): void {
    const chart = this.chart;
    const series = this.series;
    if (!chart || !series) return;

    const timeScale = chart.timeScale();
    const toX = (t: number): number | null =>
      timeScale.timeToCoordinate(t as Time);
    const toY = (p: number): number | null => series.priceToCoordinate(p);

    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      const renderDrawing = (
        d: Pick<ChartDrawing, "tool_type" | "points" | "style" | "label" | "visible">,
        opts: {
          selected?: boolean;
          hovered?: boolean;
          isOverlay?: boolean;
          isDraft?: boolean;
        } = {},
      ) => {
        if (!d.visible || d.points.length === 0) return;

        const baseColor =
          d.style.color && d.style.color !== FIB_MULTICOLOR_VALUE
            ? d.style.color
            : "#2962ff";
        const strokeColor = opts.isOverlay ? "#f59e0b" : baseColor;

        ctx.save();
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = opts.selected ? d.style.line_width + 1 : d.style.line_width || 2;
        if (d.style.line_style === "dashed" || opts.isOverlay) {
          ctx.setLineDash([6, 4]);
        } else if (d.style.line_style === "dotted") {
          ctx.setLineDash([2, 3]);
        }

        const p0 = d.points[0];
        const p1 = d.points[1];
        const p2 = d.points[2];

        switch (d.tool_type) {
          case "HLINE": {
            const y = toY(p0.price);
            if (y === null) break;
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(mediaSize.width, y);
            ctx.stroke();

            if (d.style.show_labels) {
              const txt = `${d.label ? `${d.label} ` : ""}R$ ${p0.price.toFixed(2)}`;
              ctx.font = "bold 10px monospace";
              const tw = ctx.measureText(txt).width + 8;
              const badgeColor = opts.isOverlay ? "#f59e0b" : baseColor;
              ctx.fillStyle = opts.isOverlay ? "rgba(245, 158, 11, 0.9)" : badgeColor;
              ctx.fillRect(8, y - 16, tw, 15);
              ctx.fillStyle = getContrastTextColor(badgeColor);
              ctx.fillText(txt, 12, y - 5);
            }
            break;
          }

          case "HZONE": {
            if (!p1) break;
            const y0 = toY(p0.price);
            const y1 = toY(p1.price);
            if (y0 === null || y1 === null) break;
            const top = Math.min(y0, y1);
            const h = Math.max(2, Math.abs(y1 - y0));
            ctx.fillStyle = opts.isOverlay
              ? "rgba(245, 158, 11, 0.14)"
              : d.style.fill_color || hexToRgba(baseColor, 0.14);
            ctx.fillRect(0, top, mediaSize.width, h);
            ctx.beginPath();
            ctx.moveTo(0, top);
            ctx.lineTo(mediaSize.width, top);
            ctx.moveTo(0, top + h);
            ctx.lineTo(mediaSize.width, top + h);
            ctx.stroke();
            if (!opts.isDraft && d.style.show_labels !== false) {
              this.drawAnnotationTag(
                ctx,
                8,
                top + 4,
                d.label,
                strokeColor,
                mediaSize.width,
                mediaSize.height,
                opts.isOverlay,
              );
            }
            break;
          }

          case "TRENDLINE": {
            if (!p1) break;
            const x0 = toX(p0.time);
            const y0 = toY(p0.price);
            const x1 = toX(p1.time);
            const y1 = toY(p1.price);
            if (x0 === null || y0 === null || x1 === null || y1 === null) break;
            ctx.beginPath();
            ctx.moveTo(x0, y0);
            ctx.lineTo(x1, y1);
            ctx.stroke();
            this.drawAnchor(ctx, x0, y0, strokeColor, opts.selected);
            this.drawAnchor(ctx, x1, y1, strokeColor, opts.selected);
            if (!opts.isDraft && d.style.show_labels !== false) {
              this.drawAnnotationTag(
                ctx,
                (x0 + x1) / 2,
                (y0 + y1) / 2 - 22,
                d.label,
                strokeColor,
                mediaSize.width,
                mediaSize.height,
                opts.isOverlay,
                true,
              );
            }
            break;
          }

          case "FREE_LINE": {
            const x0 = toX(p0.time);
            const y0 = toY(p0.price);
            if (x0 === null || y0 === null) break;

            const endpointFont = "bold 10px JetBrains Mono, ui-monospace, monospace";

            if (!p1) {
              this.drawAnchor(ctx, x0, y0, strokeColor, true);
              if (d.style.show_labels !== false) {
                const label0 = formatFreeLinePrice(p0.price);
                const w0 = this.measureBadgeWidth(ctx, label0, endpointFont, 12);
                const { first } = computeFreeLineEndpointBadgeRects({
                  x0,
                  y0,
                  w0,
                  paneWidth: mediaSize.width,
                  paneHeight: mediaSize.height,
                  badgeHeight: FREE_LINE_BADGE_HEIGHT,
                });
                this.drawPillBadge(ctx, first, label0, {
                  bgColor: "rgba(15, 19, 29, 0.92)",
                  borderColor: strokeColor,
                  textColor: opts.isOverlay ? "#fde68a" : "#e5e9f0",
                  font: endpointFont,
                });
              }
              break;
            }

            const x1 = toX(p1.time);
            const y1 = toY(p1.price);
            if (x1 === null || y1 === null) break;

            ctx.beginPath();
            ctx.moveTo(x0, y0);
            ctx.lineTo(x1, y1);
            ctx.stroke();

            this.drawAnchor(ctx, x0, y0, strokeColor, opts.selected);
            this.drawAnchor(ctx, x1, y1, strokeColor, opts.selected);

            if (d.style.show_labels !== false) {
              const label0 = formatFreeLinePrice(p0.price);
              const label1 = formatFreeLinePrice(p1.price);
              const w0 = this.measureBadgeWidth(ctx, label0, endpointFont, 12);
              const w1 = this.measureBadgeWidth(ctx, label1, endpointFont, 12);
              const { first, second } = computeFreeLineEndpointBadgeRects({
                x0,
                y0,
                w0,
                x1,
                y1,
                w1,
                paneWidth: mediaSize.width,
                paneHeight: mediaSize.height,
                badgeHeight: FREE_LINE_BADGE_HEIGHT,
              });
              const badgeStyle = {
                bgColor: opts.selected
                  ? "rgba(22, 27, 39, 0.95)"
                  : "rgba(15, 19, 29, 0.88)",
                borderColor: strokeColor,
                textColor: opts.isOverlay ? "#fde68a" : "#e5e9f0",
                font: endpointFont,
              };
              this.drawPillBadge(ctx, first, label0, badgeStyle);
              if (second) {
                this.drawPillBadge(ctx, second, label1, badgeStyle);
              }
            }

            if (opts.hovered || opts.isDraft) {
              const pct = computeFreeLinePctDiff(p0, p1);
              if (pct !== null) {
                const pctText = formatPct(pct);
                const pctFont = "bold 11px JetBrains Mono, ui-monospace, monospace";
                const pctWidth = this.measureBadgeWidth(ctx, pctText, pctFont, 14);
                const pctRect = computeFreeLineMidpointBadgeRect({
                  x0,
                  y0,
                  x1,
                  y1,
                  width: pctWidth,
                  paneWidth: mediaSize.width,
                  paneHeight: mediaSize.height,
                  height: 19,
                });
                const borderColor =
                  pct > 0 ? "#26a69a" : pct < 0 ? "#ef5350" : "#9099ad";
                const textColor =
                  pct > 0 ? "#26a69a" : pct < 0 ? "#ef5350" : "#e5e9f0";
                this.drawPillBadge(ctx, pctRect, pctText, {
                  bgColor: "rgba(15, 19, 29, 0.95)",
                  borderColor,
                  textColor,
                  font: pctFont,
                  lineWidth: 1.25,
                });
              }
            }
            if (!opts.isDraft && d.style.show_labels !== false) {
              this.drawAnnotationTag(
                ctx,
                (x0 + x1) / 2,
                (y0 + y1) / 2 - (opts.hovered ? 32 : 20),
                d.label,
                strokeColor,
                mediaSize.width,
                mediaSize.height,
                opts.isOverlay,
                true,
              );
            }
            break;
          }

          case "RAY": {
            if (!p1) break;
            const x0 = toX(p0.time);
            const y0 = toY(p0.price);
            const x1 = toX(p1.time);
            const y1 = toY(p1.price);
            if (x0 === null || y0 === null || x1 === null || y1 === null) break;
            const dx = x1 - x0;
            const dy = y1 - y0;
            const scale = Math.abs(dx) > 0.1 ? (mediaSize.width - x0) / dx : 0;
            const ex = Math.abs(dx) > 0.1 ? mediaSize.width : x1;
            const ey = Math.abs(dx) > 0.1 ? y0 + dy * scale : y1;
            ctx.beginPath();
            ctx.moveTo(x0, y0);
            ctx.lineTo(ex, ey);
            ctx.stroke();
            this.drawAnchor(ctx, x0, y0, strokeColor, opts.selected);
            this.drawAnchor(ctx, x1, y1, strokeColor, opts.selected);
            if (!opts.isDraft && d.style.show_labels !== false) {
              this.drawAnnotationTag(
                ctx,
                (x0 + x1) / 2,
                (y0 + y1) / 2 - 22,
                d.label,
                strokeColor,
                mediaSize.width,
                mediaSize.height,
                opts.isOverlay,
                true,
              );
            }
            break;
          }

          case "CHANNEL": {
            if (!p1 || !p2) break;
            const x0 = toX(p0.time);
            const y0 = toY(p0.price);
            const x1 = toX(p1.time);
            const y1 = toY(p1.price);
            const y2 = toY(p2.price);
            if (x0 === null || y0 === null || x1 === null || y1 === null || y2 === null) break;
            const x2 = toX(p2.time) ?? x1;
            const tFrac = Math.abs(x1 - x0) > 1 ? (x2 - x0) / (x1 - x0) : 0;
            const baseAtX2 = y0 + (y1 - y0) * tFrac;
            const dyOff = y2 - baseAtX2;

            // Preenchimento translúcido do canal
            ctx.fillStyle = opts.isOverlay
              ? "rgba(245, 158, 11, 0.10)"
              : d.style.fill_color || hexToRgba(baseColor, 0.1);
            ctx.beginPath();
            ctx.moveTo(x0, y0);
            ctx.lineTo(x1, y1);
            ctx.lineTo(x1, y1 + dyOff);
            ctx.lineTo(x0, y0 + dyOff);
            ctx.closePath();
            ctx.fill();

            // Bordas superior e inferior
            ctx.beginPath();
            ctx.moveTo(x0, y0);
            ctx.lineTo(x1, y1);
            ctx.moveTo(x0, y0 + dyOff);
            ctx.lineTo(x1, y1 + dyOff);
            ctx.stroke();

            // Linha mediana (50%)
            ctx.save();
            ctx.setLineDash([4, 4]);
            ctx.globalAlpha = 0.7;
            ctx.beginPath();
            ctx.moveTo(x0, y0 + dyOff / 2);
            ctx.lineTo(x1, y1 + dyOff / 2);
            ctx.stroke();
            ctx.restore();

            this.drawAnchor(ctx, x0, y0, strokeColor, opts.selected);
            this.drawAnchor(ctx, x1, y1, strokeColor, opts.selected);
            this.drawAnchor(ctx, x2, y2, strokeColor, opts.selected);
            if (!opts.isDraft && d.style.show_labels !== false) {
              const topMidY = Math.min(
                (y0 + y1) / 2,
                (y0 + dyOff + y1 + dyOff) / 2,
              );
              this.drawAnnotationTag(
                ctx,
                (x0 + x1) / 2,
                topMidY - 22,
                d.label,
                strokeColor,
                mediaSize.width,
                mediaSize.height,
                opts.isOverlay,
                true,
              );
            }
            break;
          }

          case "FIB_RETRACE": {
            if (!p1) break;
            const x0 = toX(p0.time) ?? 0;
            const x1 = toX(p1.time) ?? mediaSize.width;
            const left = Math.min(x0, x1);
            const right = Math.max(Math.max(x0, x1), left + 120);
            const levels = computeFibonacciPrices(
              p0.price,
              p1.price,
              Boolean(d.style.show_extensions),
            );
            const colors = [
              "#9099ad",
              "#ef5350",
              "#f59e0b",
              "#26a69a",
              "#2962ff",
              "#ab47bc",
              "#9099ad",
              "#42a5f5",
              "#66bb6a",
            ];
            const useSingleColor =
              opts.isOverlay ||
              Boolean(d.style.color && d.style.color !== FIB_MULTICOLOR_VALUE);

            levels.forEach((lvl, idx) => {
              const y = toY(lvl.price);
              if (y === null) return;
              const col = opts.isOverlay
                ? "#f59e0b"
                : useSingleColor
                  ? baseColor
                  : colors[idx % colors.length];
              ctx.strokeStyle = col;
              ctx.lineWidth =
                (lvl.level === 0.618 || lvl.level === 0.5 ? 1.8 : 1.1) +
                (opts.selected ? 0.7 : 0);
              ctx.setLineDash(lvl.level > 1 ? [3, 3] : []);
              ctx.beginPath();
              ctx.moveTo(left, y);
              ctx.lineTo(Math.min(right, mediaSize.width), y);
              ctx.stroke();

              ctx.fillStyle = col;
              ctx.font = "10px monospace";
              ctx.fillText(`${lvl.label} (R$ ${lvl.price.toFixed(2)})`, left + 4, y - 3);
            });
            if (!opts.isDraft && d.style.show_labels !== false && d.label?.trim()) {
              const ys = levels
                .map((l) => toY(l.price))
                .filter((v): v is number => v !== null);
              if (ys.length > 0) {
                this.drawAnnotationTag(
                  ctx,
                  left + 4,
                  Math.min(...ys) - 32,
                  d.label,
                  strokeColor,
                  mediaSize.width,
                  mediaSize.height,
                  opts.isOverlay,
                );
              }
            }
            break;
          }
        }
        ctx.restore();
      };

      // Desenhos ativos salvos (o desenho em hover é renderizado por último para manter o badge visível)
      for (const d of this.drawings) {
        if (d.id === this.hoveredId) continue;
        renderDrawing(d, {
          selected: d.id === this.selectedId,
          hovered: false,
        });
      }
      if (this.hoveredId !== null) {
        const hoveredDrawing = this.drawings.find((d) => d.id === this.hoveredId);
        if (hoveredDrawing) {
          renderDrawing(hoveredDrawing, {
            selected: true,
            hovered: true,
          });
        }
      }

      // Sobreposição de Snapshot (estudo salvo para validar se deu certo!)
      if (this.snapshotOverlay) {
        const snap = this.snapshotOverlay.snapshot;
        for (const sd of this.snapshotOverlay.drawings) {
          renderDrawing(sd, { isOverlay: true });
        }

        // Linhas horizontais de Ref / Alvo / Stop do estudo
        const drawRef = (price: number | null, label: string, color: string) => {
          if (price === null) return;
          const y = toY(price);
          if (y === null) return;
          ctx.save();
          ctx.strokeStyle = color;
          ctx.setLineDash([5, 5]);
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(mediaSize.width, y);
          ctx.stroke();
          ctx.fillStyle = color;
          ctx.font = "bold 10px monospace";
          ctx.fillText(`${label}: R$ ${price.toFixed(2)}`, mediaSize.width - 140, y - 4);
          ctx.restore();
        };

        drawRef(snap.ref_price, "ESTUDO REF", "#f59e0b");
        drawRef(snap.target_price, "ALVO", "#26a69a");
        drawRef(snap.stop_price, "STOP", "#ef5350");

        // Marcação vertical na data do estudo
        const createdUnix = Math.floor(new Date(snap.created_at.replace(" ", "T") + "Z").getTime() / 1000);
        const vx = toX(createdUnix);
        if (vx !== null) {
          ctx.save();
          ctx.strokeStyle = "rgba(245, 158, 11, 0.85)";
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.moveTo(vx, 0);
          ctx.lineTo(vx, mediaSize.height);
          ctx.stroke();
          ctx.restore();
        }
      }

      // Pré-visualização de desenho em andamento
      if (this.draft && this.draft.points.length > 0) {
        renderDrawing(
          {
            tool_type: this.draft.toolType,
            points: this.draft.points,
            style: {
              color: this.draft.color,
              line_width: 2,
              line_style: "dashed",
              fill_color: "rgba(41, 98, 255, 0.12)",
              show_labels: true,
              show_extensions: false,
            },
            label: "Rascunho",
            visible: true,
          },
          { isDraft: true },
        );
      }
    });
  }

  private measureBadgeWidth(
    ctx: CanvasRenderingContext2D,
    text: string,
    font: string,
    paddingX: number,
  ): number {
    ctx.save();
    ctx.font = font;
    const width = Math.ceil(ctx.measureText(text).width + paddingX);
    ctx.restore();
    return width;
  }

  private drawRoundedRectPath(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
  ): void {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + w - radius, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
    ctx.lineTo(x + w, y + h - radius);
    ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
    ctx.lineTo(x + radius, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
  }

  private drawPillBadge(
    ctx: CanvasRenderingContext2D,
    rect: BadgeRect,
    text: string,
    style: {
      bgColor: string;
      borderColor: string;
      textColor: string;
      font: string;
      lineWidth?: number;
    },
  ): void {
    ctx.save();
    ctx.setLineDash([]);
    this.drawRoundedRectPath(ctx, rect.x, rect.y, rect.width, rect.height, 4);
    ctx.fillStyle = style.bgColor;
    ctx.fill();
    ctx.strokeStyle = style.borderColor;
    ctx.lineWidth = style.lineWidth ?? 1;
    ctx.stroke();
    ctx.font = style.font;
    ctx.fillStyle = style.textColor;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, rect.x + rect.width / 2, rect.y + rect.height / 2 + 0.5);
    ctx.restore();
  }

  private drawAnchor(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    color: string,
    selected?: boolean,
  ): void {
    ctx.save();
    ctx.fillStyle = selected ? "#ffffff" : color;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(x, y, selected ? 4.5 : 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  private drawAnnotationTag(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    rawLabel: string | null | undefined,
    strokeColor: string,
    paneWidth: number,
    paneHeight: number,
    isOverlay?: boolean,
    centerHorizontally = false,
  ): void {
    const text = rawLabel?.trim();
    if (!text) return;
    const font = "600 10px Inter, -apple-system, sans-serif";
    const width = this.measureBadgeWidth(ctx, text, font, 12);
    const height = 16;
    const leftX = centerHorizontally ? x - width / 2 : x;
    const clampedX = Math.max(6, Math.min(leftX, Math.max(6, paneWidth - width - 6)));
    const clampedY = Math.max(4, Math.min(y, Math.max(4, paneHeight - height - 4)));
    this.drawPillBadge(
      ctx,
      { x: clampedX, y: clampedY, width, height },
      text,
      {
        bgColor: "rgba(15, 19, 29, 0.90)",
        borderColor: strokeColor,
        textColor: isOverlay ? "#fde68a" : "#e5e9f0",
        font,
      },
    );
  }
}

export class DrawingOverlayPrimitive implements ISeriesPrimitive<Time> {
  private chart: IChartApiBase<Time> | null = null;
  private series: ISeriesApi<"Candlestick", Time> | null = null;
  private requestUpdate: (() => void) | null = null;
  private drawings: ChartDrawing[] = [];
  private selectedId: number | null = null;
  private hoveredId: number | null = null;
  private draft: DraftDrawing | null = null;
  private snapshotOverlay: SnapshotOverlayMeta | null = null;
  private readonly view: IPrimitivePaneView;

  constructor() {
    this.view = {
      zOrder: () => "top",
      renderer: () =>
        new DrawingOverlayRenderer(
          this.chart,
          this.series,
          this.drawings,
          this.selectedId,
          this.hoveredId,
          this.draft,
          this.snapshotOverlay,
        ),
    };
  }

  attached(param: SeriesAttachedParameter<Time>): void {
    this.chart = param.chart;
    this.series = param.series as ISeriesApi<"Candlestick", Time>;
    this.requestUpdate = param.requestUpdate;
  }

  detached(): void {
    this.chart = null;
    this.series = null;
    this.requestUpdate = null;
  }

  setState(state: {
    drawings?: ChartDrawing[];
    selectedId?: number | null;
    hoveredId?: number | null;
    draft?: DraftDrawing | null;
    snapshotOverlay?: SnapshotOverlayMeta | null;
  }): void {
    if (state.drawings !== undefined) this.drawings = state.drawings;
    if (state.selectedId !== undefined) this.selectedId = state.selectedId;
    if (state.hoveredId !== undefined) this.hoveredId = state.hoveredId;
    if (state.draft !== undefined) this.draft = state.draft;
    if (state.snapshotOverlay !== undefined) this.snapshotOverlay = state.snapshotOverlay;
    this.requestUpdate?.();
  }

  setHoveredId(id: number | null): void {
    if (this.hoveredId === id) return;
    this.hoveredId = id;
    this.requestUpdate?.();
  }

  private findHit(x: number, y: number, tolerance = 8): DrawingHitResult | null {
    if (!this.chart || !this.series || this.drawings.length === 0) return null;
    const paneSize = this.chart.paneSize(0);
    if (paneSize.width <= 0) return null;
    const timeScale = this.chart.timeScale();
    const series = this.series;
    return findDrawingAtPoint(
      this.drawings,
      { x, y },
      {
        toX: (t: number) => timeScale.timeToCoordinate(t as Time),
        toY: (p: number) => series.priceToCoordinate(p),
      },
      paneSize.width,
      tolerance,
      paneSize.height,
    );
  }

  findDrawingAt(x: number, y: number, tolerance = 8): ChartDrawing | null {
    return this.findHit(x, y, tolerance)?.drawing ?? null;
  }

  hitTest(x: number, y: number): PrimitiveHoveredItem | null {
    if (this.draft && this.draft.points.length > 0) return null;
    const hit = this.findHit(x, y);
    if (!hit) return null;
    return {
      externalId: String(hit.drawing.id),
      cursorStyle: "pointer",
      zOrder: "top",
      distance: hit.distance,
      hitTestPriority: hit.priority,
    };
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return [this.view];
  }
}
