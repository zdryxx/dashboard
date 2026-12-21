import { computeNetworkAxisMax, formatNetworkSpeed } from '../utils/telemetryEngine';

interface DualLineChartProps {
  downloadValues: number[];
  uploadValues: number[];
  ariaLabel: string;
}

function buildLinePath(values: number[], width: number, height: number, maxValue: number): string {
  if (values.length === 0) return '';
  const stepX = values.length > 1 ? width / (values.length - 1) : width;
  return values
    .map((val, idx) => {
      const x = idx * stepX;
      const clamped = Math.max(0, Math.min(maxValue, val));
      const y = height - (clamped / maxValue) * (height - 8) - 4;
      return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(' ');
}

function buildAreaPath(linePath: string, width: number, height: number): string {
  if (!linePath) return '';
  return `${linePath} L ${width.toFixed(1)} ${height.toFixed(1)} L 0 ${height.toFixed(1)} Z`;
}

export function NetworkBandwidthChart({
  downloadValues,
  uploadValues,
  ariaLabel,
}: DualLineChartProps) {
  const width = 492;
  const leftMargin = 72;
  const height = 160;
  const maxAxis = computeNetworkAxisMax([...downloadValues, ...uploadValues]);

  const downPath = buildLinePath(downloadValues, width, height, maxAxis);
  const upPath = buildLinePath(uploadValues, width, height, maxAxis);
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
                  stroke="rgba(255,255,255,0.07)"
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

          {downArea ? <path d={downArea} fill="rgba(96, 205, 255, 0.14)" /> : null}
          {upArea ? <path d={upArea} fill="rgba(52, 211, 153, 0.10)" /> : null}

          {downPath ? (
            <path
              d={downPath}
              fill="none"
              stroke="#60CDFF"
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          ) : null}
          {upPath ? (
            <path
              d={upPath}
              fill="none"
              stroke="#34D399"
              strokeWidth={2}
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
}

export function PingLatencyChart({ values, ariaLabel }: PingSparkChartProps) {
  const width = 300;
  const height = 112;
  const numericValues = values.map((v) => v ?? 0);
  const peak = Math.max(40, ...numericValues);
  const maxAxis = Math.ceil(peak / 20) * 20;

  const linePath = buildLinePath(numericValues, width, height, maxAxis);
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
                  stroke="rgba(255,255,255,0.07)"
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

          {areaPath ? <path d={areaPath} fill="rgba(167, 139, 250, 0.16)" /> : null}
          {linePath ? (
            <path
              d={linePath}
              fill="none"
              stroke="#A78BFA"
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          ) : null}
        </g>
      </svg>
    </div>
  );
}
