export function normalizeEditableText(raw: string): string {
  return raw.replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ');
}

function isInsideSup(node: Node, container: HTMLElement): boolean {
  let cur: Node | null = node.parentNode;
  while (cur && cur !== container) {
    if (cur.nodeType === Node.ELEMENT_NODE && (cur as Element).tagName === 'SUP') {
      return true;
    }
    cur = cur.parentNode;
  }
  return false;
}

function createTextWalker(container: HTMLElement): TreeWalker {
  return document.createTreeWalker(container, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      return isInsideSup(node, container)
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_ACCEPT;
    },
  });
}

export function getElementPlainText(container: HTMLElement): string {
  const walker = createTextWalker(container);
  let node: Node | null;
  let out = '';
  while ((node = walker.nextNode())) {
    out += node.textContent || '';
  }
  return normalizeEditableText(out);
}

export function getNormalizedPointOffset(
  container: HTMLElement,
  targetNode: Node,
  targetOffset: number
): number | null {
  try {
    if (!container.contains(targetNode)) return null;
    const boundary = document.createRange();
    boundary.setStart(targetNode, targetOffset);
    boundary.collapse(true);
    const walker = createTextWalker(container);
    let node: Node | null;
    let total = 0;
    while ((node = walker.nextNode())) {
      const raw = node.textContent || '';
      if (node === targetNode) {
        return total + normalizeEditableText(raw.slice(0, targetOffset)).length;
      }
      if (boundary.comparePoint(node, 0) >= 0) {
        return total;
      }
      total += normalizeEditableText(raw).length;
    }
    return total;
  } catch {
    return null;
  }
}

export function computeSelectionOffsets(
  container: HTMLElement,
  range: Range
): { start: number; end: number } | null {
  try {
    if (!container.contains(range.startContainer) || !container.contains(range.endContainer)) {
      return null;
    }
    const start = getNormalizedPointOffset(container, range.startContainer, range.startOffset);
    const end = getNormalizedPointOffset(container, range.endContainer, range.endOffset);
    if (start === null || end === null || end <= start) return null;
    return { start, end };
  } catch {
    return null;
  }
}

export function getCaretOffsetInElement(container: HTMLElement): number | null {
  try {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return null;
    const range = sel.getRangeAt(0);
    if (!container.contains(range.startContainer)) return null;
    return getNormalizedPointOffset(container, range.startContainer, range.startOffset);
  } catch {
    return null;
  }
}

export function restoreSelectionOffsets(
  container: HTMLElement,
  start: number,
  end: number
): void {
  try {
    const sel = window.getSelection();
    if (!sel) return;
    const walker = createTextWalker(container);
    const nodes: Array<{ node: Node; rawLen: number; normLen: number; start: number }> = [];
    let total = 0;
    let n: Node | null;
    while ((n = walker.nextNode())) {
      const raw = n.textContent || '';
      const normLen = normalizeEditableText(raw).length;
      nodes.push({ node: n, rawLen: raw.length, normLen, start: total });
      total += normLen;
    }

    if (nodes.length === 0) {
      const range = document.createRange();
      range.selectNodeContents(container);
      range.collapse(true);
      sel.removeAllRanges();
      sel.addRange(range);
      return;
    }

    const clampedStart = Math.max(0, Math.min(total, start));
    const clampedEnd = Math.max(clampedStart, Math.min(total, end));

    // Anchor start strictly inside a text node (prefer start of next node over end of previous)
    let startEntry = nodes[nodes.length - 1];
    for (const entry of nodes) {
      if (entry.normLen > 0 && entry.start + entry.normLen > clampedStart) {
        startEntry = entry;
        break;
      }
      if (entry.start + entry.normLen >= clampedStart && entry === nodes[nodes.length - 1]) {
        startEntry = entry;
        break;
      }
    }

    let endEntry = nodes[nodes.length - 1];
    for (const entry of nodes) {
      if (entry.start + entry.normLen >= clampedEnd) {
        endEntry = entry;
        break;
      }
    }

    const range = document.createRange();
    range.setStart(
      startEntry.node,
      Math.max(0, Math.min(startEntry.rawLen, clampedStart - startEntry.start))
    );
    range.setEnd(
      endEntry.node,
      Math.max(0, Math.min(endEntry.rawLen, clampedEnd - endEntry.start))
    );
    sel.removeAllRanges();
    sel.addRange(range);
  } catch {
    // Ignore benign DOM range exceptions
  }
}

export function insertPlainTextAtCaret(text: string): void {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return;
  const range = sel.getRangeAt(0);
  range.deleteContents();
  const node = document.createTextNode(text);
  range.insertNode(node);
  range.setStartAfter(node);
  range.setEndAfter(node);
  sel.removeAllRanges();
  sel.addRange(range);
}
