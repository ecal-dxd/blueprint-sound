// The thin slider (components.css) can draw a dark line left of its thumb:
// give the input class="filled". CSS cannot read a range's value, so this keeps
// a --fill custom property in step with it.
//
// Importing this module is enough for sliders people move: one listener on the
// document follows every `.filled` range. After setting a value in code, call
// syncRangeFill(input). For a part in the middle (from one value to another),
// set --fill-from yourself, as a percentage.

/** Update the dark line of a `.filled` range to its current value. */
export function syncRangeFill(input: HTMLInputElement): void {
  const min = Number(input.min || 0);
  const max = Number(input.max || 100);
  const value = Number(input.value);
  const share = max > min ? (value - min) / (max - min) : 0;
  input.style.setProperty('--fill', `${(Math.min(1, Math.max(0, share)) * 100).toFixed(2)}%`);
}

/** A new `.filled` range: class, first value and the dark line in one go. */
export function filledRange(input: HTMLInputElement): HTMLInputElement {
  input.classList.add('filled');
  syncRangeFill(input);
  return input;
}

if (typeof document !== 'undefined') {
  document.addEventListener('input', (event) => {
    const target = event.target;
    if (target instanceof HTMLInputElement && target.type === 'range' && target.classList.contains('filled')) {
      syncRangeFill(target);
    }
  });
}
