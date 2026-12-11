// "New mapping": a short guided form. 1 choose a part of the body, 2 choose
// what it changes in the sound, then create. Suggestions come from the
// instrument's own default Scene. The new mapping goes to the library.
// In a Layers Scene, step 2 chooses the sound the mapping adds instead.
import type { Item, Kind } from '../items.js';
import { BODY_EVENTS, BODY_SIGNALS, FAMILY_LABELS, FAMILIES, itemName, suggestedBody, suggestedSound } from '../items.js';
import type { SimplePlayer } from '../simple-player.js';
import { byId, h } from '../../ui/dom.js';
import { soundLabels } from './labels.js';
import { layerOfPick, pickOptions, renderSoundPicker, type SoundPick } from './sound-picker.js';
import type { Sounds } from './sounds.js';

export interface Creator {
  open(): void;
}

export function mountCreator(player: SimplePlayer, sounds: Sounds, onCreated: (item: Item) => void): Creator {
  const dialog = byId<HTMLDialogElement>('creator');
  const kindButtons = [...dialog.querySelectorAll<HTMLButtonElement>('.kind-option')];
  const bodyBox = byId('body-choices');
  const soundBox = byId('sound-choices');
  const moreBody = byId<HTMLButtonElement>('more-body');
  const bodyStep = byId('body-step');
  const soundStep = byId('sound-step');
  const focusWarning = byId('focus-warning');
  const preview = byId('creator-preview');
  const create = byId<HTMLButtonElement>('create');
  const foot = dialog.querySelector<HTMLElement>('.creator-foot')!;
  const optionsBox = h('div', { class: 'sound-options', hidden: true });
  foot.before(optionsBox);

  let kind: Kind = 'signal';
  let from: string | null = null;
  let to: string | null = null;
  /** Layers mode: the sound chosen. */
  let pick: SoundPick | null = null;
  let showMore = false;
  let meters: { name: string; fill: HTMLElement }[] = [];

  const items = () => player.items;
  const recommended = () => player.recommended;

  function soundOptions() {
    const inst = player.instrument;
    if (!inst) return [];
    return kind === 'signal'
      ? inst.inputs.map((i) => ({ name: i.name, label: i.label || i.name, text: i.description ?? '' }))
      : inst.triggers.map((t) => ({ name: t.name, label: t.label || t.name, text: t.description ?? '' }));
  }

  function renderBody() {
    bodyBox.replaceChildren();
    meters = [];
    const rec = recommended();
    const suggested = rec ? suggestedBody(rec, items(), kind) : new Set<string>();
    const list = kind === 'signal' ? BODY_SIGNALS : BODY_EVENTS;
    let hidden = 0;
    for (const family of FAMILIES) {
      const choices = list.filter((c) => c.family === family && (showMore || !c.more || c.name === from || suggested.has(c.name)));
      hidden += list.filter((c) => c.family === family).length - choices.length;
      if (!choices.length) continue;
      const group = h('div', { class: 'choice-group' }, h('p', { class: 'group-label', textContent: FAMILY_LABELS[family] }));
      for (const c of choices) {
        const fill = h('span', { class: 'fill' });
        const b = h(
          'button',
          {
            type: 'button',
            class: 'pick',
            attrs: { 'aria-pressed': String(c.name === from), 'data-family': c.family },
          },
          h('span', { class: 'pick-title' }, c.label, suggested.has(c.name) ? h('span', { class: 'badge', textContent: 'Suggested' }) : null),
          h('span', { class: 'pick-text', textContent: c.hint }),
          kind === 'signal' ? h('span', { class: 'mini-meter', attrs: { 'aria-hidden': 'true' } }, fill) : null,
        );
        if (kind === 'signal') meters.push({ name: c.name, fill });
        b.addEventListener('click', () => {
          from = c.name;
          // Keep the sound part only if it is still a good fit.
          to = null;
          renderBody();
          renderSound();
          renderFoot();
        });
        group.append(b);
      }
      bodyBox.append(group);
    }
    moreBody.hidden = !showMore && hidden === 0;
    moreBody.textContent = showMore ? 'Show fewer' : `Show more (${hidden})`;
    focusWarning.hidden = from !== 'focus';
  }

  function renderPick() {
    optionsBox.hidden = !player.isLayers || !pick;
    optionsBox.replaceChildren();
    if (pick && player.isLayers) {
      optionsBox.append(
        pickOptions(player, kind, pick, (next) => {
          pick = next;
          renderPick();
          renderFoot();
        }),
      );
    }
  }

  function renderSound() {
    soundBox.classList.toggle('layered', player.isLayers);
    if (player.isLayers) {
      renderSoundPicker(soundBox, player, sounds, kind, pick, (next) => {
        pick = next;
        renderSound();
        renderFoot();
      });
      renderPick();
      return;
    }
    optionsBox.hidden = true;
    soundBox.replaceChildren();
    const options = soundOptions();
    if (!from) {
      soundBox.append(h('p', { class: 'muted', textContent: 'First choose a part of the body.' }));
      return;
    }
    if (!options.length) {
      soundBox.append(
        h('p', {
          class: 'muted',
          textContent: player.instrument ? `This instrument has no ${kind === 'signal' ? 'inputs' : 'events to play'}.` : 'The instrument is still loading…',
        }),
      );
      return;
    }
    const rec = recommended();
    const suggested = rec
      ? suggestedSound(rec, items(), kind, from, options.map((o) => o.name))
      : new Set<string>();
    const labels = soundLabels(player);
    for (const o of options) {
      const users = items().filter((i) => i.kind === kind && i.mapping.to === o.name);
      const used = users.length ? `Already moved by ${users.map((u) => itemName(u, labels).split(' → ')[0]).join(', ')}` : '';
      const b = h(
        'button',
        { type: 'button', class: 'pick', attrs: { 'aria-pressed': String(o.name === to) } },
        h('span', { class: 'pick-title' }, o.label, suggested.has(o.name) ? h('span', { class: 'badge', textContent: 'Suggested' }) : null),
        o.text ? h('span', { class: 'pick-text', textContent: o.text }) : null,
        used ? h('span', { class: 'pick-used', textContent: used }) : null,
      );
      b.addEventListener('click', () => {
        to = o.name;
        renderSound();
        renderFoot();
      });
      soundBox.append(b);
    }
  }

  function renderFoot() {
    if (player.isLayers) {
      const body = from ? (BODY_SIGNALS.find((c) => c.name === from) ?? BODY_EVENTS.find((c) => c.name === from))?.label ?? from : null;
      if (!from) preview.textContent = 'Choose a part of the body.';
      else if (!pick) preview.textContent = 'Now choose the sound it adds.';
      else {
        const layer = layerOfPick(pick, kind);
        preview.replaceChildren(
          h('span', { class: 'preview-name', textContent: `${body} → ${layer.name}` }),
          h('span', {
            class: 'preview-text',
            textContent: kind === 'signal' ? 'The sound holds; the signal sets its volume. It goes to your library first.' : 'The sound plays on each event. It goes to your library first.',
          }),
        );
      }
      create.disabled = !from || !pick;
      return;
    }
    if (!from) {
      preview.textContent = 'Choose a part of the body.';
    } else if (!to) {
      preview.textContent = kind === 'signal' ? 'Now choose what it changes in the sound.' : 'Now choose what it plays.';
    } else {
      preview.replaceChildren(
        h('span', { class: 'preview-name', textContent: itemName({ kind, mapping: { from, to } as Item['mapping'] }, soundLabels(player)) }),
        h('span', { class: 'preview-text', textContent: 'It goes to your library. Drag it into the Scene to hear it.' }),
      );
    }
    create.disabled = !from || !to;
  }

  function setKind(next: Kind) {
    kind = next;
    from = null;
    to = null;
    showMore = false;
    for (const b of kindButtons) b.setAttribute('aria-checked', String(b.dataset.kind === kind));
    bodyStep.textContent = 'Choose a part of the body';
    soundStep.textContent = player.isLayers ? 'Choose the sound it adds' : kind === 'signal' ? 'Choose what it changes in the sound' : 'Choose what it plays';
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

  // Live meters on the body choices, so students see what each signal does now.
  let raf = 0;
  const draw = () => {
    if (!dialog.open) return;
    const bio = player.bio;
    for (const m of meters) {
      const n = bio.frame ? bio.n(m.name as Parameters<typeof bio.n>[0]) : 0;
      m.fill.style.transform = `scaleX(${Number.isFinite(n) ? n : 0})`;
    }
    raf = requestAnimationFrame(draw);
  };
  dialog.addEventListener('close', () => cancelAnimationFrame(raf));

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
      raf = requestAnimationFrame(draw);
    },
  };
}
