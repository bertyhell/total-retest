import { useRef, useState } from 'react';
import { screenshotUrl, type ResultStepView } from '../api';
import { useUrlState } from '../lib/urlState';
import { DiffRatio } from './ui';

type Mode = 'side-by-side' | 'slider' | 'onion' | 'diff';

const MODES: { id: Mode; label: string; hint: string }[] = [
  { id: 'side-by-side', label: 'Side by side', hint: 'Baseline and current, next to each other' },
  { id: 'slider', label: 'Slider', hint: 'Drag to wipe between the two' },
  { id: 'onion', label: 'Onion skin', hint: 'Fade one into the other' },
  { id: 'diff', label: 'Difference', hint: 'Only the pixels that changed' },
];

/**
 * Four ways of looking at the same pair of images.
 *
 * No single view answers every question: side-by-side is best for reading text
 * that changed, the slider for spotting a few pixels of movement, onion skin
 * for judging whether two layouts line up, and the difference map for finding
 * a change you would otherwise miss entirely. Switching is cheap, so all four
 * are offered rather than one being picked for the user.
 *
 * The chosen view is a `?view=` parameter shared by every step on the result,
 * so "look at this in onion skin" is a link rather than an instruction — and a
 * reader comparing one change across its steps sees them all the same way.
 */
