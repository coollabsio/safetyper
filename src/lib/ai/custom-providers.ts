/**
 * User-defined OpenAI-compatible providers.
 * Each entry has its own base URL, optional API key, and model. Several can be saved;
 * the one named by activeCustomProviderId is used while selectedProvider is 'custom'.
 */

export const CUSTOM_PROVIDERS_STORAGE_KEY = 'customProviders';
export const ACTIVE_CUSTOM_PROVIDER_STORAGE_KEY = 'activeCustomProviderId';
export const CUSTOM_CACHED_MODELS_STORAGE_KEY = 'customCachedModels';

/**
 * Custom providers often serve reasoning models, which spend part of max_tokens on hidden
 * reasoning before the answer. Give them room so a normal passage is not cut off empty.
 */
export const CUSTOM_MIN_REPLY_TOKENS = 4096;

export function replyBudget(provider: string, requested: number): number {
  return provider === 'custom' ? Math.max(requested, CUSTOM_MIN_REPLY_TOKENS) : requested;
}

export const CUSTOM_PROVIDER_STORAGE_KEYS = [
  CUSTOM_PROVIDERS_STORAGE_KEY,
  ACTIVE_CUSTOM_PROVIDER_STORAGE_KEY,
] as const;

export interface CustomProvider {
  id: string;
  name: string;
  /** OpenAI-compatible base URL, e.g. https://api.example.com/v1 */
  baseUrl: string;
  /** Sent as a Bearer token when set. Local servers often need none. */
  apiKey: string;
  model: string;
  /** Extra request headers some gateways require, e.g. a session or routing header. */
  headers?: Record<string, string>;
}

const MAX_NAME_LENGTH = 60;
const MAX_HEADERS = 20;
const HEADER_NAME = /^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/;
/** fetch() throws on header values outside Latin-1 or with control characters. */
const HEADER_VALUE = /^[\t\x20-\x7e\x80-\xff]*$/;
/** Set by SafeTyper or the browser, so a custom value would conflict or be dropped. */
const RESERVED_HEADERS = new Set([
  'authorization',
  'content-type',
  'content-length',
  'host',
  'cookie',
  'origin',
  'referer',
  'connection',
]);

function readString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function splitQuery(url: string): [string, string] {
  const index = url.indexOf('?');
  return index === -1 ? [url, ''] : [url.slice(0, index), url.slice(index)];
}

/**
 * Accept a base URL or a full chat URL and return the base without a trailing slash.
 * "https://host/v1/chat/completions/" becomes "https://host/v1". A query string
 * (e.g. ?api-version=...) is kept and stays after the path.
 */
export function normalizeBaseUrl(url: string): string {
  const [path, query] = splitQuery(url.trim());
  const base = path
    .replace(/\/+$/, '')
    .replace(/\/chat\/completions$/i, '')
    .replace(/\/+$/, '');
  return base + query;
}

function joinPath(baseUrl: string, suffix: string): string {
  const [path, query] = splitQuery(normalizeBaseUrl(baseUrl));
  return `${path}${suffix}${query}`;
}

export function customChatUrl(baseUrl: string): string {
  return joinPath(baseUrl, '/chat/completions');
}

export function customModelsUrl(baseUrl: string): string {
  return joinPath(baseUrl, '/models');
}

/** Returns a user-facing message, or null when the URL can be used. */
export function validateBaseUrl(url: string): string | null {
  const baseUrl = normalizeBaseUrl(url);
  if (!baseUrl) return 'Enter the base URL of the API.';
  let parsed: URL;
  try {
    parsed = new URL(baseUrl);
  } catch {
    return 'The base URL is not a valid URL. Include https:// or http://.';
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return 'The base URL must start with https:// or http://.';
  }
  if (parsed.username || parsed.password) {
    return 'Remove the credentials from the base URL and use the API key field instead.';
  }
  // A bare trailing "#" leaves parsed.hash empty, but fetch() would still cut the path there.
  if (parsed.hash || baseUrl.includes('#')) return 'The base URL cannot include a # fragment.';
  return null;
}

/**
 * Keep only headers fetch() can send and SafeTyper does not set itself.
 * Names are compared case-insensitively; the first one wins.
 */
export function sanitizeHeaders(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const headers: Record<string, string> = {};
  const seen = new Set<string>();
  for (const [name, raw] of Object.entries(value as Record<string, unknown>)) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    const lower = name.toLowerCase();
    if (!trimmed || !HEADER_NAME.test(name) || !HEADER_VALUE.test(trimmed)) continue;
    if (RESERVED_HEADERS.has(lower) || seen.has(lower)) continue;
    seen.add(lower);
    headers[name] = trimmed;
    if (seen.size >= MAX_HEADERS) break;
  }
  return headers;
}

export function customHeaders(
  provider: Pick<CustomProvider, 'apiKey' | 'headers'>
): Record<string, string> {
  const headers = sanitizeHeaders(provider.headers);
  const key = provider.apiKey.trim();
  if (key && HEADER_VALUE.test(key)) headers.Authorization = `Bearer ${key}`;
  return headers;
}

/**
 * Parse "Name: value" lines. Blank lines and lines starting with # are skipped.
 * Returns the headers, or a user-facing error for the first bad line.
 */
