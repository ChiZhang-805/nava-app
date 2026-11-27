import { useId, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { chartCurvePath, type ChartCurveMode } from "../services/chartCurves";
import "./line-trend-chart.css";

export interface LineTrendPoint {
  id: string;
  label: string;
  value: number;
  lower?: number | null;
  upper?: number | null;
  missing?: boolean;
}

function clampScore(value: number) {
  return Math.min(100, Math.max(0, value));
}

export default function LineTrendChart({
  points,
  ariaLabel,
  tone = "mood",
  compact = false,
  scale = "score",
  verticalEmphasis = false,
  curve = "bump",
  showAllDates = false,
  showValues = true,
  dateLabelEvery = 2,
  rangeFloorRatio = 0,
  showArea = true,
  showConfidenceBand = true,
  readableLabels = false,
  presentation = "default",
  showYAxis = true,
  animateReport = false,
  spreadToEdges = false,
  domain,
  valueFormatter = (value) => Math.round(value).toString(),
}: {
  points: LineTrendPoint[];
  ariaLabel: string;
  tone?: "mood" | "rhythm";
  compact?: boolean;
  scale?: "score" | "auto" | "range";
  verticalEmphasis?: boolean;
  curve?: ChartCurveMode;
  showAllDates?: boolean;
  showValues?: boolean;
  dateLabelEvery?: number;
  rangeFloorRatio?: number;
  showArea?: boolean;
  showConfidenceBand?: boolean;
  readableLabels?: boolean;
  presentation?: "default" | "report";
  showYAxis?: boolean;
  animateReport?: boolean;
  spreadToEdges?: boolean;
  domain?: readonly [number, number];
  valueFormatter?: (value: number) => string;
}) {
  const rawId = useId();
  const container = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 360, height: 240 });
  const report = presentation === "report";
  const hasRecords = points.some((point) => !point.missing);
  useLayoutEffect(() => {
    const element = container.current;
    if ((!report && !spreadToEdges) || !element || !hasRecords) return;
    // Use layout pixels, not getBoundingClientRect: device previews and the
    // adjacent carousel cards may be transformed. Their axes must not rescale.
    const observer = new ResizeObserver(([entry]) => {
      const width = Math.round(entry.contentRect.width);
      const height = Math.round(entry.contentRect.height);
      if (width <= 0 || height <= 0) return;
      setSize((previous) => previous.width === width && previous.height === height ? previous : { width, height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [report, spreadToEdges, hasRecords]);
  const recordedPoints = points.filter((point) => !point.missing);
  if (recordedPoints.length === 0) return null;
  const gradientId = `trend-gradient-${rawId.replace(/:/g, "")}`;
  const areaGradientId = `trend-area-gradient-${rawId.replace(/:/g, "")}`;
  // Compact dashboard cards are considerably wider than they are tall. Give
  // them a matching internal coordinate system so the browser does not center
  // a narrow 320px plot and leave large unused gutters on both sides.
  const width = report || spreadToEdges ? Math.max(120, size.width) : compact ? 600 : 360;
  const height = report || spreadToEdges ? Math.max(80, size.height) : compact ? (verticalEmphasis ? 320 : 148) : 184;
  const horizontalInset = spreadToEdges ? 18 : readableLabels ? 36 : compact ? 22 : 20;
  let left = report ? (showYAxis ? 42 : 10) : horizontalInset;
  const right = width - (report ? 10 : horizontalInset);
  const top = report ? 12 : spreadToEdges ? 30 : readableLabels ? 40 : compact ? (verticalEmphasis ? 24 : 18) : 22;
  const bottom = report ? height - 30 : spreadToEdges ? height - 43 : compact ? (verticalEmphasis ? 258 : 108) : 142;
  const dateY = report ? height - 7 : spreadToEdges ? height - 9 : readableLabels ? height - 12 : compact ? (verticalEmphasis ? height - 5 : 136) : 169;
  const spanY = bottom - top;
  const valueBottom = scale === "range"
    ? bottom - spanY * Math.min(0.6, Math.max(0, rangeFloorRatio))
    : bottom;
  const valueSpanY = valueBottom - top;
  const scaleValues = (scale === "range"
    ? recordedPoints.map((point) => point.value)
    : recordedPoints.flatMap((point) => [point.value, point.lower, point.upper]))
    .filter((value): value is number => value != null);
  const rawMin = Math.min(...scaleValues);
  const rawMax = Math.max(...scaleValues);
  let domainMin: number;
  let domainMax: number;
  if (domain && Number.isFinite(domain[0]) && Number.isFinite(domain[1]) && domain[1] > domain[0]) {
    [domainMin, domainMax] = domain;
  } else if (scale === "range") {
    if (rawMax === rawMin) {
      const padding = Math.max(1, Math.abs(rawMax) * 0.05);
      domainMin = Math.max(0, rawMin - padding);
      domainMax = rawMax + padding;
    } else {
      domainMin = rawMin;
      domainMax = rawMax;
    }
  } else if (scale === "auto") {
    const rawRange = rawMax - rawMin;
    if (verticalEmphasis) {
      // Dashboard energy values typically sit close together. Preserve the
      // real ratios while using most of the available height, rather than
      // rounding the domain out to broad hundreds that visually flatten it.
      const fallbackRange = Math.max(1, Math.abs(rawMax) * 0.08);
      const effectiveRange = rawRange > 0 ? rawRange : fallbackRange;
      const padding = Math.max(1, effectiveRange * 0.08);
      domainMin = Math.max(0, rawMin - padding);
      domainMax = rawMax + padding;
      if (domainMax <= domainMin) domainMax = domainMin + effectiveRange;
    } else {
      const effectiveRange = Math.max(1, rawRange);
      const padding = Math.max(1, effectiveRange * 0.18);
      const magnitude = 10 ** Math.max(0, Math.floor(Math.log10((effectiveRange + padding * 2) / 4)));
      domainMin = Math.max(0, Math.floor((rawMin - padding) / magnitude) * magnitude);
      domainMax = Math.ceil((rawMax + padding) / magnitude) * magnitude;
      if (domainMax <= domainMin) domainMax = domainMin + magnitude;
    }
  } else {
    domainMin = Math.max(0, Math.floor((rawMin - 5) / 10) * 10);
    domainMax = Math.min(100, Math.ceil((rawMax + 5) / 10) * 10);
    while (domainMax - domainMin < 30) {
      if (domainMin > 0) domainMin = Math.max(0, domainMin - 10);
      if (domainMax - domainMin >= 30) break;
      if (domainMax < 100) domainMax = Math.min(100, domainMax + 10);
      else break;
    }
    if (domainMax <= domainMin) domainMax = Math.min(100, domainMin + 30);
  }
  const domainSpan = Math.max(1, domainMax - domainMin);
  const axisFormatter = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
  if (report && showYAxis) {
    const longestTick = Math.max(...[domainMin, (domainMin + domainMax) / 2, domainMax].map((value) => axisFormatter.format(value).length));
    left = Math.max(32, Math.min(70, longestTick * 7 + 10));
  }
  const spanX = right - left;
  const xAt = (index: number) => left + (points.length <= 1 ? spanX / 2 : (index / (points.length - 1)) * spanX);
  const yAt = (value: number) => {
    const scaledValue = scale === "score" ? clampScore(value) : value;
    return top + ((domainMax - Math.min(domainMax, Math.max(domainMin, scaledValue))) / domainSpan) * valueSpanY;
  };
  const plottedSegments: Array<Array<{ index: number; x: number; y: number }>> = [];
  points.forEach((point, index) => {
    if (point.missing) return;
    const plottedPoint = { index, x: xAt(index), y: yAt(point.value) };
    if (index > 0 && !points[index - 1].missing && plottedSegments.length > 0) plottedSegments[plottedSegments.length - 1].push(plottedPoint);
    else plottedSegments.push([plottedPoint]);
  });
  const segmentPaths = plottedSegments.map((segment) => chartCurvePath(segment, curve));
  const areaPaths = showArea
    ? plottedSegments.map((segment, index) => segment.length > 1
      ? `${segmentPaths[index]} L ${segment[segment.length - 1].x} ${bottom} L ${segment[0].x} ${bottom} Z`
      : "")
    : [];
  const hasBand = showConfidenceBand && points.length > 1 && points.every((point) => !point.missing && point.lower != null && point.upper != null);
  const bandPoints = hasBand
    ? [
        ...points.map((point, index) => `${xAt(index)},${yAt(point.upper as number)}`),
        ...points.map((_, index) => `${xAt(points.length - index - 1)},${yAt(points[points.length - index - 1].lower as number)}`),
      ].join(" ")
    : "";
  const signature = points.map((point) => `${point.id}:${point.value}:${point.lower ?? ""}:${point.upper ?? ""}:${point.missing ? "missing" : "recorded"}`).join("|");
  const staticMarks: CSSProperties | undefined = report ? { animation: "none", opacity: 1, transform: "none" } : undefined;
  const reportLabelStyle: CSSProperties | undefined = report ? { ...staticMarks, fontSize: 12, fontWeight: 550, fill: "#526f81" } : undefined;
  const dateIndices = new Set(Array.from({ length: Math.min(4, points.length) }, (_, index) => Math.round(index * (points.length - 1) / Math.max(1, Math.min(4, points.length) - 1))));

  return (
    <div ref={container} className={["line-trend-chart", tone, report ? "is-report" : "", report && animateReport ? "is-revealing" : "", verticalEmphasis ? "is-vertically-emphasized" : "", readableLabels ? "has-readable-labels" : ""].filter(Boolean).join(" ")}>
      <svg key={report ? `report-${animateReport}` : undefined} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio={report || spreadToEdges ? "none" : verticalEmphasis ? "xMidYMax meet" : undefined} role="img" aria-label={ariaLabel}>
        <title>{ariaLabel}</title>
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#4ec4f2" />
            <stop offset="55%" stopColor="#147fb9" />
            <stop offset="100%" stopColor="#07527f" />
          </linearGradient>
          <linearGradient id={areaGradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#34afe0" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#34afe0" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {(report ? [0, 0.5, 1] : [0.25, 0.5, 0.75]).map((ratio, index) => {
          const score = domainMin + domainSpan * ratio;
          return (
          <g key={score}><line
            className="trend-grid-line"
            x1={left}
            x2={right}
            y1={yAt(score)}
            y2={yAt(score)}
            style={{ ...staticMarks, "--trend-grid-index": index } as CSSProperties}
          />{report && showYAxis && <text className="trend-axis-value" x={left - 8} y={yAt(score)} dominantBaseline="middle" textAnchor="end" style={reportLabelStyle}>{axisFormatter.format(score)}</text>}</g>
          );
        })}

        {hasBand && <polygon className="trend-confidence-band" points={bandPoints} style={staticMarks} />}
        {areaPaths.map((areaPath, index) => areaPath && <path className="trend-area" d={areaPath} key={`area-${index}`} style={{ fill: `url(#${areaGradientId})` }} />)}
        {segmentPaths.map((linePath, index) => plottedSegments[index].length > 1 && <path key={`trend-${index}-${signature}`} className="trend-line" d={linePath} pathLength={1} style={{ ...(report ? { strokeWidth: 3 } : {}), stroke: `url(#${gradientId})` }} />)}

        {points.map((point, index) => {
          const x = xAt(index);
          const y = point.missing ? null : yAt(point.value);
          const showDate = report ? dateIndices.has(index) : showAllDates || points.length <= 4 || index % Math.max(1, dateLabelEvery) === 0 || index === points.length - 1;
          return (
            <g
              className="trend-point"
              key={`${point.id}-${signature}`}
              data-label={point.label}
              data-value={point.value}
              style={{ ...staticMarks, "--trend-point-index": index } as CSSProperties}
            >
              {!point.missing && y != null && <><circle cx={x} cy={y} r="4.5" style={report ? { "--report-point-delay": `${Math.round(index / Math.max(1, points.length - 1) * 560)}ms` } as CSSProperties : undefined}>
                <title>{`${point.label}: ${valueFormatter(point.value)}`}</title>
              </circle>
              {showValues && <text className="trend-value" x={x} y={Math.max(12, y - 9)} textAnchor="middle" style={reportLabelStyle}>{valueFormatter(point.value)}</text>}
              </>}
              {showDate && <text
                className="trend-date"
                x={x}
                y={dateY}
                textAnchor={report && index === points.length - 1 ? "end" : report && !showYAxis && index === 0 ? "start" : "middle"}
                style={reportLabelStyle}
              >{point.label}</text>}
            </g>
          );
        })}
      </svg>
      <ol className="sr-only">
        {points.map((point) => <li key={point.id}>{point.label}: {point.missing ? "No record" : valueFormatter(point.value)}</li>)}
      </ol>
    </div>
  );
}
