const rangeSelector = 'input[type="range"]';
let rangesBound = false;

function syncRange(range: HTMLInputElement): void {
  const minimum = Number.parseFloat(range.min);
  const maximum = Number.parseFloat(range.max);
  const min = Number.isFinite(minimum) ? minimum : 0;
  const max = Number.isFinite(maximum) ? maximum : 100;
  const progress = max > min ? (range.valueAsNumber - min) / (max - min) : 0;
  range.style.setProperty('--range-progress', String(Math.max(0, Math.min(1, progress))));
}

export function syncRanges(): void {
  document.querySelectorAll<HTMLInputElement>(rangeSelector).forEach(syncRange);
}

export function bindRanges(): void {
  if (!rangesBound) {
    document.addEventListener('input', ({ target }) => {
      if (target instanceof HTMLInputElement && target.type === 'range') syncRange(target);
    });
    rangesBound = true;
  }
  syncRanges();
}
