// Lexical owns its DOM. Only replace a plain text run, never flatten mentions,
// formatting, or multiple paragraphs into one string.
export function lexicalRoot(element: HTMLElement): HTMLElement | null {
  return element.closest<HTMLElement>('[data-lexical-editor="true"]');
}

export function lexicalText(root: HTMLElement): Text | null {
  const span = root.querySelector(':scope > p:only-child > [data-lexical-text]:only-child');
  if (!span || span.closest('[contenteditable="false"]')) return null;
  const node = span.firstChild;
  return node instanceof Text && !node.nextSibling && node.data === root.textContent ? node : null;
}

export async function replaceLexicalText(
  root: HTMLElement,
  expected: string,
  replacement: string
): Promise<boolean> {
  const node = lexicalText(root);
  const selection = root.ownerDocument.getSelection();
  if (!node || !selection || !root.isConnected || !root.isContentEditable) return false;
  const original = node.data;
  const start = original.length - original.trimStart().length;
  if (original.trim() !== expected || !expected || /[\r\n]/.test(replacement)) return false;
  const result = original.slice(0, start) + replacement + original.slice(start + expected.length);
  root.focus({ preventScroll: true });
  if (!root.isConnected || lexicalText(root) !== node || node.data !== original) return false;
  selection.setBaseAndExtent(node, start, node, start + expected.length);
  root.dispatchEvent(
    new InputEvent('beforeinput', {
      inputType: 'insertReplacementText',
      data: replacement,
      bubbles: true,
      cancelable: true,
      composed: true,
    })
  );
  // Lexical commits its pending update in a microtask. Cancellation alone
  // does not prove that the editor accepted the replacement.
  await Promise.resolve();
  return root.isConnected && root.textContent === result;
}
