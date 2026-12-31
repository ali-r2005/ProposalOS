/**
 * Shows newly drawn slides without loading the page again: only what differs is
 * changed. Pictures don't blink, and the scroll and the focus stay.
 */

const SLIDE = ".slide-wrapper";

function updateAttributes(shown: Element, drawn: Element): void {
  for (const { name } of [...shown.attributes]) {
    if (!drawn.hasAttribute(name)) shown.removeAttribute(name);
  }
  for (const { name, value, namespaceURI } of [...drawn.attributes]) {
    if (shown.getAttribute(name) !== value) shown.setAttributeNS(namespaceURI, name, value);
  }
}

const isSameKind = (a: Node, b: Node): boolean => a.nodeType === b.nodeType && a.nodeName === b.nodeName;

function updateNode(shown: Node, drawn: Node): void {
  if (shown.nodeType !== Node.ELEMENT_NODE) {
    if (shown.nodeValue !== drawn.nodeValue) shown.nodeValue = drawn.nodeValue;
    return;
  }
  updateAttributes(shown as Element, drawn as Element);
  updateChildren(shown, [...drawn.childNodes], isSameKind);
}

/** `isSame`: whether what is shown can become what was drawn. */
function updateChildren(parent: Node, drawn: Node[], isSame: (shown: Node, drawn: Node) => boolean, shown: Node[] = [...parent.childNodes]): void {
  const end = shown.at(-1)?.nextSibling ?? null;
  const left = [...shown];
  for (const node of drawn) {
    // Something appeared or went: what follows is further along.
    const index = left.findIndex((other) => isSame(other, node));
    if (index === -1) {
      parent.insertBefore((parent.ownerDocument as Document).importNode(node, true), left[0] ?? end);
      continue;
    }
    // Skipped to reach it: gone from the slides.
    for (const gone of left.splice(0, index)) parent.removeChild(gone);
    updateNode(left.shift() as Node, node);
  }
  for (const gone of left) parent.removeChild(gone);
}

/** False when the slides can't be updated this way: load them again instead. */
export function updateSlides(doc: Document, html: string): boolean {
  const next = new DOMParser().parseFromString(html, "text/html");
  const [shown, drawn] = [doc, next].map((page) => [...page.querySelectorAll<HTMLElement>(SLIDE)]);
  const parent = shown[0]?.parentNode;
  if (!parent || drawn.length === 0 || shown.some((slide) => slide.parentNode !== parent)) return false;
  const nameOf = (slide: Node) => `${(slide as HTMLElement).dataset.section}/${(slide as HTMLElement).dataset.component}`;
  updateChildren(parent, drawn, (a, b) => nameOf(a) === nameOf(b), shown);
  return true;
}
