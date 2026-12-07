import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import {
  activeCustomProviderFromStorage,
  CUSTOM_MIN_REPLY_TOKENS,
  replyBudget,
  customChatUrl,
  customHeaders,
  customModelsUrl,
  fingerprint,
  formatHeaderLines,
  normalizeBaseUrl,
  parseCustomModelList,
  parseHeaderLines,
  parseCustomProviders,
  pickActiveCustomProvider,
  removeCustomProvider,
  sanitizeHeaders,
  upsertCustomProvider,
  validateBaseUrl,
  validateCustomApiKey,
  validateCustomProvider,
  type CustomProvider,
} from './custom-providers';
import { runProviderChat, TokenLimitError } from './provider-chat';

const goEntry: CustomProvider = {
  id: 'a',
  name: 'OpenCode Go',
  baseUrl: 'https://opencode.ai/zen/go/v1',
  apiKey: 'sk-test',
  model: 'deepseek-v4.1-flash',
};

const localEntry: CustomProvider = {
  id: 'b',
  name: 'LM Studio',
  baseUrl: 'http://localhost:1234/v1',
  apiKey: '',
  model: 'qwen',
};

describe('custom provider URLs', () => {
  it('strips trailing slashes and a pasted chat path', () => {
    expect(normalizeBaseUrl(' https://host/v1/ ')).toBe('https://host/v1');
    expect(normalizeBaseUrl('https://host/v1/chat/completions/')).toBe('https://host/v1');
  });

  it('builds the chat and models endpoints', () => {
    expect(customChatUrl('https://opencode.ai/zen/go/v1/')).toBe(
      'https://opencode.ai/zen/go/v1/chat/completions'
    );
    expect(customModelsUrl('https://opencode.ai/zen/go/v1')).toBe(
      'https://opencode.ai/zen/go/v1/models'
    );
  });

  it('keeps a query string after the endpoint path', () => {
    const base = 'https://host/openai/v1/?api-version=2025-01-01';
    expect(normalizeBaseUrl(base)).toBe('https://host/openai/v1?api-version=2025-01-01');
    expect(customChatUrl(base)).toBe(
      'https://host/openai/v1/chat/completions?api-version=2025-01-01'
    );
    expect(customModelsUrl('https://host/v1/chat/completions?x=1')).toBe(
      'https://host/v1/models?x=1'
    );
  });

  it('rejects URLs fetch() cannot use from the extension', () => {
    expect(validateBaseUrl('https://opencode.ai/zen/go/v1')).toBeNull();
    expect(validateBaseUrl('http://localhost:8080/v1')).toBeNull();
    expect(validateBaseUrl('api.example.com/v1')).toMatch(/https:\/\//);
    expect(validateBaseUrl('ftp://host/v1')).toMatch(/must start/);
    expect(validateBaseUrl('https://user:pass@host/v1')).toMatch(/credentials/);
    expect(validateBaseUrl('https://host/v1#frag')).toMatch(/fragment/);
    expect(validateBaseUrl('https://host/v1#')).toMatch(/fragment/);
    expect(validateBaseUrl('https://host/v1/#')).toMatch(/fragment/);
    expect(validateBaseUrl('  ')).toMatch(/Enter/);
  });

  it('sends a bearer token only when a key is saved', () => {
    expect(customHeaders(goEntry)).toEqual({ Authorization: 'Bearer sk-test' });
    expect(customHeaders(localEntry)).toEqual({});
  });
});

describe('custom provider extra headers', () => {
  it('parses Name: value lines and skips blanks and comments', () => {
    const parsed = parseHeaderLines('x-opencode-session: abc\n\n# note\nX-Title:  SafeTyper ');
    expect(parsed).toEqual({
      headers: { 'x-opencode-session': 'abc', 'X-Title': 'SafeTyper' },
      error: null,
    });
    expect(formatHeaderLines(parsed.headers ?? {})).toBe(
      'x-opencode-session: abc\nX-Title: SafeTyper'
    );
  });

  it('rejects malformed, empty, and reserved headers', () => {
    expect(parseHeaderLines('no colon').error).toMatch(/line 1/);
    expect(parseHeaderLines('Bad Name: x').error).toMatch(/line 1/);
    expect(parseHeaderLines('X-Empty:').error).toMatch(/needs a value/);
    expect(parseHeaderLines('Authorization: Bearer x').error).toMatch(/API key field/);
    expect(parseHeaderLines('Content-Type: text/plain').error).toMatch(/can't be set/);
  });

  it('rejects values fetch() would throw on and repeated names', () => {
    expect(parseHeaderLines('X-Quote: “smart”').error).toMatch(/can't be sent/);
    expect(parseHeaderLines('X-Emoji: ok 🙂').error).toMatch(/can't be sent/);
    expect(parseHeaderLines('x-session: a\nX-Session: b').error).toMatch(/more than once/);
    expect(parseHeaderLines('X-Latin: café').error).toBeNull();
  });

  it('sanitizes headers from storage or messages', () => {
    expect(
      sanitizeHeaders({
        'x-a': ' 1 ',
        'X-A': '2',
        'x-num': 5,
        'x-bad': 'emoji 🙂',
        Cookie: 'c',
        'bad name': 'x',
      })
    ).toEqual({ 'x-a': '1' });
    expect(sanitizeHeaders(['x'])).toEqual({});
    expect(sanitizeHeaders(null)).toEqual({});
  });

  it('sends extra headers alongside the key, never overriding reserved ones', () => {
    expect(
      customHeaders({
        apiKey: 'k',
        headers: { 'x-opencode-session': 's1', authorization: 'evil', 'bad name': 'x' },
      })
    ).toEqual({ 'x-opencode-session': 's1', Authorization: 'Bearer k' });
  });

  it('keeps headers through save and reload', () => {
    const [saved] = upsertCustomProvider([], { ...goEntry, headers: { 'x-a': '1' } });
    expect(parseCustomProviders([saved])[0].headers).toEqual({ 'x-a': '1' });
  });
});

describe('custom provider storage', () => {
  it('drops malformed and duplicate entries', () => {
    const parsed = parseCustomProviders([
      goEntry,
      { ...goEntry, name: 'duplicate id' },
      { id: 'no-url', name: 'x' },
      null,
      'text',
      localEntry,
    ]);
    expect(parsed.map((entry) => entry.id)).toEqual(['a', 'b']);
    expect(parseCustomProviders('not a list')).toEqual([]);
  });

  it('picks the saved active entry, falling back to the first', () => {
    const list = [goEntry, localEntry];
    expect(pickActiveCustomProvider(list, 'b')?.id).toBe('b');
    expect(pickActiveCustomProvider(list, 'missing')?.id).toBe('a');
    expect(pickActiveCustomProvider([], 'a')).toBeNull();
    expect(
      activeCustomProviderFromStorage({ customProviders: list, activeCustomProviderId: 'b' })?.name
    ).toBe('LM Studio');
  });

  it('adds, edits in place, and removes entries', () => {
    let list = upsertCustomProvider([], goEntry);
    list = upsertCustomProvider(list, localEntry);
    list = upsertCustomProvider(list, { ...goEntry, model: 'glm-5.3-flash ' });
    expect(list.map((entry) => entry.id)).toEqual(['a', 'b']);
    expect(list[0].model).toBe('glm-5.3-flash');
    list = removeCustomProvider(list, 'a');
    expect(list.map((entry) => entry.id)).toEqual(['b']);
  });

  it('validates the fields a request needs', () => {
    expect(validateCustomProvider(goEntry)).toBeNull();
    expect(validateCustomProvider({ ...goEntry, name: ' ' })).toMatch(/name/);
    expect(validateCustomProvider({ ...goEntry, baseUrl: 'not a url' })).toMatch(/valid URL/);
    expect(validateCustomProvider({ ...goEntry, baseUrl: 'ftp://host/v1' })).toMatch(/https/);
    expect(validateCustomProvider({ ...goEntry, model: '' })).toMatch(/model/);
    expect(validateCustomProvider({ ...goEntry, apiKey: 'sk-“bad”' })).toMatch(/API key/);
  });

  it('checks API keys the same way before a connection test', () => {
    expect(validateCustomApiKey('')).toBeNull();
    expect(validateCustomApiKey(' example-key_ABC.123 ')).toBeNull();
    expect(validateCustomApiKey('example.token-with_dots.and-dashes')).toBeNull();
    expect(validateCustomApiKey('sk-“bad”')).toMatch(/cannot be sent/);
    expect(validateCustomApiKey('sk-a\nb')).toMatch(/cannot be sent/);
  });
});

describe('custom provider cache keys', () => {
  it('hashes inputs without exposing them', async () => {
    const a = await fingerprint(JSON.stringify(['https://h/v1', 'example-key-one', {}]));
    const b = await fingerprint(JSON.stringify(['https://h/v1', 'example-key-two', {}]));
    expect(a).toMatch(/^[0-9a-f]{16}$/);
    expect(a).not.toBe(b);
    expect(a).not.toContain('example');
  });
});

describe('custom provider model lists', () => {
  it('reads OpenAI, models-key, and bare-array replies', () => {
    expect(parseCustomModelList({ data: [{ id: 'b' }, { id: 'a' }, { id: 'a' }] })).toEqual([
      'a',
      'b',
    ]);
    expect(parseCustomModelList({ models: [{ name: 'llama' }] })).toEqual(['llama']);
    expect(parseCustomModelList(['x', { id: 'y' }])).toEqual(['x', 'y']);
    expect(parseCustomModelList({ error: 'nope' })).toEqual([]);
  });
});

describe('custom provider chat', () => {
  it('posts an OpenAI chat request with the saved key and model', async () => {
    let seenSession = '';
    let seenAuth = '';
    let seenPath = '';
    let seenBody: Record<string, unknown> = {};
    const server = http.createServer((req, res) => {
      seenAuth = req.headers.authorization ?? '';
      seenSession = String(req.headers['x-opencode-session'] ?? '');
      seenPath = req.url ?? '';
      let raw = '';
      req.on('data', (chunk) => (raw += chunk));
      req.on('end', () => {
        seenBody = JSON.parse(raw) as Record<string, unknown>;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ choices: [{ message: { content: '{"issues":[]}' } }] }));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    const entry = {
      ...goEntry,
      baseUrl: `http://127.0.0.1:${port}/v1/`,
      headers: { 'x-opencode-session': 'safetyper-test' },
    };

    try {
      const content = await runProviderChat({
        provider: 'custom',
        endpoint: customChatUrl(entry.baseUrl),
        headers: customHeaders(entry),
        model: entry.model,
        messages: [{ role: 'user', content: 'Helo' }],
      });
      expect(content).toBe('{"issues":[]}');
      expect(seenPath).toBe('/v1/chat/completions');
      expect(seenAuth).toBe('Bearer sk-test');
      expect(seenSession).toBe('safetyper-test');
      expect(seenBody.model).toBe('deepseek-v4.1-flash');
      expect(seenBody).not.toHaveProperty('response_format');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe('reasoning models and the reply budget', () => {
  it('gives custom providers room for reasoning and leaves built-ins unchanged', () => {
    expect(replyBudget('custom', 700)).toBe(CUSTOM_MIN_REPLY_TOKENS);
    expect(replyBudget('custom', 9000)).toBe(9000);
    expect(replyBudget('openrouter', 700)).toBe(700);
    expect(replyBudget('ollama', 512)).toBe(512);
  });

  it('reports an empty reply cut at the token limit instead of returning nothing', async () => {
    const server = http.createServer((_req, res) => {
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          choices: [
            { message: { content: '', reasoning_content: 'thinking…' }, finish_reason: 'length' },
          ],
        })
      );
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    try {
      await expect(
        runProviderChat({
          provider: 'custom',
          endpoint: `http://127.0.0.1:${port}/v1/chat/completions`,
          model: 'reasoner',
          messages: [{ role: 'user', content: 'Helo' }],
          maxTokens: 700,
        })
      ).rejects.toBeInstanceOf(TokenLimitError);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
