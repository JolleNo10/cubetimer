import type { SolveAnalysis } from "../../../../cube/analysis";
import { niceTicks, seconds, shortStep, stepColour } from "./chartParts";

const W = 440;
const LEFT = 42;
const RIGHT = 8;
const TOP = 20;
const ROW = 30;
const BOTTOM = 32;

/** Shows where each step occupies one shared elapsed-time axis for the whole solve. */
export function SolveTimeline({ analysis }: { analysis: SolveAnalysis }) {
  const first = analysis.steps[0];
  const origin = first ? first.cumulativeMs - first.timeMs : 0;
  const duration = Math.max(1, analysis.solvingMs);
  const plotWidth = W - LEFT - RIGHT;
  const x = (ms: number) => LEFT + ((ms - origin) / duration) * plotWidth;
  const height = TOP + analysis.steps.length * ROW + BOTTOM;
  const ticks = [...new Set([0, ...niceTicks(0, duration, 5), duration])];

  return (
    <div className="rc-timeline">
      <svg viewBox={`0 0 ${W} ${height}`} role="img" aria-label={`Step timeline across ${seconds(analysis.solvingMs)} seconds`}>
        <text x={LEFT} y={10} className="rc-axis">ELAPSED TIME · SECONDS</text>
        {ticks.map((tick) => (
          <g key={tick}>
            <line x1={x(origin + tick)} x2={x(origin + tick)} y1={TOP - 5} y2={height - BOTTOM + 2} className="rc-grid" />
            <text x={x(origin + tick)} y={height - 5} textAnchor="middle" className="rc-axis">{seconds(tick)}</text>
          </g>
        ))}
        {analysis.steps.map((step, index) => {
          const y = TOP + index * ROW;
          const start = step.cumulativeMs - step.timeMs;
          const recognitionEnd = start + step.recognitionMs;
          return (
            <g key={step.name}>
              <text x={0} y={y + 4} className="rc-label">{shortStep(step.name)}</text>
              {step.skipped ? <text x={LEFT + 4} y={y + 4} className="rc-axis">skipped</text> : (
                <>
                  {step.recognitionMs > 0 ? <rect x={x(start)} y={y - 7} width={x(recognitionEnd) - x(start)} height={14}
                    fill={`color-mix(in oklab, ${stepColour(step.name)} 32%, transparent)`} rx={3} /> : null}
                  {step.executionMs > 0 ? <rect x={x(recognitionEnd)} y={y - 7} width={x(step.cumulativeMs) - x(recognitionEnd)} height={14}
                    fill={stepColour(step.name)} rx={3} /> : null}
                  <title>{`${step.name}: ${seconds(step.timeMs)}s, recognition ${seconds(step.recognitionMs)}s, execution ${seconds(step.executionMs)}s`}</title>
                </>
              )}
            </g>
          );
        })}
      </svg>
      <div className="rc-key"><span><i className="rc-timeline-recognition" /> Recognition</span><span><i className="rc-timeline-execution" /> Execution</span><span>Shared elapsed-time scale</span></div>
    </div>
  );
}
