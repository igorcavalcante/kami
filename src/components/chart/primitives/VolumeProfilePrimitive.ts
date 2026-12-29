import type {
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  SeriesAttachedParameter,
  Time,
} from "lightweight-charts";
import type { VolumeProfileResult } from "../../../types/kami";

type DrawTarget = Parameters<IPrimitivePaneRenderer["draw"]>[0];

class VolumeProfileRenderer implements IPrimitivePaneRenderer {
  constructor(
    private readonly profile: VolumeProfileResult | null,
    private readonly series: ISeriesApi<"Candlestick", Time> | null,
  ) {}

  draw(target: DrawTarget): void {
    const profile = this.profile;
    const series = this.series;
    if (!profile || !series || profile.bins.length === 0) return;

    const maxBinVol = Math.max(...profile.bins.map((b) => b.total_volume), 0);
    if (maxBinVol <= 0) return;

    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      const maxBarWidth = Math.min(130, mediaSize.width * 0.18);
      const rightEdge = mediaSize.width;

      for (const bin of profile.bins) {
        const yHigh = series.priceToCoordinate(bin.price_high);
        const yLow = series.priceToCoordinate(bin.price_low);
        if (yHigh === null || yLow === null) continue;

        const top = Math.min(yHigh, yLow);
        const height = Math.max(1.5, Math.abs(yLow - yHigh) - 1);
        const totalW = (bin.total_volume / maxBinVol) * maxBarWidth;
        const upW = (bin.up_volume / maxBinVol) * maxBarWidth;
        const downW = totalW - upW;

        const alpha = bin.is_value_area ? 0.28 : 0.11;
        ctx.fillStyle = `rgba(38, 166, 154, ${alpha})`;
        ctx.fillRect(rightEdge - totalW, top, upW, height);

        ctx.fillStyle = `rgba(239, 83, 80, ${alpha})`;
        ctx.fillRect(rightEdge - downW, top, downW, height);

        if (bin.is_poc) {
          ctx.save();
          ctx.setLineDash([4, 4]);
          ctx.strokeStyle = "rgba(245, 158, 11, 0.72)";
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(0, top + height / 2);
          ctx.lineTo(rightEdge, top + height / 2);
          ctx.stroke();
          ctx.restore();

          if (mediaSize.width > 360) {
            ctx.fillStyle = "rgba(15, 19, 29, 0.78)";
            ctx.fillRect(rightEdge - maxBarWidth - 32, top + height / 2 - 12, 28, 12);
            ctx.fillStyle = "#f59e0b";
            ctx.font = "bold 9px monospace";
            ctx.fillText("POC", rightEdge - maxBarWidth - 28, top + height / 2 - 3);
          }
        }
      }

      // Linhas sutis de Value Area (VAH / VAL)
      const drawLevel = (price: number | null, label: string, color: string) => {
        if (price === null) return;
        const y = series.priceToCoordinate(price);
        if (y === null) return;
        ctx.save();
        ctx.setLineDash([3, 5]);
        ctx.strokeStyle = color;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(mediaSize.width - maxBarWidth - 20, y);
        ctx.lineTo(rightEdge, y);
        ctx.stroke();
        if (mediaSize.width > 420) {
          ctx.fillStyle = color;
          ctx.font = "9px monospace";
          ctx.fillText(label, mediaSize.width - maxBarWidth - 44, y + 3);
        }
        ctx.restore();
      };

      drawLevel(profile.vah_price, "VAH", "rgba(112, 165, 255, 0.5)");
      drawLevel(profile.val_price, "VAL", "rgba(112, 165, 255, 0.5)");
    });
  }
}

export class VolumeProfilePrimitive implements ISeriesPrimitive<Time> {
  private profile: VolumeProfileResult | null = null;
  private series: ISeriesApi<"Candlestick", Time> | null = null;
  private requestUpdate: (() => void) | null = null;
  private readonly view: IPrimitivePaneView;

  constructor() {
    this.view = {
      zOrder: () => "bottom",
      renderer: () => new VolumeProfileRenderer(this.profile, this.series),
    };
  }

  attached(param: SeriesAttachedParameter<Time>): void {
    this.series = param.series as ISeriesApi<"Candlestick", Time>;
    this.requestUpdate = param.requestUpdate;
  }

  detached(): void {
    this.series = null;
    this.requestUpdate = null;
  }

  setProfile(profile: VolumeProfileResult | null): void {
    this.profile = profile;
    this.requestUpdate?.();
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return [this.view];
  }
}
