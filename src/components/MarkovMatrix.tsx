import React, { useState } from 'react';
import {
  SequenceAnalysis,
  STATE_ORDER,
  STATE_THEMES,
  StateCategory,
  formatPercent,
} from '../lib/analysis';

interface MarkovMatrixProps {
  analysis: SequenceAnalysis;
}

export const MarkovMatrix: React.FC<MarkovMatrixProps> = ({ analysis }) => {
  const [hoveredCell, setHoveredCell] = useState<{
    from: StateCategory;
    to: StateCategory;
  } | null>(null);

  const { markov, totalTransitions, states } = analysis;
  const lastState: StateCategory | null = states.length > 0 ? states[states.length - 1] : null;

  // Determine default insight cell when not hovering
  const activeCell = (() => {
    if (hoveredCell) {
      return markov[hoveredCell.from].cells[hoveredCell.to];
    }
    if (lastState && markov[lastState].rowTotal > 0) {
      const row = markov[lastState];
      let best = row.cells.Low;
      for (const s of STATE_ORDER) {
        if (row.cells[s].probability > best.probability) {
          best = row.cells[s];
        }
      }
      return best;
    }
    return null;
  })();

  return (
    <section
      id="markov"
      aria-labelledby="markov-heading"
      className="bg-black/75 backdrop-blur-md border border-white/[0.15] rounded-xl p-6 flex flex-col justify-between gap-5"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 id="markov-heading" className="text-base font-semibold text-white">
            Markov Chain Transition Matrix
          </h2>
          <p className="text-xs text-neutral-300 mt-0.5">
            Next-round state probability given the current state
          </p>
        </div>
        <span className="font-mono text-xs text-neutral-300 tabular-nums">
          {totalTransitions} transitions
        </span>
      </div>

      {totalTransitions === 0 ? (
        <div className="py-12 text-center text-sm text-neutral-300 border border-dashed border-white/[0.15] rounded-lg">
          Enter at least 2 numbers to compute state transition probabilities.
        </div>
      ) : (
        <div className="overflow-x-auto -mx-2 px-2">
          <table className="w-full border-separate border-spacing-1.5 text-left min-w-[420px]">
            <thead>
              <tr>
                <th className="pb-2 pl-2 text-xs font-medium text-neutral-300 w-[26%]">
                  Current \ Next
                </th>
                {STATE_ORDER.map((toState) => (
                  <th
                    key={toState}
                    className={`pb-2 text-center text-xs font-semibold ${STATE_THEMES[toState].textClass}`}
                  >
                    {toState}
                  </th>
                ))}
                <th className="pb-2 pr-2 text-right text-xs font-medium text-neutral-300 w-[14%]">
                  Total
                </th>
              </tr>
            </thead>
            <tbody>
              {STATE_ORDER.map((fromState) => {
                const row = markov[fromState];
                const maxProb =
                  row.rowTotal > 0
                    ? Math.max(...STATE_ORDER.map((s) => row.cells[s].probability))
                    : -1;
                const isLatestRow = lastState === fromState;

                return (
                  <tr key={fromState}>
                    <th
                      scope="row"
                      className="pl-2 pr-3 py-3 text-sm font-medium align-middle"
                    >
                      <div className="flex flex-col">
                        <span className={STATE_THEMES[fromState].textClass}>
                          {fromState}
                        </span>
                        {isLatestRow && (
                          <span className="text-[11px] font-normal text-neutral-300 mt-0.5">
                            Latest state
                          </span>
                        )}
                      </div>
                    </th>

                    {STATE_ORDER.map((toState) => {
                      const cell = row.cells[toState];
                      const theme = STATE_THEMES[toState];
                      const intensity =
                        row.rowTotal > 0
                          ? 0.05 + (cell.probability / 100) * 0.34
                          : 0.02;
                      const isHighest =
                        row.rowTotal > 0 &&
                        cell.probability === maxProb &&
                        cell.count > 0;
                      const isHovered =
                        hoveredCell?.from === fromState &&
                        hoveredCell?.to === toState;

                      return (
                        <td key={toState} className="p-0">
                          <button
                            type="button"
                            onMouseEnter={() =>
                              setHoveredCell({ from: fromState, to: toState })
                            }
                            onMouseLeave={() => setHoveredCell(null)}
                            onFocus={() =>
                              setHoveredCell({ from: fromState, to: toState })
                            }
                            onBlur={() => setHoveredCell(null)}
                            style={{
                              backgroundColor: theme.subtleBgRgba(intensity),
                            }}
                            className={`w-full rounded-lg px-3 py-3 text-center transition-all cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-300 ${
                              isHovered
                                ? 'ring-1 ring-white/40'
                                : isHighest
                                  ? 'ring-1 ring-inset ring-white/20'
                                  : 'ring-1 ring-inset ring-white/[0.04]'
                            }`}
                          >
                            <div className="font-mono text-base font-semibold text-white tabular-nums">
                              {row.rowTotal > 0 ? formatPercent(cell.probability) : '—'}
                            </div>
                            <div className="font-mono text-[11px] text-neutral-300/75 tabular-nums mt-0.5">
                              {cell.count} / {row.rowTotal}
                            </div>
                          </button>
                        </td>
                      );
                    })}

                    <td className="pr-2 pl-2 text-right font-mono text-xs text-neutral-300 tabular-nums align-middle">
                      {row.rowTotal}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Plain-English Contextual Reading */}
      <div className="pt-3 border-t border-white/[0.15] min-h-[40px] flex items-center text-xs text-neutral-300">
        {activeCell && markov[activeCell.from].rowTotal > 0 ? (
          <p>
            {hoveredCell ? 'Selected transition: ' : 'From latest state: '}
            After{' '}
            <span className={`font-medium ${STATE_THEMES[activeCell.from].textClass}`}>
              {activeCell.from}
            </span>
            , the next round was{' '}
            <span className={`font-medium ${STATE_THEMES[activeCell.to].textClass}`}>
              {activeCell.to}
            </span>{' '}
            <span className="font-mono text-neutral-200 tabular-nums">
              {formatPercent(activeCell.probability)}
            </span>{' '}
            of the time{' '}
            <span className="font-mono text-neutral-300 tabular-nums">
              ({activeCell.count} of {markov[activeCell.from].rowTotal})
            </span>
            .
          </p>
        ) : (
          <p>Hover or focus any cell in the matrix to inspect its transition breakdown.</p>
        )}
      </div>
    </section>
  );
};
