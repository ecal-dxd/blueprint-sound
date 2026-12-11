// Drag a mapping between the library and the Scene area, with a mouse or a
// finger. Pointer events, so it works the same on iPhone Safari, Android
// Chrome and laptops. On touch screens a drag starts from the grip (the rest
// of the line still scrolls the page); with a mouse, from anywhere on the line.
// The Add and Remove buttons on each line do the same without dragging.

export type Zone = 'scene' | 'library';

export interface DragOptions {
  zones: HTMLElement[];
  onDrop(id: string, zone: Zone, before: string | undefined): void;
}

const INTERACTIVE = 'button:not(.grip), input, select, textarea, a, label, summary, .line-detail';
const START_DISTANCE = 5;
const EDGE = 64;

export function enableDrag({ zones, onDrop }: DragOptions) {
  let pending: { id: string; line: HTMLElement; row: HTMLElement; x: number; y: number; pointer: number } | null = null;
  let drag: {
    id: string;
    line: HTMLElement;
    ghost: HTMLElement;
    dx: number;
    dy: number;
    zone: HTMLElement | null;
    pointer: number;
    x: number;
    y: number;
  } | null = null;
  let scrollRaf = 0;

  const zoneAt = (x: number, y: number) =>
    zones.find((z) => {
      const r = z.getBoundingClientRect();
      return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
    }) ?? null;

  const beforeIn = (zone: HTMLElement, y: number, id: string): string | undefined => {
    const lines = [...zone.querySelectorAll<HTMLElement>('.line')].filter((l) => l.dataset.id !== id);
    const next = lines.find((l) => {
      const r = l.getBoundingClientRect();
      return r.top + r.height / 2 > y;
    });
    return next?.dataset.id;
  };

  const start = (p: NonNullable<typeof pending>, x: number, y: number) => {
    const r = p.row.getBoundingClientRect();
    const ghost = p.row.cloneNode(true) as HTMLElement;
    ghost.classList.add('ghost');
    ghost.removeAttribute('id');
    ghost.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
    ghost.setAttribute('aria-hidden', 'true');
    ghost.style.width = `${r.width}px`;
    document.body.append(ghost);
    p.line.classList.add('dragging');
    document.documentElement.classList.add('is-dragging');
    drag = { id: p.id, line: p.line, ghost, dx: x - r.left, dy: y - r.top, zone: null, pointer: p.pointer, x, y };
    move(x, y);
    scrollRaf = requestAnimationFrame(autoScroll);
  };

  const move = (x: number, y: number) => {
    if (!drag) return;
    drag.x = x;
    drag.y = y;
    drag.ghost.style.transform = `translate(${x - drag.dx}px, ${y - drag.dy}px)`;
    const zone = zoneAt(x, y);
    if (zone !== drag.zone) {
      drag.zone?.classList.remove('over');
      zone?.classList.add('over');
      drag.zone = zone;
    }
  };

  // Scroll the page when the finger nears the top or bottom edge (phones).
  const autoScroll = () => {
    if (!drag) return;
    const { y } = drag;
    const speed = y < EDGE ? -(EDGE - y) / 4 : y > innerHeight - EDGE ? (y - (innerHeight - EDGE)) / 4 : 0;
    if (speed) {
      scrollBy(0, speed);
      move(drag.x, drag.y);
    }
    scrollRaf = requestAnimationFrame(autoScroll);
  };

  const finish = (drop: boolean) => {
    cancelAnimationFrame(scrollRaf);
    if (drag) {
      const { id, line, ghost, zone, y } = drag;
      ghost.remove();
      line.classList.remove('dragging');
      zone?.classList.remove('over');
      document.documentElement.classList.remove('is-dragging');
      drag = null;
      if (drop && zone) {
        const name = zone.dataset.zone as Zone;
        onDrop(id, name, beforeIn(zone, y, id));
      }
    }
    pending = null;
  };

  document.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || drag) return;
    const target = e.target as HTMLElement;
    const line = target.closest<HTMLElement>('.line');
    const row = target.closest<HTMLElement>('.line-row');
    if (!line || !row || !line.dataset.id) return;
    const onGrip = !!target.closest('.grip');
    if (!onGrip && (e.pointerType !== 'mouse' || target.closest(INTERACTIVE))) return;
    pending = { id: line.dataset.id, line, row, x: e.clientX, y: e.clientY, pointer: e.pointerId };
    if (onGrip) {
      e.preventDefault();
      start(pending, e.clientX, e.clientY);
    }
  });

  document.addEventListener(
    'pointermove',
    (e) => {
      if (drag && e.pointerId === drag.pointer) {
        e.preventDefault();
        move(e.clientX, e.clientY);
      } else if (pending && e.pointerId === pending.pointer) {
        if (Math.hypot(e.clientX - pending.x, e.clientY - pending.y) > START_DISTANCE) start(pending, e.clientX, e.clientY);
      }
    },
    { passive: false },
  );

  document.addEventListener('pointerup', (e) => {
    if (drag && e.pointerId === drag.pointer) finish(true);
    else if (pending && e.pointerId === pending.pointer) pending = null;
  });
  document.addEventListener('pointercancel', () => finish(false));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && drag) finish(false);
  });
}
