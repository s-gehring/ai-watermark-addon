export const LAYER_TAG = 'ai-watermark-layer';

type ShadowRoots = { openOrClosedShadowRoot(element: Element): ShadowRoot | null };

const chromeShadowRoots = typeof browser === 'undefined' ? undefined : (browser as unknown as { dom?: ShadowRoots }).dom;

export function shadowRootOf(element: Element): ShadowRoot | null {
  if (element.localName === LAYER_TAG) return null;
  const firefoxRoot = (element as Element & { openOrClosedShadowRoot?: ShadowRoot | null }).openOrClosedShadowRoot;
  if (firefoxRoot !== undefined) return firefoxRoot ?? element.shadowRoot;
  const chromeRoot = element instanceof HTMLElement ? chromeShadowRoots?.openOrClosedShadowRoot(element) : null;
  return chromeRoot ?? element.shadowRoot;
}

// Firefox returns null in a frame that has been removed from its page.
export function styleOf(element: Element): CSSStyleDeclaration | null {
  return getComputedStyle(element) as CSSStyleDeclaration | null;
}

export function parentOf(element: Element): Element | null {
  if (element.parentElement) return element.parentElement;
  const root = element.getRootNode();
  return root instanceof ShadowRoot ? root.host : null;
}

export function composedContains(ancestor: Element, element: Element): boolean {
  for (let node: Element | null = element; node; node = parentOf(node)) {
    if (node === ancestor) return true;
  }
  return false;
}
