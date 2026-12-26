// The equity of a trading bot's book over time, as a small line without axes (1 = where it started).

/** One step of the book: time, equity, and for the learning trader its level then. */
export type CurvePoint = [at: number, equity: number, level?: number];

/** `label` says the line in words. Dots mark where the level changed. */
export function curveChart(curve: readonly CurvePoint[], label: string): SVGSVGElement {
  const width = 300;
  const height = 64;
  const values = curve.map(([, equity]) => equity);
  const low = Math.min(1, ...values);
  const high = Math.max(1, ...values);
  const span = high - low || 1;
  const first = curve[0]![0];
  const last = curve[curve.length - 1]![0];
  const x = (t: number) => (last > first ? ((t - first) / (last - first)) * width : 0);
  const y = (v: number) => height - 4 - ((v - low) / span) * (height - 8);
  const points = curve.map(([t, equity]) => `${x(t).toFixed(1)},${y(equity).toFixed(1)}`).join(' ');
  // (a result that reads as 0 % is neither gain nor loss)
  const result = Math.round((values[values.length - 1]! - 1) * 1e4);
  const svg = svgElement('svg', { viewBox: `0 0 ${width} ${height}`, class: 'trader-curve', role: 'img', 'aria-label': label });
  svg.append(svgElement('line', { x1: 0, x2: width, y1: y(1).toFixed(1), y2: y(1).toFixed(1), class: 'trader-curve-base' }));
  svg.append(svgElement('polyline', { points, class: `trader-curve-line${result > 0 ? ' up' : result < 0 ? ' down' : ''}` }));
  for (let i = 1; i < curve.length; i++) {
    const [at, equity, level = 0] = curve[i]!;
    const before = curve[i - 1]![2] ?? 0;
    if (level !== before) svg.append(svgElement('circle', { cx: x(at).toFixed(1), cy: y(equity).toFixed(1), r: 3, class: `trader-curve-level${level > before ? ' up' : ' down'}` }));
  }
  return svg;
}

function svgElement<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>): SVGElementTagNameMap[K] {
  const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, String(value));
  return element;
}
