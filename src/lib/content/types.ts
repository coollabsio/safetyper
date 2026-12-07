import type { CustomProvider } from '../ai/custom-providers';
/**
 * Type definitions for SafeTyper content script
 */

import type { WritingGoals } from '../goals';

/**
 * Supported API providers
 */
export type ApiProvider = 'openrouter' | 'groq' | 'ollama' | 'custom';

/**
 * OpenRouter API Message
 */
export interface OpenRouterMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

/**
 * OpenRouter API Request Payload
 */
export interface OpenRouterRequestPayload {
  model: string;
  messages: OpenRouterMessage[];
  temperature: number;
  response_format?: { type: string };
}

/**
 * OpenRouter API Response
 */
export interface OpenRouterResponse {
  choices: {
    message: {
      content: string;
    };
  }[];
}

/**
 * Browser runtime message for grammar check
 */
export interface CheckGrammarMessage {
  action: 'checkGrammar';
  referer: string;
  payload: OpenRouterRequestPayload;
  requestId?: string;
}

/**
 * Browser runtime response for grammar check
 */
export interface CheckGrammarResponse {
  success: boolean;
  data?: OpenRouterResponse;
  error?: string;
  cancelled?: boolean;
}

/**
 * OpenRouter model from the API
 */
export interface OpenRouterModel {
  id: string;
  name: string;
  pricing: { prompt: string; completion: string };
}

/**
 * Cached models data with timestamp
 */
export interface CachedModelsData {
  models: OpenRouterModel[];
  fetchedAt: number;
}

/**
 * Storage schema for extension settings
 */
export interface StorageSchema {
  selectedProvider?: ApiProvider;
  openRouterKey?: string;
  selectedModel?: string;
  cachedModels?: CachedModelsData;
  groqKey?: string;
  groqSelectedModel?: string;
  groqCachedModels?: CachedModelsData;
  ollamaEndpoint?: string;
  ollamaSelectedModel?: string;
  ollamaCachedModels?: CachedModelsData;
  darkMode?: boolean;
  hasCompletedOnboarding?: boolean;
  customSystemPrompt?: string;
  writingGoals?: WritingGoals;
  popupTab?: 'translate' | 'settings';
  translateSourceLanguage?: string;
  translateTargetLanguage?: string;
  translateDraft?: string;
  translateResult?: string;
  translateDetectedLanguage?: string;
  translateAlternatives?: Array<{ text: string; meaning: string }>;
  autoCheckEnabled?: boolean;
  autoCheckDisabledHosts?: string[];
  iconSize?: 'small' | 'medium' | 'hidden';
  personalDictionary?: string[];
  disabledGroups?: string[];
  translateDraftEpoch?: number;
  translateSelectionHandoff?: { text: string; at: number; translation?: string; detected?: string };
  /** OpenAI-compatible providers added by the user; see lib/ai/custom-providers.ts. */
  customProviders?: CustomProvider[];
  activeCustomProviderId?: string;
  /** Model lists per custom endpoint, keyed by a hash of URL, key and headers. */
  customCachedModels?: Record<string, { models: OpenRouterModel[]; fetchedAt: number }>;
}

/**
 * Diff operation type
 */
export type DiffOperationType = 'equal' | 'insert' | 'delete';

/**
 * Diff operation
 */
export interface DiffOperation {
  type: DiffOperationType;
  text: string;
}

/**
 * Word group for diff display
 */
export interface WordGroup {
  original: string[];
  corrected: string[];
}

/**
 * Position coordinates
 */
export interface Position {
  left: number;
  top: number;
}

/**
 * Interaction mode for the content script
 */
export type InteractionMode = 'focus' | 'selection';

/**
 * Content script state
 */
export interface ContentScriptState {
  activeInput: HTMLElement | null;
  iconContainer: HTMLDivElement | null;
  popup: HTMLDivElement | null;
  typingTimer: number | null;
  isTyping: boolean;
  isComposing: boolean;
  lastTypingTime: number;
  typingSpeedHistory: number[];
  cachedPosition: Position | null;
  lastInputRect: DOMRect | null;
  interactionMode: InteractionMode;
  selectedText: string | null;
  selectedRange: Range | null;
  selectionInEditable: boolean;
  selectionAnchorElement: HTMLElement | null;
  selectionStartOffset: number | null;
  selectionEndOffset: number | null;
}

/**
 * Configuration constants
 */
export interface Config {
  DEBOUNCE_FAST: number;
  DEBOUNCE_MEDIUM: number;
  DEBOUNCE_SLOW: number;
  TYPING_SPEED_FAST: number;
  TYPING_SPEED_MEDIUM: number;
  TYPING_HISTORY_SIZE: number;
  ICON_SIZE: number;
  ICON_OFFSET: number;
  BLUR_DELAY: number;
  MAX_TEXT_LENGTH: number;
  SELECTION_DEBOUNCE: number;
  MIN_SELECTION_LENGTH: number;
  AUTO_CHECK_DEBOUNCE: number;
  AUTO_CHECK_MIN_CHARS: number;
}

/**
 * Cache entry for API responses
 */
export interface CacheEntry {
  correctedText: string;
  suggestionsJson?: string;
  timestamp: number;
}

/**
 * API cache
 */
export interface ApiCache {
  get(key: string): CacheEntry | undefined;
  set(key: string, value: string, suggestionsJson?: string): void;
  clear(): void;
  size(): number;
}
