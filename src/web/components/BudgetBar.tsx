import type { ContextBudget } from '../../shared/types.js';
import { formatTokens } from '../lib/format.js';

export function BudgetBar({ budget }: { budget: ContextBudget }) {
  const { total, thresholds, contributors } = budget;
  const level = total > thresholds.warning ? 'over' : total > thresholds.recommended ? 'warn' : '';
  const pct = Math.min(100, (total / thresholds.warning) * 100);
  const sorted = [...contributors].sort((a, b) => b.tokens - a.tokens);

  return (
    <div
      className={`budget ${level}`.trim()}
      title="Approximate tokens loaded every session before you type"
    >
      <div className="meter">
        <span style={{ width: `${pct}%` }} />
      </div>
      <span className="label">{formatTokens(total)} startup</span>
      <div className="breakdown">
        <table>
          <tbody>
            {sorted.map((c, i) => (
              <tr key={i}>
                <td>{c.label}</td>
                <td className="num">{formatTokens(c.tokens)}</td>
              </tr>
            ))}
            {!sorted.length && (
              <tr>
                <td>No always-loaded context</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
