/** Petite courbe d'une tendance (une valeur par semaine), dernier point marqué. */
export function Sparkline({
  values,
  color,
  width = 110,
  height = 36,
}: {
  values: (number | null)[];
  color: string;
  width?: number;
  height?: number;
}) {
  const known = values.filter((value): value is number => value !== null);
  if (known.length < 2) return <svg width={width} height={height} aria-hidden />;
  const min = Math.min(0, ...known);
  const max = Math.max(...known, min + 1);
  const x = (index: number) => 2 + (index / (values.length - 1)) * (width - 4);
  const y = (value: number) => height - 3 - ((value - min) / (max - min)) * (height - 6);
  const points = values
    .map((value, index) => (value === null ? null : `${x(index)},${y(value)}`))
    .filter(Boolean)
    .join(' ');
  const lastIndex = values.length - 1 - [...values].reverse().findIndex((value) => value !== null);
  const last = values[lastIndex] ?? 0;
  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      aria-hidden
      className="shrink-0 overflow-visible"
    >
      <polygon
        points={`${x(0)},${height} ${points} ${x(lastIndex)},${height}`}
        fill={color}
        opacity={0.12}
      />
      <polyline
        points={points}
        fill="none"
        stroke={color}
        strokeWidth={1.5}
        strokeLinejoin="round"
      />
      <circle
        cx={x(lastIndex)}
        cy={y(last)}
        r={2.6}
        fill={color}
        style={{ filter: `drop-shadow(0 0 4px ${color})` }}
      />
    </svg>
  );
}
