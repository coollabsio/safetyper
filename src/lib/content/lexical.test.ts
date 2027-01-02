import { afterEach, expect, it, vi } from 'vitest';
import { replaceLexicalText } from './lexical';

afterEach(() => vi.unstubAllGlobals());

// A controlled editor keeps its own text and commits accepted edits asynchronously.
function editor(value: string, accepts = true) {
  class TextNode {
    data = value;
  }
  class Replacement extends Event {
    constructor(
      type: string,
      readonly options: InputEventInit
    ) {
      super(type, options);
    }
  }
  vi.stubGlobal('Text', TextNode);
  vi.stubGlobal('InputEvent', Replacement);
  const node = new TextNode();
  let selected = '';
  const selection = {
    setBaseAndExtent(from: TextNode, start: number, to: TextNode, end: number) {
      selected = from.data.slice(start, end);
      expect(from).toBe(to);
    },
  };
  const root = {
    isConnected: true,
    isContentEditable: true,
    ownerDocument: { getSelection: () => selection },
    querySelector: () => ({ firstChild: node, closest: () => null }),
    get textContent() {
      return node.data;
    },
    focus() {},
    dispatchEvent(event: Replacement) {
      const { inputType, data } = event.options;
      if (event.type !== 'beforeinput' || inputType !== 'insertReplacementText' || !data)
        return true;
      event.preventDefault();
      if (accepts)
        queueMicrotask(() => {
          node.data = node.data.replace(selected, () => data);
        });
      return false;
    },
  };
  return root as unknown as HTMLElement;
}

it('commits successive replacements through the editor and preserves outer spaces', async () => {
  const root = editor('  teh dog  ');
  expect(await replaceLexicalText(root, 'teh dog', 'the dog')).toBe(true);
  expect(await replaceLexicalText(root, 'the dog', 'The dog.')).toBe(true);
  expect(root.textContent).toBe('  The dog.  ');
});

it('keeps new typing when the checked draft is stale', async () => {
  const root = editor('teh dogs');
  expect(await replaceLexicalText(root, 'teh dog', 'the dog')).toBe(false);
  expect(root.textContent).toBe('teh dogs');
});

it('does not report success when the editor cancels without applying', async () => {
  const root = editor('teh dog', false);
  expect(await replaceLexicalText(root, 'teh dog', 'the dog')).toBe(false);
  expect(root.textContent).toBe('teh dog');
});
