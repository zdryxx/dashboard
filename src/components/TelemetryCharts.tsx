import { computeNetworkAxisMax, formatNetworkSpeed } from '../utils/telemetryEngine';

interface DualLineChartProps {
  downloadValues: number[];
  uploadValues: number[];
  ariaLabel: string;
  smooth?: boolean;
}

interface ChartPoint {
  x: number;
  y: number;
}

function toChartPoints(
  values: number[],
  width: number,
  height: number,
  maxValue: number
): ChartPoint[] {
  if (values.length === 0) return [];
  const stepX = values.length > 1 ? width / (values.length - 1) : width;
  return values.map((val, idx) => {
    const x = idx * stepX;
    const clamped = Math.max(0, Math.min(maxValue, val));
    const y = height - (clamped / maxValue) * (height - 8) - 4;
    return { x, y };
  });
}

function buildLinePath(
  values: number[],
  width: number,
  height: number,
  maxValue: number,
  smooth: boolean
): string {
  const pts = toChartPoints(values, width, height, maxValue);
  if (pts.length === 0) return '';
  if (!smooth || pts.length < 3) {
    return pts
      .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
      .join(' ');
  }

  // Catmull-Rom vers cubique de Bézier (lissage fluide équivalent à LineSmoothness = 0.65)
  const tension = 0.22;
  const segments: string[] = [`M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];

    const cp1x = p1.x + (p2.x - p0.x) * tension;
    const cp1y = Math.max(2, Math.min(height - 2, p1.y + (p2.y - p0.y) * tension));
    const cp2x = p2.x - (p3.x - p1.x) * tension;
    const cp2y = Math.max(2, Math.min(height - 2, p2.y - (p3.y - p1.y) * tension));

    segments.push(
      `C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`
    );
  }
  return segments.join(' ');
}

function buildAreaPath(linePath: string, width: number, height: number): string {
  if (!linePath) return '';
  return `${linePath} L ${width.toFixed(1)} ${height.toFixed(1)} L 0 ${height.toFixed(1)} Z`;
}

export function NetworkBandwidthChart({
  downloadValues,
  uploadValues,
  ariaLabel,
  smooth = false,
}: DualLineChartProps) {
  const width = 492;
  const leftMargin = 72;
  const height = 160;
  const maxAxis = computeNetworkAxisMax([...downloadValues, ...uploadValues]);

  const downPath = buildLinePath(downloadValues, width, height, maxAxis, smooth);
  const upPath = buildLinePath(uploadValues, width, height, maxAxis, smooth);
  const downArea = buildAreaPath(downPath, width, height);
  const upArea = buildAreaPath(upPath, width, height);

  const ticks = [maxAxis, maxAxis / 2, 0];

  return (
    <div className="relative h-[176px] w-full" data-testid="network-bandwidth-chart">
      <svg
        viewBox={`0 0 ${width + leftMargin} ${height + 10}`}
        className="h-full w-full overflow-visible"
        role="img"
        aria-label={ariaLabel}
        preserveAspectRatio="none"
      >
        {smooth ? (
          <defs>
            <linearGradient id="hudNetDownGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#60CDFF" stopOpacity="0.36" />
              <stop offset="100%" stopColor="#60CDFF" stopOpacity="0" />
            </linearGradient>
            <linearGradient id="hudNetUpGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#34D399" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#34D399" stopOpacity="0" />
            </linearGradient>
          </defs>
        ) : null}

        <g transform={`translate(${leftMargin}, 4)`}>
          {ticks.map((tick) => {
            const y = height - (tick / maxAxis) * (height - 8) - 4;
            return (
              <g key={tick}>
                <line
                  x1={0}
                  y1={y}
                  x2={width}
                  y2={y}
                  stroke="rgba(148,163,184,0.14)"
                  strokeWidth={1}
                />
                <text
                  x={-8}
                  y={y + 3.5}
                  textAnchor="end"
                  fill="#94A3B8"
                  fontSize="10"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {formatNetworkSpeed(tick)}
                </text>
              </g>
            );
          })}

          {downArea ? (
            <path d={downArea} fill={smooth ? 'url(#hudNetDownGrad)' : 'rgba(96, 205, 255, 0.14)'} />
          ) : null}
          {upArea ? (
            <path d={upArea} fill={smooth ? 'url(#hudNetUpGrad)' : 'rgba(52, 211, 153, 0.10)'} />
          ) : null}

          {downPath ? (
            <path
              d={downPath}
              fill="none"
              stroke="#60CDFF"
              strokeWidth={smooth ? 2.25 : 2}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          ) : null}
          {upPath ? (
            <path
              d={upPath}
              fill="none"
              stroke="#34D399"
              strokeWidth={smooth ? 2.25 : 2}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          ) : null}
        </g>
      </svg>
    </div>
  );
}

interface PingSparkChartProps {
  values: (number | null)[];
  ariaLabel: string;
  smooth?: boolean;
}

export function PingLatencyChart({ values, ariaLabel, smooth = false }: PingSparkChartProps) {
  const width = 300;
  const height = 112;
  const numericValues = values.map((v) => v ?? 0);
  const peak = Math.max(40, ...numericValues);
  const maxAxis = Math.ceil(peak / 20) * 20;

  const linePath = buildLinePath(numericValues, width, height, maxAxis, smooth);
  const areaPath = buildAreaPath(linePath, width, height);
  const ticks = [maxAxis, Math.round(maxAxis / 2), 0];

  return (
    <div className="relative h-[124px] w-full" data-testid="ping-latency-chart">
      <svg
        viewBox={`0 0 ${width + 36} ${height + 8}`}
        className="h-full w-full overflow-visible"
        role="img"
        aria-label={ariaLabel}
        preserveAspectRatio="none"
      >
        {smooth ? (
          <defs>
            <linearGradient id="hudPingGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#A78BFA" stopOpacity="0.34" />
              <stop offset="100%" stopColor="#A78BFA" stopOpacity="0" />
            </linearGradient>
          </defs>
        ) : null}

        <g transform="translate(36, 4)">
          {ticks.map((tick) => {
            const y = height - (tick / maxAxis) * (height - 8) - 4;
            return (
              <g key={tick}>
                <line
                  x1={0}
                  y1={y}
                  x2={width}
                  y2={y}
                  stroke="rgba(148,163,184,0.14)"
                  strokeWidth={1}
                />
                <text
                  x={-6}
                  y={y + 3.5}
                  textAnchor="end"
                  fill="#94A3B8"
                  fontSize="10"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {tick}
                </text>
              </g>
            );
          })}

          {areaPath ? (
            <path d={areaPath} fill={smooth ? 'url(#hudPingGrad)' : 'rgba(167, 139, 250, 0.16)'} />
          ) : null}
          {linePath ? (
            <path
              d={linePath}
              fill="none"
              stroke="#A78BFA"
              strokeWidth={smooth ? 2.25 : 2}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          ) : null}
        </g>
      </svg>
    </div>
  );
}
