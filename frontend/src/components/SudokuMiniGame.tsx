'use client';

import { useEffect, useMemo, useState } from 'react';

type Difficulty = 'easy' | 'medium';

const BASE_SOLUTION = [
  5, 3, 4, 6, 7, 8, 9, 1, 2,
  6, 7, 2, 1, 9, 5, 3, 4, 8,
  1, 9, 8, 3, 4, 2, 5, 6, 7,
  8, 5, 9, 7, 6, 1, 4, 2, 3,
  4, 2, 6, 8, 5, 3, 7, 9, 1,
  7, 1, 3, 9, 2, 4, 8, 5, 6,
  9, 6, 1, 5, 3, 7, 2, 8, 4,
  2, 8, 7, 4, 1, 9, 6, 3, 5,
  3, 4, 5, 2, 8, 6, 1, 7, 9,
];

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j]!, copy[i]!];
  }
  return copy;
}

function generateSudoku(difficulty: Difficulty): {
  puzzle: number[];
  solution: number[];
} {
  const digitMap = shuffleArray([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  const rowOrder = [0, 1, 2]
    .map((band) => shuffleArray([band * 3, band * 3 + 1, band * 3 + 2]))
    .flat();
  const colOrder = [0, 1, 2]
    .map((stack) => shuffleArray([stack * 3, stack * 3 + 1, stack * 3 + 2]))
    .flat();

  const solution: number[] = new Array(81).fill(0);
  for (let r = 0; r < 9; r++) {
    for (let c = 0; c < 9; c++) {
      const srcVal = BASE_SOLUTION[rowOrder[r]! * 9 + colOrder[c]!]!;
      solution[r * 9 + c] = digitMap[srcVal - 1]!;
    }
  }

  const clues = difficulty === 'easy' ? 40 : 30;
  const keepIndices = new Set(shuffleArray(Array.from({ length: 81 }, (_, i) => i)).slice(0, clues));
  const puzzle = solution.map((val, idx) => (keepIndices.has(idx) ? val : 0));

  return { puzzle, solution };
}

function formatTimer(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function SudokuMiniGame() {
  const [difficulty, setDifficulty] = useState<Difficulty>('easy');
  const [game, setGame] = useState(() => generateSudoku('easy'));
  const [board, setBoard] = useState<number[]>(() => [...game.puzzle]);
  const [selected, setSelected] = useState<number | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [showErrors, setShowErrors] = useState(false);

  const solved = useMemo(
    () => board.every((v, idx) => v !== 0 && v === game.solution[idx]),
    [board, game.solution],
  );

  useEffect(() => {
    if (solved) return;
    const t = window.setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(t);
  }, [solved]);

  const startNewGame = (nextDiff: Difficulty) => {
    const next = generateSudoku(nextDiff);
    setDifficulty(nextDiff);
    setGame(next);
    setBoard([...next.puzzle]);
    setSelected(null);
    setSeconds(0);
    setShowErrors(false);
  };

  const setCellValue = (val: number) => {
    if (selected === null || game.puzzle[selected] !== 0 || solved) return;
    setShowErrors(false);
    setBoard((prev) => {
      const next = [...prev];
      next[selected] = val;
      return next;
    });
  };

  const giveHint = () => {
    if (solved) return;
    const empties = board
      .map((v, i) => (v !== game.solution[i] ? i : -1))
      .filter((i) => i >= 0);
    if (empties.length === 0) return;
    const targetIdx =
      selected !== null && board[selected] !== game.solution[selected]
        ? selected
        : empties[Math.floor(Math.random() * empties.length)]!;
    setBoard((prev) => {
      const next = [...prev];
      next[targetIdx] = game.solution[targetIdx]!;
      return next;
    });
    setSelected(targetIdx);
  };

  const selectedValue = selected !== null ? (board[selected] ?? 0) : 0;
  const selectedRow = selected !== null ? Math.floor(selected / 9) : -1;
  const selectedCol = selected !== null ? selected % 9 : -1;

  return (
    <div className="grid gap-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex gap-1.5">
          {(['easy', 'medium'] as const).map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => startNewGame(d)}
              className={`h-[32px] px-3 rounded-[4px] border text-[12px] font-bold uppercase tracking-[0.06em] ${
                difficulty === d
                  ? 'bg-ink text-white border-ink'
                  : 'bg-white text-ink border-line hover:bg-linen'
              }`}
            >
              {d}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 text-[13px] font-bold text-stone">
          <span>{formatTimer(seconds)}</span>
          <button
            type="button"
            onClick={giveHint}
            className="h-[32px] px-2.5 rounded-[4px] border border-line bg-white text-ink text-[12px] font-bold hover:bg-linen"
          >
            Hint
          </button>
          <button
            type="button"
            onClick={() => setShowErrors((v) => !v)}
            className="h-[32px] px-2.5 rounded-[4px] border border-line bg-white text-ink text-[12px] font-bold hover:bg-linen"
          >
            {showErrors ? 'Hide Check' : 'Check'}
          </button>
        </div>
      </div>

      {solved && (
        <div className="p-3 rounded-[4px] bg-ok text-white text-[13.5px] font-bold flex items-center justify-between">
          <span>Puzzle solved in {formatTimer(seconds)}!</span>
          <button
            type="button"
            onClick={() => startNewGame(difficulty)}
            className="h-[30px] px-3 rounded-[4px] bg-white text-ok text-[12px] font-bold"
          >
            Play Again
          </button>
        </div>
      )}

      <div
        className="grid grid-cols-9 border-2 border-ink bg-white select-none mx-auto w-full max-w-[342px]"
        role="grid"
        aria-label="Sudoku board"
      >
        {board.map((val, idx) => {
          const r = Math.floor(idx / 9);
          const c = idx % 9;
          const isFixed = game.puzzle[idx] !== 0;
          const isSelected = selected === idx;
          const isRelated =
            selected !== null &&
            !isSelected &&
            (r === selectedRow || c === selectedCol || (selectedValue > 0 && val === selectedValue));
          const isWrong = showErrors && val !== 0 && val !== game.solution[idx];

          const borderClasses = [
            c % 3 === 2 && c !== 8 ? 'border-r-2 border-r-ink' : c !== 8 ? 'border-r border-r-line' : '',
            r % 3 === 2 && r !== 8 ? 'border-b-2 border-b-ink' : r !== 8 ? 'border-b border-b-line' : '',
          ].join(' ');

          return (
            <button
              key={idx}
              type="button"
              onClick={() => setSelected(idx)}
              className={`aspect-square flex items-center justify-center text-[16px] leading-none transition-colors ${borderClasses} ${
                isSelected
                  ? 'bg-crimson text-white font-bold'
                  : isRelated
                    ? 'bg-linen text-ink'
                    : 'bg-white text-ink'
              } ${isFixed ? 'font-bold' : isSelected ? 'font-bold' : 'font-semibold text-crimson'} ${
                isWrong && !isSelected ? 'bg-linen text-crimson underline' : ''
              }`}
              aria-label={`Row ${r + 1} Column ${c + 1}${val ? `, value ${val}` : ', empty'}`}
            >
              {val || ''}
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-5 gap-1.5 max-w-[342px] w-full mx-auto">
        {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => (
          <button
            key={n}
            type="button"
            onClick={() => setCellValue(n)}
            className="h-[44px] rounded-[4px] border border-line bg-white text-ink text-[16px] font-bold hover:bg-linen active:bg-ink active:text-white"
          >
            {n}
          </button>
        ))}
        <button
          type="button"
          onClick={() => setCellValue(0)}
          className="h-[44px] rounded-[4px] border border-line bg-linen text-ink text-[12px] font-bold hover:bg-white"
        >
          Erase
        </button>
      </div>
    </div>
  );
}
