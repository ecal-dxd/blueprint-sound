// "Plays in": which playlist steps a mapping plays in. Every step, or the
// steps chosen (several can be). In a line's detail and in New mapping.
import { h, nextId } from '../../ui/dom.js';
import { orderedSteps } from '../step-groups.js';

export interface StepChipsOptions {
  /** The playing playlist's step names, in order. */
  steps: readonly string[];
  /** The steps chosen now; null for every step. */
  chosen: readonly string[] | null;
  /** The step playing now, marked as such. */
  playing: string | null;
  onChange(next: string[] | null): void;
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function stepChips(opts: StepChipsOptions): HTMLElement {
  const labelId = nextId('plays-in');
  const box = h('div', { class: 'chips step-chips', attrs: { role: 'group', 'aria-labelledby': labelId } });
  let chosen = opts.chosen ? [...opts.chosen] : null;
  // Steps the mapping names that this playlist doesn't have stay, so they can be taken off.
  const names = [...opts.steps, ...(opts.chosen ?? []).filter((c) => !opts.steps.some((s) => same(s, c)))];

  const render = (focus?: string) => {
    const every = h('button', { type: 'button', class: 'chip', textContent: 'Every step', attrs: { 'aria-pressed': String(!chosen) } });
    every.addEventListener('click', () => {
      chosen = null;
      render('');
      opts.onChange(null);
    });
    const chips = names.map((name) => {
      const on = Boolean(chosen?.some((c) => same(c, name)));
      const playing = opts.playing !== null && same(name, opts.playing);
      const b = h(
        'button',
        {
          type: 'button',
          class: `chip step-chip${playing ? ' playing' : ''}`,
          title: playing ? 'Playing now' : '',
          attrs: { 'aria-pressed': String(on), 'aria-label': `${name}${playing ? ', playing now' : ''}` },
        },
        name,
      );
      b.addEventListener('click', () => {
        const rest = (chosen ?? []).filter((c) => !same(c, name));
        const next = on ? rest : orderedSteps([...rest, name], opts.steps);
        chosen = next.length ? next : null;
        render(name);
        opts.onChange(chosen);
      });
      return b;
    });
    box.replaceChildren(every, ...chips);
    // Keep the keyboard on the chip just pressed.
    if (focus !== undefined) (focus === '' ? every : chips[names.indexOf(focus)])?.focus();
  };
  render();
  return h('div', { class: 'field step-field' }, h('span', { class: 'field-label', id: labelId, textContent: 'Plays in' }), box);
}
