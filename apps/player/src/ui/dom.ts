// A tiny element helper: h('button', { class: 'x', onclick }, 'Label').

type Props<K extends keyof HTMLElementTagNameMap> = Partial<Omit<HTMLElementTagNameMap[K], 'style'>> & {
  class?: string;
  /** Plain attributes, such as aria-* and data-*. */
  attrs?: Record<string, string | number | boolean>;
};

export type Child = Node | string | null | undefined | false;

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Props<K> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  const { class: className, attrs, ...rest } = props;
  if (className) el.className = className;
  Object.assign(el, rest);
  if (attrs) for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

let uid = 0;
/** A unique id for label/aria wiring. */
export function nextId(prefix: string): string {
  return `${prefix}-${++uid}`;
}

export function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} is missing from index.html`);
  return el as T;
}

/** A <select> with options; `groups` makes <optgroup>s. */
export function select(
  options: { value: string; label: string; group?: string }[],
  value: string,
  props: Props<'select'> = {},
): HTMLSelectElement {
  const el = h('select', props);
  const groups = new Map<string, HTMLOptGroupElement>();
  for (const o of options) {
    const opt = h('option', { value: o.value, textContent: o.label });
    if (o.group) {
      let g = groups.get(o.group);
      if (!g) {
        g = h('optgroup', { label: o.group });
        groups.set(o.group, g);
        el.append(g);
      }
      g.append(opt);
    } else {
      el.append(opt);
    }
  }
  el.value = value;
  return el;
}
