/** Observe native ARIA attributes after the lazy Stencil instance exists. */
export function observeGridAriaAttributes(
  element: HTMLElement,
  onChange: () => void,
): MutationObserver | undefined {
  // The server-rendering environment may not implement MutationObserver;
  // the initial render still reads the current host attributes.
  if (typeof MutationObserver === 'undefined') {
    return;
  }
  const observer = new MutationObserver(onChange);
  observer.observe(element, {
    attributes: true,
    attributeFilter: [
      'aria-label',
      'aria-labelledby',
      'aria-describedby',
      'aria-description',
    ],
  });
  return observer;
}