export function DiffViewer({ step }: { step: ResultStepView }) {
  const [modeParam, setMode] = useUrlState('view');
  const [position, setPosition] = useState(50);
  const [opacity, setOpacity] = useState(50);

  const hasBaseline = step.baselineScreenshotId !== null;
  const hasActual = step.actualScreenshotId !== null;

  if (!hasActual) {
    return (
      <p className="p-6 text-sm text-slate-500">
        No screenshot was captured for this step.
      </p>
    );
  }

  // Without a baseline there is nothing to compare against, so the comparison
  // controls would be inert. Show the capture and say why.
  if (!hasBaseline) {
    return (
      <div className="space-y-2">
        <p className="text-sm text-slate-500">
          This step has no approved baseline yet — this screenshot became one.
        </p>
        <img
          src={screenshotUrl(step.actualScreenshotId!)}
          alt={`Step ${step.stepIndex}`}
          className="w-full rounded border border-slate-200"
        />
      </div>
    );
  }

  const available = MODES.filter((entry) => entry.id !== 'diff' || step.diffScreenshotId);
  // A shared parameter can name a view this particular step cannot offer — a
  // difference map only exists where the comparison produced one — so fall back
  // per step rather than rendering an empty panel.
  const mode: Mode =
    available.find((entry) => entry.id === modeParam)?.id ??
    (step.diffScreenshotId ? 'slider' : 'side-by-side');

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-md border border-slate-300 bg-white p-0.5">
          {available.map((entry) => (
            <button
              key={entry.id}
              type="button"
              title={entry.hint}
              onClick={() => setMode(entry.id)}
              className={`rounded px-3 py-1 text-xs font-medium transition-colors ${
                mode === entry.id ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {entry.label}
            </button>
          ))}
        </div>
        <div className="text-xs text-slate-500">
          <DiffRatio value={step.diffRatio} />
          {step.diffPixels !== null && step.diffPixels > 0 && (
            <span className="ml-2 text-slate-400">({step.diffPixels.toLocaleString()} px)</span>
          )}
        </div>
      </div>

      {mode === 'side-by-side' && (
        <div className="grid gap-3 md:grid-cols-2">
          <Panel label="Baseline (approved)" id={step.baselineScreenshotId!} />
          <Panel label="This run" id={step.actualScreenshotId!} highlight={step.failed} />
        </div>
      )}

      {mode === 'slider' && (
        <SliderView
          baselineId={step.baselineScreenshotId!}
          actualId={step.actualScreenshotId!}
          position={position}
          onChange={setPosition}
        />
      )}

      {mode === 'onion' && (
        <div className="space-y-2">
          <div className="relative overflow-hidden rounded border border-slate-200 bg-white">
            <img src={screenshotUrl(step.baselineScreenshotId!)} alt="Baseline" className="w-full" />
            <img
              src={screenshotUrl(step.actualScreenshotId!)}
              alt="This run"
              className="absolute inset-0 h-full w-full"
              style={{ opacity: opacity / 100 }}
            />
          </div>
          <label className="flex items-center gap-3 text-xs text-slate-500">
            Baseline
            <input
              type="range"
              min={0}
              max={100}
              value={opacity}
              onChange={(event) => setOpacity(Number(event.target.value))}
              className="flex-1"
              aria-label="Blend between baseline and this run"
            />
            This run
          </label>
        </div>
      )}

      {mode === 'diff' && step.diffScreenshotId && (
        <div className="space-y-2">
          <p className="text-xs text-slate-500">
            Changed pixels are highlighted; everything else is dimmed.
          </p>
          <img
            src={screenshotUrl(step.diffScreenshotId)}
            alt="Difference map"
            className="w-full rounded border border-slate-200"
          />
        </div>
      )}
    </div>
  );
}

function Panel({ label, id, highlight }: { label: string; id: string; highlight?: boolean }) {
  return (
    <figure className="space-y-1">
      <figcaption className="text-xs font-medium text-slate-500">{label}</figcaption>
      <img
        src={screenshotUrl(id)}
        alt={label}
        className={`w-full rounded border ${highlight ? 'border-fail ring-1 ring-fail/30' : 'border-slate-200'}`}
      />
    </figure>
  );
}

/**
 * A wipe between the two images.
 *
 * Both are absolutely positioned at the same size and the top one is clipped,
 * so corresponding pixels stay exactly aligned as the handle moves — which is
 * the whole point. Laying them out any other way would introduce sub-pixel
 * drift and make small movements impossible to judge.
 */
function SliderView({
  baselineId,
  actualId,
  position,
  onChange,
}: {
  baselineId: string;
  actualId: string;
  position: number;
  onChange: (value: number) => void;
}) {
  const container = useRef<HTMLDivElement>(null);

  const trackPointer = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (event.buttons !== 1) return;
    const bounds = container.current?.getBoundingClientRect();
    if (!bounds) return;
    const ratio = ((event.clientX - bounds.left) / bounds.width) * 100;
    onChange(Math.min(100, Math.max(0, ratio)));
  };

  return (
    <div className="space-y-2">
      <div
        ref={container}
        onPointerMove={trackPointer}
        onPointerDown={trackPointer}
        className="relative cursor-ew-resize select-none overflow-hidden rounded border border-slate-200 bg-white"
      >
        <img src={screenshotUrl(actualId)} alt="This run" className="w-full" draggable={false} />
        <div
          className="absolute inset-0 overflow-hidden"
          style={{ clipPath: `inset(0 ${100 - position}% 0 0)` }}
        >
          <img
            src={screenshotUrl(baselineId)}
            alt="Baseline"
            className="h-full w-full"
            draggable={false}
          />
        </div>
        <div
          className="pointer-events-none absolute inset-y-0 w-0.5 bg-blue-500"
          style={{ left: `${position}%` }}
        >
          <span className="absolute top-1/2 -left-3 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-full bg-blue-500 text-[10px] text-white">
            ↔
          </span>
        </div>
        <span className="absolute left-2 top-2 rounded bg-black/60 px-1.5 py-0.5 text-[10px] text-white">
          baseline
        </span>
        <span className="absolute right-2 top-2 rounded bg-black/60 px-1.5 py-0.5 text-[10px] text-white">
          this run
        </span>
      </div>
      <input
        type="range"
        min={0}
        max={100}
        value={position}
        onChange={(event) => onChange(Number(event.target.value))}
        className="w-full"
        aria-label="Wipe between baseline and this run"
      />
    </div>
  );
}
