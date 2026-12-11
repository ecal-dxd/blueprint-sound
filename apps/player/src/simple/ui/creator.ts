// "New mapping": choose a signal or an event, a part of the body, then the
// sound. Each choice is one plain chip; only the chosen one says a few words
// about itself. The note, preset and melody wait for later: open the mapping
// in the Scene to change them.
//
// In a Layers Scene (every new Scene) the sound is one of the built-in tones
// or a sound the student added. In a Scene made with an example instrument,
// it is the part of the instrument the mapping moves; parts another signal
// already moves are left out.
import type { Item, Kind } from '../items.js';
import { BODY_EVENTS, BODY_SIGNALS, bodyChoice, itemName } from '../items.js';
import type { SimplePlayer } from '../simple-player.js';
import { byId, h } from '../../ui/dom.js';
import { FOCUS_WARNING } from '../../logic/signal-info.js';
import { soundLabels } from './labels.js';
import { hintOf, layerOfPick, renderSoundPicker, type SoundPick } from './sound-picker.js';
import type { Sounds } from './sounds.js';

export interface Creator {
  open(): void;
}

const KIND_HINT: Record<Kind, string> = {
  signal: 'Changes all the time, like your breath.',
  event: 'A moment, like a heartbeat.',
};

/** "beats per minute" → "Beats per minute". */
function capital(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function mountCreator(player: SimplePlayer, sounds: Sounds, onCreated: (item: Item) => void): Creator {
  const dialog = byId<HTMLDialogElement>('creator');
  const kindButtons = [...dialog.querySelectorAll<HTMLButtonElement>('.kind-option')];
  const kindHint = byId('kind-hint');
  const bodyBox = byId('body-choices');
  const bodyHint = byId('body-hint');
  const soundBox = byId('sound-choices');
  const soundHint = byId('sound-hint');
  const moreBody = byId<HTMLButtonElement>('more-body');
  const preview = byId('creator-preview');
  const create = byId<HTMLButtonElement>('create');

  let kind: Kind = 'signal';
  let from: string | null = null;
  let to: string | null = null;
  /** Layers mode: the sound chosen. */
  let pick: SoundPick | null = null;
  let showMore = false;

  function chip(label: string, chosen: boolean, onClick: () => void): HTMLButtonElement {
    const b = h('button', { type: 'button', class: 'chip', textContent: label, attrs: { 'aria-pressed': String(chosen) } });
    b.addEventListener('click', onClick);
    return b;
  }

  function renderBody() {
    const list = kind === 'signal' ? BODY_SIGNALS : BODY_EVENTS;
    const shown = list.filter((c) => showMore || !c.more || c.name === from);
    bodyBox.replaceChildren(
      ...shown.map((c) =>
        chip(c.label, c.name === from, () => {
          from = c.name;
          renderBody();
          renderSound();
          renderFoot();
        }),
      ),
    );
    const hidden = list.length - shown.length;
    moreBody.hidden = !showMore && hidden === 0;
    moreBody.textContent = showMore ? 'Fewer' : 'More';
    // "More" sits at the end of the chips, so it takes no line of its own.
    bodyBox.append(moreBody);
    // The chosen part says what it is. Focus always says what it measures.
    const chosen = from ? bodyChoice(from) : undefined;
    bodyHint.textContent = from === 'focus' ? FOCUS_WARNING : capital(chosen?.hint ?? '');
    bodyHint.classList.toggle('warn', from === 'focus');
  }

  /** Example instruments: the parts of the sound a mapping can move. */
  function instrumentOptions() {
    const inst = player.instrument;
    if (!inst) return [];
    if (kind === 'event') return inst.triggers.map((t) => ({ name: t.name, label: t.label || t.name, text: t.description ?? '' }));
    // Two signals on one part of the sound fight each other: leave out the parts already moved.
    const moved = new Set(player.items.filter((i) => i.kind === 'signal').map((i) => i.mapping.to));
    return inst.inputs.filter((i) => !moved.has(i.name)).map((i) => ({ name: i.name, label: i.label || i.name, text: i.description ?? '' }));
  }

  function renderSound() {
    if (player.isLayers) {
      renderSoundPicker(soundBox, player, sounds, kind, pick, (next) => {
        pick = next;
        renderSound();
        renderFoot();
      });
      soundHint.replaceChildren();
      if (pick) {
        const listen = h('button', { type: 'button', class: 'text-button', textContent: 'Listen' });
        listen.addEventListener('click', () => {
          if (!pick) return;
          listen.disabled = true;
          player
            .preview(layerOfPick(pick, kind))
            .catch(() => (listen.textContent = 'Could not play'))
            .finally(() => setTimeout(() => (listen.disabled = false), 300));
        });
        soundHint.append(h('span', { textContent: capital(hintOf(pick.choice)) }), listen);
      }
      return;
    }
    const options = instrumentOptions();
    soundHint.textContent = '';
    if (!player.instrument) {
      soundBox.replaceChildren(h('p', { class: 'creator-hint', textContent: 'The instrument is still loading…' }));
      return;
    }
    if (!options.length) {
      soundBox.replaceChildren(
        h('p', {
          class: 'creator-hint',
          textContent: kind === 'signal' ? 'Every part of this sound already moves. Remove a mapping to use its part again.' : 'This instrument has no events to play.',
        }),
      );
      return;
    }
    if (to && !options.some((o) => o.name === to)) to = null;
    soundBox.replaceChildren(
      ...options.map((o) =>
        chip(o.label, o.name === to, () => {
          to = o.name;
          renderSound();
          renderFoot();
        }),
      ),
    );
    soundHint.textContent = capital(options.find((o) => o.name === to)?.text ?? '');
  }

  function renderFoot() {
    let name = '';
    if (player.isLayers) {
      if (from && pick) name = `${bodyChoice(from)?.label ?? from} → ${layerOfPick(pick, kind).name}`;
      create.disabled = !from || !pick;
    } else {
      if (from && to) name = itemName({ kind, mapping: { from, to } as Item['mapping'] }, soundLabels(player));
      create.disabled = !from || !to;
    }
    preview.textContent = name;
  }

  function setKind(next: Kind) {
    kind = next;
    from = null;
    to = null;
    showMore = false;
    for (const b of kindButtons) b.setAttribute('aria-checked', String(b.dataset.kind === kind));
    kindHint.textContent = KIND_HINT[kind];
    if (pick) pick = { ...pick, melody: kind === 'event' && pick.choice.kind !== 'file' ? 'up' : 'same' };
    renderBody();
    renderSound();
    renderFoot();
  }

  for (const b of kindButtons) b.addEventListener('click', () => setKind(b.dataset.kind as Kind));
  kindButtons.forEach((b, i) =>
    b.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft' && e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      const next = kindButtons[(i + 1) % kindButtons.length]!;
      next.focus();
      setKind(next.dataset.kind as Kind);
    }),
  );

  moreBody.addEventListener('click', () => {
    showMore = !showMore;
    renderBody();
  });

  create.addEventListener('click', () => {
    if (player.isLayers) {
      if (!from || !pick) return;
      const item = player.createLayer(kind, from, layerOfPick(pick, kind));
      dialog.close();
      onCreated(item);
      return;
    }
    if (!from || !to) return;
    const item = player.create(kind, from, to);
    dialog.close();
    onCreated(item);
  });

  // Re-render when the instrument finishes loading, or sounds are added, while the form is open.
  player.on('instrument', () => {
    if (dialog.open) renderSound();
  });
  player.on('sounds', () => {
    if (dialog.open && player.isLayers) renderSound();
  });

  return {
    open() {
      pick = null;
      setKind('signal');
      dialog.showModal();
    },
  };
}
