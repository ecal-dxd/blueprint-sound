// Settings read from the page address.

/** `?demo` in the page address starts the player on the demo body. */
export function demoFromQuery(search: string): boolean {
  return new URLSearchParams(search).has('demo');
}