export function parseHeaderLines(
  text: string
): { headers: Record<string, string>; error: null } | { headers: null; error: string } {
  const headers: Record<string, string> = {};
  const seen = new Set<string>();
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line || line.startsWith('#')) continue;
    const colon = line.indexOf(':');
    const name = colon === -1 ? '' : line.slice(0, colon).trim();
    const value = colon === -1 ? '' : line.slice(colon + 1).trim();
    if (!name || !HEADER_NAME.test(name)) {
      return { headers: null, error: `Header line ${i + 1} must look like "Name: value".` };
    }
    if (RESERVED_HEADERS.has(name.toLowerCase())) {
      const hint = name.toLowerCase() === 'authorization' ? ' Use the API key field instead.' : '';
      return { headers: null, error: `The ${name} header can't be set here.${hint}` };
    }
    if (!value) return { headers: null, error: `Header "${name}" needs a value.` };
    if (!HEADER_VALUE.test(value)) {
      return {
        headers: null,
        error: `Header "${name}" has characters that can't be sent, such as curly quotes or emoji.`,
      };
    }
    if (seen.has(name.toLowerCase())) {
      return { headers: null, error: `Header "${name}" is listed more than once.` };
    }
    seen.add(name.toLowerCase());
    headers[name] = value;
  }
  if (Object.keys(headers).length > MAX_HEADERS) {
    return { headers: null, error: `Use at most ${MAX_HEADERS} extra headers.` };
  }
  return { headers, error: null };
}

export function formatHeaderLines(headers: Record<string, string> | undefined): string {
  return Object.entries(headers ?? {})
    .map(([name, value]) => `${name}: ${value}`)
    .join('\n');
}

export function parseCustomProviders(value: unknown): CustomProvider[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const list: CustomProvider[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') continue;
    const record = entry as Record<string, unknown>;
    const id = readString(record.id);
    const baseUrl = normalizeBaseUrl(readString(record.baseUrl));
    if (!id || !baseUrl || seen.has(id)) continue;
    seen.add(id);
    list.push({
      id,
      name: readString(record.name) || baseUrl,
      baseUrl,
      apiKey: readString(record.apiKey),
      model: readString(record.model),
      headers: sanitizeHeaders(record.headers),
    });
  }
  return list;
}

/** The saved active entry, or the first one when the saved id no longer exists. */
export function pickActiveCustomProvider(
  providers: CustomProvider[],
  activeId: unknown
): CustomProvider | null {
  if (providers.length === 0) return null;
  const id = readString(activeId);
  return providers.find((provider) => provider.id === id) ?? providers[0];
}

export function activeCustomProviderFromStorage(
  stored: Record<string, unknown>
): CustomProvider | null {
  return pickActiveCustomProvider(
    parseCustomProviders(stored[CUSTOM_PROVIDERS_STORAGE_KEY]),
    stored[ACTIVE_CUSTOM_PROVIDER_STORAGE_KEY]
  );
}

/** Returns a user-facing message, or null when the key can be sent as a header. */
export function validateCustomApiKey(apiKey: string): string | null {
  const key = apiKey.trim();
  if (key && !HEADER_VALUE.test(key)) {
    return 'The API key has characters that cannot be sent. Paste it again without extra symbols.';
  }
  return null;
}

/** Returns a user-facing message, or null when the entry can be saved. */
export function validateCustomProvider(
  input: Pick<CustomProvider, 'name' | 'baseUrl' | 'model'> & { apiKey?: string }
): string | null {
  const name = input.name.trim();
  if (!name) return 'Give the custom provider a name.';
  if (name.length > MAX_NAME_LENGTH) {
    return `Keep the name under ${MAX_NAME_LENGTH} characters.`;
  }
  const urlError = validateBaseUrl(input.baseUrl);
  if (urlError) return urlError;
  const keyError = validateCustomApiKey(input.apiKey ?? '');
  if (keyError) return keyError;
  if (!input.model.trim()) return 'Choose or type a model for this provider.';
  return null;
}

/** Short hash used to key caches without storing secrets. */
export async function fingerprint(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest).slice(0, 8), (b) =>
    b.toString(16).padStart(2, '0')
  ).join('');
}

export function newCustomProviderId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Insert or replace by id, keeping the original position of an existing entry. */
export function upsertCustomProvider(
  providers: CustomProvider[],
  entry: CustomProvider
): CustomProvider[] {
  const normalized: CustomProvider = {
    id: entry.id,
    name: entry.name.trim(),
    baseUrl: normalizeBaseUrl(entry.baseUrl),
    apiKey: entry.apiKey.trim(),
    model: entry.model.trim(),
    headers: sanitizeHeaders(entry.headers),
  };
  const index = providers.findIndex((provider) => provider.id === entry.id);
  if (index === -1) return [...providers, normalized];
  return providers.map((provider, i) => (i === index ? normalized : provider));
}

export function removeCustomProvider(providers: CustomProvider[], id: string): CustomProvider[] {
  return providers.filter((provider) => provider.id !== id);
}

/**
 * Read an OpenAI-style /models reply ({data: [{id}]}). Some servers answer
 * with {models: [{id | name}]} or a bare array, so those are accepted too.
 */
export function parseCustomModelList(json: unknown): string[] {
  const source = Array.isArray(json)
    ? json
    : json && typeof json === 'object'
      ? ((json as Record<string, unknown>).data ?? (json as Record<string, unknown>).models)
      : null;
  if (!Array.isArray(source)) return [];
  const ids = new Set<string>();
  for (const item of source) {
    if (typeof item === 'string' && item.trim()) {
      ids.add(item.trim());
      continue;
    }
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    const id = readString(record.id) || readString(record.name) || readString(record.model);
    if (id) ids.add(id);
  }
  return [...ids].sort((a, b) => a.localeCompare(b));
}
