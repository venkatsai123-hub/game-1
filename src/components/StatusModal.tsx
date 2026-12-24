interface PauseModalProps {
  routeName: string;
  onResume: () => void;
  onRestart: () => void;
  onOpenGarage: () => void;
  onTitle: () => void;
}

export function PauseModal({
  routeName,
  onResume,
  onRestart,
  onOpenGarage,
  onTitle,
}: PauseModalProps) {
  return (
    <div
      className="fixed inset-0 z-20 flex items-center justify-center p-4 bg-black/55"
      role="dialog"
      aria-modal="true"
      aria-label="Paused"
    >
      <div className="w-full max-w-[340px] rounded-xl bg-[#121820] border border-white/15 p-6 shadow-2xl text-center">
        <h2 className="font-display text-3xl font-bold text-[#f6f3ec]">Paused</h2>
        <p className="text-xs text-[#9aa6b2] mt-1">{routeName}</p>
        <div className="mt-5 flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onResume}
            className="h-11 rounded-lg bg-[#e26c26] hover:bg-[#ef7932] text-white font-display font-bold text-lg cursor-pointer"
          >
            Resume Drive
          </button>
          <button
            type="button"
            onClick={onOpenGarage}
            className="h-10 rounded-lg bg-[#1d2630] hover:bg-[#27323f] border border-white/12 text-[#f0ede6] text-sm font-medium cursor-pointer"
          >
            Garage & Settings
          </button>
          <button
            type="button"
            onClick={onRestart}
            className="h-10 rounded-lg bg-[#1d2630] hover:bg-[#27323f] border border-white/12 text-[#f0ede6] text-sm font-medium cursor-pointer"
          >
            Restart Route
          </button>
          <button
            type="button"
            onClick={onTitle}
            className="h-9 rounded-lg text-[#9faab5] hover:text-white text-xs font-medium cursor-pointer"
          >
            Return to Title
          </button>
        </div>
      </div>
    </div>
  );
}

interface RouteCompleteModalProps {
  routeName: string;
  finishTimeSec: number;
  bestTimeSec: number | null;
  topSpeedKmh: number;
  collisions: number;
  isNewBest: boolean;
  onDriveAgain: () => void;
  onNextRoute: () => void;
  onTitle: () => void;
}

function fmtTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  const ms = Math.floor((sec % 1) * 10);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${ms}`;
}

export function RouteCompleteModal({
  routeName,
  finishTimeSec,
  bestTimeSec,
  topSpeedKmh,
  collisions,
  isNewBest,
  onDriveAgain,
  onNextRoute,
  onTitle,
}: RouteCompleteModalProps) {
  return (
    <div
      className="fixed inset-0 z-20 flex items-center justify-center p-4 bg-black/60"
      role="dialog"
      aria-modal="true"
      aria-label="Route complete"
    >
      <div className="w-full max-w-[400px] rounded-xl bg-[#121820] border border-white/15 p-6 shadow-2xl">
        <div className="text-center">
          <div className="text-xs font-medium text-[#e8b838]">
            {isNewBest ? 'New Best Time' : 'Corridor Complete'}
          </div>
          <h2 className="font-display text-3xl font-bold text-[#f6f3ec] mt-1">{routeName}</h2>
        </div>

        <div className="grid grid-cols-3 gap-2.5 mt-5 pt-4 border-t border-white/10">
          <div className="text-center">
            <div className="font-instrument text-lg font-bold text-white">
              {fmtTime(finishTimeSec)}
            </div>
            <div className="text-[11px] text-[#96a3af]">Time</div>
          </div>
          <div className="text-center">
            <div className="font-instrument text-lg font-bold text-[#e8b838]">
              {topSpeedKmh}
            </div>
            <div className="text-[11px] text-[#96a3af]">Top km/h</div>
          </div>
          <div className="text-center">
            <div className="font-instrument text-lg font-bold text-white">{collisions}</div>
            <div className="text-[11px] text-[#96a3af]">Collisions</div>
          </div>
        </div>

        {bestTimeSec !== null && (
          <div className="text-center text-xs text-[#9aa6b2] mt-3">
            Best record: <span className="font-instrument text-[#ebe7de]">{fmtTime(bestTimeSec)}</span>
          </div>
        )}

        <div className="mt-5 flex flex-col gap-2">
          <button
            type="button"
            data-start="true"
            onClick={onDriveAgain}
            className="h-11 rounded-lg bg-[#e26c26] hover:bg-[#ef7932] text-white font-display font-bold text-lg cursor-pointer"
          >
            Drive Again
          </button>
          <button
            type="button"
            onClick={onNextRoute}
            className="h-10 rounded-lg bg-[#1d2630] hover:bg-[#27323f] border border-white/12 text-[#f0ede6] text-sm font-medium cursor-pointer"
          >
            Next Route
          </button>
          <button
            type="button"
            onClick={onTitle}
            className="h-9 rounded-lg text-[#9faab5] hover:text-white text-xs font-medium cursor-pointer"
          >
            Return to Title
          </button>
        </div>
      </div>
    </div>
  );
}
