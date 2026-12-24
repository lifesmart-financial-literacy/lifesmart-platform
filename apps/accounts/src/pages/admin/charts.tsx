import { plural, ukDate } from "../../ui/format";

const W = 720;
const H = 160;

/** A round number at or above the largest value, so the top gridline means something. */
export function niceMax(max: number): number {
  if (max <= 4) return 4;
  const power = 10 ** Math.floor(Math.log10(max));
  return [1, 2, 4, 5, 10].map((m) => m * power).find((m) => m >= max)!;
}

/**
 * One measure over time. One colour, because one thing is measured. Each bar says its value on
 * hover and to the keyboard, and the same numbers are in a table underneath.
 */
export function BarChart(props: {
  label: string;
  unit: [string, string];
  tone?: "danger";
  bars: { at: string; value: number }[];
}) {
  const { bars } = props;
  const total = bars.reduce((sum, b) => sum + b.value, 0);
  if (!total) return <p class="muted">None in this period.</p>;
  const top = niceMax(Math.max(...bars.map((b) => b.value)));
  const step = W / bars.length;
  const width = Math.max(1, Math.min(24, step - 2));
  const x = (i: number) => i * step + (step - width) / 2;
  return (
    <figure class="chart">
      <div class="chart-plot">
        <div class="chart-axis" aria-hidden="true">
          <span>{top}</span>
          <span>{top / 2}</span>
          <span>0</span>
        </div>
        <svg
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          role="img"
          aria-label={`${props.label}: ${plural(total, ...props.unit)} in all, ${plural(
            Math.max(...bars.map((b) => b.value)),
            ...props.unit,
          )} on the busiest day.`}
        >
          {[0.5, 80, 159.5].map((y) => (
            <line class="chart-line" x1="0" x2={W} y1={y} y2={y} />
          ))}
          {bars.map((b, i) => {
            const h = (b.value / top) * (H - 1);
            const r = Math.min(4, width / 2, h);
            const [l, t] = [x(i), H - h];
            return (
              <g data-tooltip={`${ukDate(b.at)}: ${plural(b.value, ...props.unit)}`}>
                {/* The whole column answers to the pointer, not only the bar. */}
                <rect class="chart-hit" x={i * step} y="0" width={step} height={H} />
                {b.value ? (
                  <path
                    class={props.tone === "danger" ? "chart-bar chart-bar-danger" : "chart-bar"}
                    d={`M${l} ${H}V${t + r}Q${l} ${t} ${l + r} ${t}H${l + width - r}Q${l + width} ${t} ${l + width} ${t + r}V${H}Z`}
                  />
                ) : null}
              </g>
            );
          })}
        </svg>
      </div>
      <div class="chart-ends" aria-hidden="true">
        <span>{ukDate(bars[0]!.at)}</span>
        <span>{ukDate(bars.at(-1)!.at)}</span>
      </div>
      <details class="more">
        <summary>Show the numbers</summary>
        <div class="table-wrap">
          <table class="table table-tight">
            <caption class="sr-only">{props.label}</caption>
            <thead>
              <tr>
                <th scope="col">Day</th>
                <th scope="col">Number</th>
              </tr>
            </thead>
            <tbody>
              {bars.map((b) => (
                <tr>
                  <td>{ukDate(b.at)}</td>
                  <td class="num" data-label="Number">
                    {b.value}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}

/** Parts of one whole, longest first, each with its number beside it. */
export function BarList(props: {
  label: string;
  rows: { name: string; value: number; of?: number; href?: string; note?: string }[];
  empty?: string;
}) {
  if (!props.rows.length) return <p class="muted">{props.empty ?? "None in this period."}</p>;
  const most = Math.max(...props.rows.map((r) => r.of ?? r.value), 1);
  return (
    <ul class="bar-list" aria-label={props.label}>
      {props.rows.map((r) => (
        <li>
          <span>{r.href ? <a href={r.href}>{r.name}</a> : r.name}</span>
          <span class="num">{r.note ?? r.value}</span>
          <svg viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true">
            <rect class="chart-track" width="100" height="6" />
            <rect class="chart-bar" width={(r.value / (r.of ?? most)) * 100 || 0} height="6" />
          </svg>
        </li>
      ))}
    </ul>
  );
}
