<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import { storage } from '#imports';
  import { browser } from 'wxt/browser';
  import type { ApiProvider, OpenRouterModel } from '../../lib/content/types';
  import {
    PROVIDER_CONFIG,
    DEFAULT_PROVIDER,
    DEFAULT_SYSTEM_PROMPT,
  } from '../../lib/content/config';
  import {
    AUDIENCE_OPTIONS,
    DEFAULT_WRITING_GOALS,
    DOMAIN_OPTIONS,
    FORMALITY_OPTIONS,
    INTENT_OPTIONS,
    parseWritingGoals,
    WRITING_GOALS_STORAGE_KEY,
    type Audience,
    type Domain,
    type Formality,
    type Intent,
  } from '../../lib/goals';
  import CustomProviderFields from '../../components/CustomProviderFields.svelte';
  import {
    formatHeaderLines,
    newCustomProviderId,
    normalizeBaseUrl,
    parseCustomProviders,
    parseHeaderLines,
    pickActiveCustomProvider,
    removeCustomProvider,
    upsertCustomProvider,
    validateBaseUrl,
    validateCustomApiKey,
    validateCustomProvider,
    type CustomProvider,
  } from '../../lib/ai/custom-providers';
  import TranslatePanel from './TranslatePanel.svelte';
  import WritingPreferences from './WritingPreferences.svelte';

  const version = browser.runtime.getManifest().version;

  const selectedProviderStorage = storage.defineItem<ApiProvider>('local:selectedProvider', {
    fallback: 'openrouter',
  });

  const selectedModelStorage = storage.defineItem<string>('local:selectedModel', {
    fallback: 'google/gemini-2.5-flash',
  });

  const openRouterKeyStorage = storage.defineItem<string>('local:openRouterKey');

  const groqSelectedModelStorage = storage.defineItem<string>('local:groqSelectedModel', {
    fallback: 'openai/gpt-oss-120b',
  });

  const groqKeyStorage = storage.defineItem<string>('local:groqKey');

  const ollamaSelectedModelStorage = storage.defineItem<string>('local:ollamaSelectedModel', {
    fallback: 'llama3.2',
  });

  const ollamaEndpointStorage = storage.defineItem<string>('local:ollamaEndpoint', {
    fallback: 'http://localhost:11434',
  });

  const customProvidersStorage = storage.defineItem<CustomProvider[]>('local:customProviders', {
    fallback: [],
  });

  const activeCustomProviderStorage = storage.defineItem<string>('local:activeCustomProviderId', {
    fallback: '',
  });

  const darkModeStorage = storage.defineItem<boolean>('local:darkMode', {
    fallback: false,
  });

  const customSystemPromptStorage = storage.defineItem<string>('local:customSystemPrompt', {
    fallback: '',
  });

  const writingGoalsStorage = storage.defineItem<typeof DEFAULT_WRITING_GOALS>(
    `local:${WRITING_GOALS_STORAGE_KEY}`,
    { fallback: DEFAULT_WRITING_GOALS }
  );

  const popupTabStorage = storage.defineItem<'translate' | 'settings'>('local:popupTab', {
    fallback: 'translate',
  });

  const autoCheckEnabledStorage = storage.defineItem<boolean>('local:autoCheckEnabled', {
    fallback: false,
  });

  const iconSizeStorage = storage.defineItem<'small' | 'medium' | 'hidden'>('local:iconSize', {
    fallback: 'small',
  });
  const autoCheckDisabledHostsStorage = storage.defineItem<string[]>(
    'local:autoCheckDisabledHosts',
    {
      fallback: [],
    }
  );

  // Fallback models per provider
  const OPENROUTER_FALLBACK_MODELS: OpenRouterModel[] = [
    {
      id: 'google/gemini-2.5-flash',
      name: 'Google: Gemini 2.5 Flash',
      pricing: { prompt: '0.000000075', completion: '0.0000003' },
    },
    {
      id: 'google/gemini-2.0-flash-001',
      name: 'Google: Gemini 2.0 Flash',
      pricing: { prompt: '0.000000075', completion: '0.0000003' },
    },
    {
      id: 'openai/gpt-4o-mini',
      name: 'OpenAI: GPT-4o Mini',
      pricing: { prompt: '0.00000015', completion: '0.0000006' },
    },
    {
      id: 'meta-llama/llama-3.3-70b-instruct',
      name: 'Meta: Llama 3.3 70B',
      pricing: { prompt: '0.00000059', completion: '0.00000079' },
    },
    {
      id: 'anthropic/claude-3-5-sonnet',
      name: 'Anthropic: Claude 3.5 Sonnet',
      pricing: { prompt: '0.000003', completion: '0.000015' },
    },
  ];

  const GROQ_FALLBACK_MODELS: OpenRouterModel[] = [
    {
      id: 'openai/gpt-oss-120b',
      name: 'openai/gpt-oss-120b',
      pricing: { prompt: '0', completion: '0' },
    },
    {
      id: 'openai/gpt-oss-20b',
      name: 'openai/gpt-oss-20b',
      pricing: { prompt: '0', completion: '0' },
    },
  ];

  const OLLAMA_FALLBACK_MODELS: OpenRouterModel[] = [
    { id: 'llama3.2', name: 'llama3.2', pricing: { prompt: '0', completion: '0' } },
  ];

  function getFallbackModels(provider: ApiProvider): OpenRouterModel[] {
    if (provider === 'openrouter') return OPENROUTER_FALLBACK_MODELS;
    if (provider === 'groq') return GROQ_FALLBACK_MODELS;
    if (provider === 'custom') {
      return selectedModel
        ? [{ id: selectedModel, name: selectedModel, pricing: { prompt: '0', completion: '0' } }]
        : [];
    }
    return OLLAMA_FALLBACK_MODELS;
  }

  // State
  let selectedProvider = $state<ApiProvider>('openrouter');
  let selectedModel = $state('google/gemini-2.5-flash');
  let apiKey = $state('');
  let isLoading = $state(false);
  let showSavedPopup = $state(false);
  let isApiKeyFromEnv = $state(false);
  let darkMode = $state(false);
  let ollamaEndpoint = $state('http://localhost:11434');
  let connectionStatus: 'idle' | 'checking' | 'connected' | 'error' = $state('idle');
  let connectionError = $state('');
  let connectionModelCount = $state(0);
  let customSystemPrompt = $state('');
  let goalAudience = $state<Audience>(DEFAULT_WRITING_GOALS.audience);
  let goalFormality = $state<Formality>(DEFAULT_WRITING_GOALS.formality);
  let goalDomain = $state<Domain>(DEFAULT_WRITING_GOALS.domain);
  let goalIntent = $state<Intent>(DEFAULT_WRITING_GOALS.intent);
  let showAdvanced = $state(false);
  let activeTab = $state<'translate' | 'settings'>('translate');
  let autoCheckEnabled = $state(false);
  let iconSize = $state<'small' | 'medium' | 'hidden'>('small');
  const iconSizes = ['small', 'medium', 'hidden'] as const;
  let disabledHosts = $state<string[]>([]);
  let currentHost = $state('');

  // Custom OpenAI-compatible providers
  let customProviders = $state<CustomProvider[]>([]);
  let customId = $state('');
  let customName = $state('');
  let customBaseUrl = $state('');
  let customApiKey = $state('');
  let customHeadersText = $state('');
  let customIsNew = $state(false);
  let confirmingRemove = $state(false);
  let customStatus: 'idle' | 'checking' | 'connected' | 'error' = $state('idle');
  let customStatusText = $state('');

  let providerConfig = $derived(PROVIDER_CONFIG[selectedProvider]);
  let showPricing = $derived(selectedProvider === 'openrouter');
  let isOllama = $derived(selectedProvider === 'ollama');
  let isCustom = $derived(selectedProvider === 'custom');
  let providerSelectValue = $derived(
    isCustom ? `custom:${customIsNew ? 'new' : customId}` : selectedProvider
  );

  // Model combobox state
  let allModels: OpenRouterModel[] = $state(OPENROUTER_FALLBACK_MODELS);
  let isLoadingModels = $state(false);
  let searchQuery = $state('');
  let isDropdownOpen = $state(false);
  let highlightedIndex = $state(-1);
  let comboboxEl: HTMLDivElement | undefined = $state();
  let listEl: HTMLUListElement | undefined = $state();
  let inputEl: HTMLInputElement | undefined = $state();

  let filteredModels = $derived(
    allModels.filter((m) => {
      const q = searchQuery.trim().toLowerCase();
      if (!q) return true;
      return m.name.toLowerCase().includes(q) || m.id.toLowerCase().includes(q);
    })
  );

  let canUseTypedModel = $derived(
    isCustom && searchQuery.trim().length > 0 && !allModels.some((m) => m.id === searchQuery.trim())
  );

  let selectedModelDisplay = $derived(
    allModels.find((m) => m.id === selectedModel)?.name || selectedModel
  );

  function formatPrice(model: OpenRouterModel): string {
    const promptPrice = parseFloat(model.pricing.prompt) * 1_000_000;
    const completionPrice = parseFloat(model.pricing.completion) * 1_000_000;
    const fmt = (n: number) => {
      if (n === 0) return '$0';
      if (n < 0.01) return `$${n.toFixed(4)}`;
      if (n < 1) return `$${n.toFixed(2)}`;
      return `$${n.toFixed(1)}`;
    };
    return `${fmt(promptPrice)} / ${fmt(completionPrice)} per M tokens`;
  }

  function openDropdown() {
    isDropdownOpen = true;
    searchQuery = '';
    highlightedIndex = -1;
  }

  function closeDropdown() {
    isDropdownOpen = false;
    searchQuery = '';
    highlightedIndex = -1;
  }

  function toggleDropdown() {
    if (isDropdownOpen) {
      closeDropdown();
    } else {
      openDropdown();
      setTimeout(() => inputEl?.focus(), 0);
    }
  }

  function selectModel(model: OpenRouterModel) {
    selectedModel = model.id;
    closeDropdown();
  }

  function useTypedModel() {
    const typed = searchQuery.trim();
    if (!typed) return;
    selectedModel = typed;
    closeDropdown();
  }

  /**
   * Custom providers accept any model id, so keep what the user typed when they
   * click away or save without picking. Once the server's list is loaded, a
   * partial match of listed models stays a search and is not committed.
   */
  function commitTypedModel(): void {
    if (!isCustom || !isDropdownOpen) return;
    const typed = searchQuery.trim();
    if (!typed) return;
    const exact = allModels.find((m) => m.id === typed);
    if (exact) selectedModel = exact.id;
    // Before a server list loads, the only entry is the saved model, so a prefix of it
    // is a new model id, not a search.
    else if (!hasFetchedCustomModels || filteredModels.length === 0) selectedModel = typed;
  }

  function handleSearchInput(event: Event) {
    searchQuery = (event.target as HTMLInputElement).value;
    highlightedIndex = -1;
    if (!isDropdownOpen) isDropdownOpen = true;
  }

  function handleComboKeydown(event: KeyboardEvent) {
    if (!isDropdownOpen) {
      if (event.key === 'ArrowDown' || event.key === 'Enter') {
        event.preventDefault();
        openDropdown();
      }
      return;
    }

    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        highlightedIndex = Math.min(
          highlightedIndex + 1,
          filteredModels.length - 1 + (canUseTypedModel ? 1 : 0)
        );
        scrollToHighlighted();
        break;
      case 'ArrowUp':
        event.preventDefault();
        highlightedIndex = Math.max(highlightedIndex - 1, 0);
        scrollToHighlighted();
        break;
      case 'Enter':
        event.preventDefault();
        if (highlightedIndex >= 0 && highlightedIndex < filteredModels.length) {
          selectModel(filteredModels[highlightedIndex]);
        } else if (canUseTypedModel) {
          useTypedModel();
        } else if (isCustom) {
          const exact = allModels.find((m) => m.id === searchQuery.trim());
          if (exact) selectModel(exact);
        }
        break;
      case 'Escape':
        event.preventDefault();
        closeDropdown();
        break;
    }
  }

  function scrollToHighlighted() {
    if (!listEl || highlightedIndex < 0) return;
    const items = listEl.querySelectorAll('li');
    if (items[highlightedIndex]) {
      items[highlightedIndex].scrollIntoView({ block: 'nearest' });
    }
  }

  function handleClickOutside(event: MouseEvent) {
    if (comboboxEl && !comboboxEl.contains(event.target as Node)) {
      commitTypedModel();
      closeDropdown();
    }
  }

  /**
   * Bumped whenever the provider or the custom entry changes, so a slow reply
   * for the previous one cannot overwrite the list or the chosen model.
   */
  let modelsFetchGen = 0;

  function invalidateModelFetches(): number {
    modelsFetchGen += 1;
    isLoadingModels = false;
    return modelsFetchGen;
  }

  /** True once the custom server returned a model list, so typed text is a search. */
  let hasFetchedCustomModels = false;

  /**
   * Bumped only by another provider switch. Model fetches and edits must not cancel
   * a switch, or the new provider would show the previous one's key and model.
   */
  let providerSwitchGen = 0;

  /** Bumped per Ollama check, endpoint edit and provider switch; older replies are dropped. */
  let ollamaCheckGen = 0;

  async function fetchModels(force = false) {
    if (isCustom) {
      await fetchCustomModels(force);
      return;
    }
    const gen = ++modelsFetchGen;
    const provider = selectedProvider;
    isLoadingModels = true;
    try {
      const response = await browser.runtime.sendMessage({
        action: 'fetchModels',
        provider,
        force,
      });
      if (gen !== modelsFetchGen) return;
      if (response?.success && response.data?.length > 0) {
        allModels = response.data;
        if (!allModels.find((m) => m.id === selectedModel)) {
          selectedModel = PROVIDER_CONFIG[provider].defaultModel;
        }
      }
    } catch (error) {
      if (gen !== modelsFetchGen) return;
      console.error('Failed to fetch models:', error);
      allModels = getFallbackModels(provider);
    } finally {
      if (gen === modelsFetchGen) isLoadingModels = false;
    }
  }

  async function fetchCustomModels(force = false): Promise<void> {
    // Also clears the spinner, so an early return below cannot leave it stuck.
    const gen = invalidateModelFetches();
    const baseUrl = normalizeBaseUrl(customBaseUrl);
    if (!baseUrl) {
      customStatus = 'idle';
      return;
    }
    const urlError = validateBaseUrl(baseUrl);
    if (urlError) {
      customStatus = 'error';
      customStatusText = urlError;
      return;
    }
    const keyError = validateCustomApiKey(customApiKey);
    if (keyError) {
      customStatus = 'error';
      customStatusText = keyError;
      return;
    }
    const parsedHeaders = parseHeaderLines(customHeadersText);
    if (parsedHeaders.error !== null) {
      customStatus = 'error';
      customStatusText = parsedHeaders.error;
      return;
    }
    isLoadingModels = true;
    customStatus = 'checking';
    customStatusText = '';
    try {
      const response = await browser.runtime.sendMessage({
        action: 'fetchModels',
        provider: 'custom',
        force,
        customProvider: { baseUrl, apiKey: customApiKey.trim(), headers: parsedHeaders.headers },
      });
      if (gen !== modelsFetchGen) return;
      if (!response?.success) {
        throw new Error(response?.error || 'Could not load models');
      }
      const models: OpenRouterModel[] = Array.isArray(response.data) ? response.data : [];
      allModels = models.length > 0 ? models : getFallbackModels('custom');
      hasFetchedCustomModels = models.length > 0;
      customStatus = 'connected';
      customStatusText = `Connected (${models.length} ${models.length === 1 ? 'model' : 'models'})`;
    } catch (error) {
      if (gen !== modelsFetchGen) return;
      hasFetchedCustomModels = false;
      console.error('Failed to fetch custom provider models:', error);
      allModels = getFallbackModels('custom');
      customStatus = 'error';
      const detail = error instanceof Error ? error.message : 'Connection failed';
      customStatusText = `${detail}. You can still type a model name.`;
    } finally {
      if (gen === modelsFetchGen) isLoadingModels = false;
    }
  }

  function loadCustomEntry(entry: CustomProvider | null): void {
    invalidateModelFetches();
    hasFetchedCustomModels = false;
    confirmingRemove = false;
    customStatus = 'idle';
    customStatusText = '';
    if (entry) {
      customId = entry.id;
      customName = entry.name;
      customBaseUrl = entry.baseUrl;
      customApiKey = entry.apiKey;
      customHeadersText = formatHeaderLines(entry.headers);
      selectedModel = entry.model;
      customIsNew = false;
    } else {
      customId = newCustomProviderId();
      customName = '';
      customBaseUrl = '';
      customApiKey = '';
      customHeadersText = '';
      selectedModel = '';
      customIsNew = true;
    }
    allModels = getFallbackModels('custom');
  }

  async function saveCustomProvider(): Promise<boolean> {
    commitTypedModel();
    closeDropdown();
    const error = validateCustomProvider({
      name: customName,
      baseUrl: customBaseUrl,
      apiKey: customApiKey,
      model: selectedModel,
    });
    if (error) {
      alert(error);
      return false;
    }
    const parsedHeaders = parseHeaderLines(customHeadersText);
    if (parsedHeaders.error !== null) {
      alert(parsedHeaders.error);
      return false;
    }
    // Re-read so a second Settings window cannot overwrite entries added meanwhile.
    const latest = parseCustomProviders(await customProvidersStorage.getValue());
    const next = upsertCustomProvider(latest, {
      id: customId,
      name: customName,
      baseUrl: customBaseUrl,
      apiKey: customApiKey,
      model: selectedModel,
      headers: parsedHeaders.headers,
    });
    await customProvidersStorage.setValue(next);
    await activeCustomProviderStorage.setValue(customId);
    customProviders = next;
    customBaseUrl = normalizeBaseUrl(customBaseUrl);
    customIsNew = false;
    return true;
  }

  async function removeCurrentCustomProvider(): Promise<void> {
    if (!confirmingRemove) {
      confirmingRemove = true;
      return;
    }
    try {
      const latest = parseCustomProviders(await customProvidersStorage.getValue());
      const next = removeCustomProvider(latest, customId);
      await customProvidersStorage.setValue(next);
      customProviders = next;

      // Only the provider in use changes, and only if it was the one removed.
      const storedProvider = await selectedProviderStorage.getValue();
      const storedActiveId = await activeCustomProviderStorage.getValue();
      const activeKept = next.some((entry) => entry.id === storedActiveId);
      if (!activeKept) await activeCustomProviderStorage.setValue(next[0]?.id ?? '');

      if (storedProvider === 'custom') {
        if (next.length === 0) {
          // Nothing custom is left, so checks go back to the default provider.
          await selectedProviderStorage.setValue(DEFAULT_PROVIDER);
          await switchProvider(DEFAULT_PROVIDER);
        } else {
          await switchProvider(`custom:${activeKept ? storedActiveId : next[0].id}`);
        }
      } else {
        await switchProvider(
          storedProvider && storedProvider in PROVIDER_CONFIG ? storedProvider : DEFAULT_PROVIDER
        );
      }
    } catch (error) {
      console.error('Failed to remove custom provider:', error);
      alert('Failed to remove the custom provider. Please try again.');
    } finally {
      confirmingRemove = false;
    }
  }

  function validateApiKey(key: string): { valid: boolean; error?: string } {
    if (isOllama || isCustom) return { valid: true };
    if (!key || key.trim() === '') {
      return { valid: false, error: 'API key is required' };
    }
    if (!providerConfig.keyRegex.test(key.trim())) {
      return {
        valid: false,
        error: `Invalid API key format. ${providerConfig.name} keys should start with ${providerConfig.keyPrefix}`,
      };
    }
    return { valid: true };
  }

  async function saveSettings() {
    isLoading = true;
    try {
      if (!isOllama && !isCustom && apiKey && apiKey.trim() !== '') {
        const validation = validateApiKey(apiKey);
        if (!validation.valid) {
          alert(validation.error);
          isLoading = false;
          return;
        }
      }

      if (isCustom && !(await saveCustomProvider())) {
        isLoading = false;
        return;
      }

      await selectedProviderStorage.setValue(selectedProvider);

      if (selectedProvider === 'custom') {
        // Saved above with the rest of the custom entry.
      } else if (selectedProvider === 'ollama') {
        await ollamaSelectedModelStorage.setValue(selectedModel);
        await ollamaEndpointStorage.setValue(ollamaEndpoint);
      } else if (selectedProvider === 'openrouter') {
        await selectedModelStorage.setValue(selectedModel);
        await openRouterKeyStorage.setValue(apiKey.trim());
      } else {
        await groqSelectedModelStorage.setValue(selectedModel);
        await groqKeyStorage.setValue(apiKey.trim());
      }

      await customSystemPromptStorage.setValue(customSystemPrompt);
      await writingGoalsStorage.setValue({
        audience: goalAudience,
        formality: goalFormality,
        domain: goalDomain,
        intent: goalIntent,
      });

      showSavedPopup = true;
      setTimeout(() => {
        showSavedPopup = false;
      }, 2000);
    } catch (error) {
      console.error('Error saving settings:', error);
      alert('Failed to save settings. Please try again.');
    } finally {
      isLoading = false;
    }
  }

  function handleApiKeyChange(event: Event) {
    apiKey = (event.target as HTMLInputElement).value;
  }

  async function handleProviderChange(event: Event) {
    await switchProvider((event.target as HTMLSelectElement).value);
  }

  /** Accepts a built-in provider id, "custom:<id>", or "custom:new". */
  async function switchProvider(value: string) {
    const switchGen = ++providerSwitchGen;
    ollamaCheckGen += 1;
    if (connectionStatus === 'checking') connectionStatus = 'idle';
    invalidateModelFetches();
    if (value.startsWith('custom:')) {
      const id = value.slice('custom:'.length);
      selectedProvider = 'custom';
      apiKey = '';
      isApiKeyFromEnv = false;
      const entry = id === 'new' ? null : (customProviders.find((p) => p.id === id) ?? null);
      loadCustomEntry(entry);
      if (entry) await fetchModels();
      return;
    }

    const newProvider = value in PROVIDER_CONFIG ? (value as ApiProvider) : DEFAULT_PROVIDER;
    selectedProvider = newProvider;
    const config = PROVIDER_CONFIG[newProvider];

    let nextModel: string = config.defaultModel;
    let nextKey = '';
    let nextEndpoint = ollamaEndpoint;
    try {
      if (newProvider === 'ollama') {
        nextModel = (await ollamaSelectedModelStorage.getValue()) || config.defaultModel;
        nextEndpoint = (await ollamaEndpointStorage.getValue()) || 'http://localhost:11434';
      } else if (newProvider === 'openrouter') {
        nextModel = (await selectedModelStorage.getValue()) || config.defaultModel;
        nextKey = (await openRouterKeyStorage.getValue()) || '';
      } else {
        nextModel = (await groqSelectedModelStorage.getValue()) || config.defaultModel;
        nextKey = (await groqKeyStorage.getValue()) || '';
      }
    } catch {
      nextModel = config.defaultModel;
      nextKey = '';
    }

    // The user may have picked another provider while settings were being read.
    if (switchGen !== providerSwitchGen) return;
    selectedModel = nextModel;
    apiKey = nextKey;
    if (newProvider === 'ollama') {
      ollamaEndpoint = nextEndpoint;
      connectionStatus = 'idle';
    }

    isApiKeyFromEnv = false;
    if (import.meta.env.DEV && newProvider !== 'ollama') {
      if (
        newProvider === 'openrouter' &&
        apiKey &&
        apiKey === import.meta.env.VITE_OPENROUTER_API_KEY
      ) {
        isApiKeyFromEnv = true;
      } else if (newProvider === 'groq' && apiKey && apiKey === import.meta.env.VITE_GROQ_API_KEY) {
        isApiKeyFromEnv = true;
      }
    }

    allModels = getFallbackModels(newProvider);
    await fetchModels();
  }

  function applyTheme(isDark: boolean) {
    document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');
  }

  async function toggleDarkMode() {
    darkMode = !darkMode;
    await darkModeStorage.setValue(darkMode);
    applyTheme(darkMode);
  }

  async function checkOllamaConnection() {
    const checkGen = ++ollamaCheckGen;
    connectionStatus = 'checking';
    connectionError = '';
    try {
      await ollamaEndpointStorage.setValue(ollamaEndpoint);
      const response = await browser.runtime.sendMessage({ action: 'checkOllamaConnection' });
      // A newer check, an endpoint edit or a provider switch made this reply stale.
      if (checkGen !== ollamaCheckGen || selectedProvider !== 'ollama') return;
      if (response?.success) {
        connectionStatus = 'connected';
        connectionModelCount = response.modelCount;
        await fetchModels(true);
      } else {
        connectionStatus = 'error';
        connectionError = response?.error || 'Connection failed';
      }
    } catch (error: any) {
      if (checkGen !== ollamaCheckGen || selectedProvider !== 'ollama') return;
      connectionStatus = 'error';
      connectionError = error.message || 'Connection failed';
    }
  }

  function handleEndpointChange(event: Event) {
    ollamaCheckGen += 1;
    ollamaEndpoint = (event.target as HTMLInputElement).value;
    connectionStatus = 'idle';
  }

  function resetSystemPrompt() {
    customSystemPrompt = '';
  }

  function openTestPage() {
    const testUrl = browser.runtime.getURL('/test.html');
    browser.tabs.create({ url: testUrl });
  }

  async function setIconSize(next: 'small' | 'medium' | 'hidden'): Promise<void> {
    iconSize = next;
    try {
      await iconSizeStorage.setValue(next);
    } catch (error) {
      console.error('Failed to save icon size:', error);
    }
  }

  async function setAutoCheck(enabled: boolean): Promise<void> {
    autoCheckEnabled = enabled;
    try {
      await autoCheckEnabledStorage.setValue(enabled);
    } catch (error) {
      console.error('Failed to save automatic checking:', error);
    }
  }

  async function persistDisabledHosts(hosts: string[]): Promise<void> {
    disabledHosts = hosts;
    try {
      await autoCheckDisabledHostsStorage.setValue(hosts);
    } catch (error) {
      console.error('Failed to save paused sites:', error);
    }
  }

  async function toggleCurrentHost(): Promise<void> {
    if (!currentHost) return;
    if (disabledHosts.includes(currentHost)) {
      await persistDisabledHosts(disabledHosts.filter((host) => host !== currentHost));
      return;
    }
    await persistDisabledHosts([...disabledHosts, currentHost]);
  }

  async function removeHost(host: string): Promise<void> {
    await persistDisabledHosts(disabledHosts.filter((entry) => entry !== host));
  }

  async function selectTab(tab: 'translate' | 'settings'): Promise<void> {
    activeTab = tab;
    try {
      await popupTabStorage.setValue(tab);
    } catch (error) {
      console.error('Failed to save popup tab:', error);
    }
  }

  function handleTabKeydown(event: KeyboardEvent): void {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    const next =
      event.key === 'ArrowRight'
        ? activeTab === 'translate'
          ? 'settings'
          : 'translate'
        : activeTab === 'settings'
          ? 'translate'
          : 'settings';
    void selectTab(next);
    queueMicrotask(() => {
      document.getElementById(next === 'translate' ? 'tab-translate' : 'tab-settings')?.focus();
    });
  }

  function openEditor() {
    browser.tabs.create({ url: browser.runtime.getURL('/editor.html') });
  }

  onMount(async () => {
    darkMode = (await darkModeStorage.getValue()) ?? false;
    applyTheme(darkMode);

    const storedTab = await popupTabStorage.getValue();
    if (storedTab === 'settings' || storedTab === 'translate') {
      activeTab = storedTab;
    }

    autoCheckEnabled = (await autoCheckEnabledStorage.getValue()) ?? false;
    iconSize = (await iconSizeStorage.getValue()) ?? 'small';
    disabledHosts = (await autoCheckDisabledHostsStorage.getValue()) ?? [];
    try {
      const tabs = await browser.tabs.query({ active: true, currentWindow: true });
      const url = tabs[0]?.url;
      if (url) {
        const parsed = new URL(url);
        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
          currentHost = parsed.hostname;
        }
      }
    } catch (error) {
      console.error('Failed to read the current site:', error);
    }

    try {
      customProviders = parseCustomProviders(await customProvidersStorage.getValue());
      const storedProvider = await selectedProviderStorage.getValue();
      selectedProvider =
        storedProvider && storedProvider in PROVIDER_CONFIG ? storedProvider : DEFAULT_PROVIDER;
      const activeCustom = pickActiveCustomProvider(
        customProviders,
        await activeCustomProviderStorage.getValue()
      );
      if (selectedProvider === 'custom' && !activeCustom) {
        selectedProvider = DEFAULT_PROVIDER;
      }
      const config = PROVIDER_CONFIG[selectedProvider];

      if (selectedProvider === 'custom') {
        loadCustomEntry(activeCustom);
        apiKey = '';
      } else if (selectedProvider === 'ollama') {
        selectedModel = (await ollamaSelectedModelStorage.getValue()) || config.defaultModel;
        ollamaEndpoint = (await ollamaEndpointStorage.getValue()) || 'http://localhost:11434';
        apiKey = '';
      } else if (selectedProvider === 'openrouter') {
        selectedModel = (await selectedModelStorage.getValue()) || config.defaultModel;
        apiKey = (await openRouterKeyStorage.getValue()) || '';
      } else {
        selectedModel = (await groqSelectedModelStorage.getValue()) || config.defaultModel;
        apiKey = (await groqKeyStorage.getValue()) || '';
      }

      if (import.meta.env.DEV && selectedProvider !== 'ollama' && selectedProvider !== 'custom') {
        const envKey =
          selectedProvider === 'openrouter'
            ? import.meta.env.VITE_OPENROUTER_API_KEY
            : import.meta.env.VITE_GROQ_API_KEY;
        if (!apiKey && envKey) {
          apiKey = envKey;
          if (selectedProvider === 'openrouter') {
            await openRouterKeyStorage.setValue(apiKey);
          } else {
            await groqKeyStorage.setValue(apiKey);
          }
          isApiKeyFromEnv = true;
        } else if (apiKey && envKey && apiKey === envKey) {
          isApiKeyFromEnv = true;
        }
      }

      if (selectedProvider !== 'custom') allModels = getFallbackModels(selectedProvider);
      customSystemPrompt = (await customSystemPromptStorage.getValue()) || '';
      const storedGoals = parseWritingGoals(await writingGoalsStorage.getValue());
      goalAudience = storedGoals.audience;
      goalFormality = storedGoals.formality;
      goalDomain = storedGoals.domain;
      goalIntent = storedGoals.intent;
    } catch (error) {
      console.error('Error loading settings:', error);
    }

    await fetchModels();

    document.addEventListener('click', handleClickOutside);
  });

  onDestroy(() => {
    document.removeEventListener('click', handleClickOutside);
  });
</script>

<main>
  <div class="header-row">
    <div class="header-brand">
      <img src="/icon/32.png" alt="SafeTyper" class="header-logo" />
      <span class="header-title">SafeTyper</span>
      <a
        href={`https://github.com/coollabsio/safetyper/releases/tag/v${version}`}
        target="_blank"
        class="version">v{version}</a
      >
    </div>
    <div class="header-controls">
      <a
        href="https://safetyper.com/sponsorships"
        target="_blank"
        class="sponsor-link"
        aria-label="Donate"
        title="Donate"
      >
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
        >
          <path
            d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"
            stroke="#ff2d8a"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </a>
      <button
        class="theme-toggle"
        onclick={toggleDarkMode}
        aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
      >
        {#if darkMode}
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            <circle cx="12" cy="12" r="5" stroke="currentColor" stroke-width="2" />
            <path
              d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
            />
          </svg>
        {:else}
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            <path
              d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        {/if}
      </button>
    </div>
  </div>
  <div class="content">
    <section class="layer-card">
      <header
        class="layer-card-header tab-header"
        role="tablist"
        aria-label="Popup sections"
        tabindex="-1"
        onkeydown={handleTabKeydown}
      >
        <button
          type="button"
          class="tab"
          role="tab"
          id="tab-translate"
          aria-selected={activeTab === 'translate'}
          aria-controls="panel-translate"
          tabindex={activeTab === 'translate' ? 0 : -1}
          onclick={() => void selectTab('translate')}
        >
          Translate
        </button>
        <button
          type="button"
          class="tab"
          role="tab"
          id="tab-settings"
          aria-selected={activeTab === 'settings'}
          aria-controls="panel-settings"
          tabindex={activeTab === 'settings' ? 0 : -1}
          onclick={() => void selectTab('settings')}
        >
          Settings
        </button>
        <button type="button" class="editor-link" onclick={openEditor}>Open editor</button>
      </header>
      <div class="layer-card-body">
        {#if activeTab === 'translate'}
          <div id="panel-translate" role="tabpanel" aria-labelledby="tab-translate">
            <TranslatePanel onOpenSettings={() => void selectTab('settings')} />
          </div>
        {:else}
          <div id="panel-settings" class="form" role="tabpanel" aria-labelledby="tab-settings">
            <div class="field auto-check-field">
              <div class="auto-check-row">
                <div class="auto-check-copy">
                  <span id="auto-check-label">Check as you type</span>
                  <p class="help-text">
                    While this is on, text in the field you are typing is sent to the selected
                    provider after a short pause.
                  </p>
                </div>
                <button
                  type="button"
                  id="auto-check"
                  class="switch"
                  role="switch"
                  aria-labelledby="auto-check-label"
                  aria-checked={autoCheckEnabled}
                  onclick={() => void setAutoCheck(!autoCheckEnabled)}
                >
                  <span class="switch-knob"></span>
                </button>
              </div>
              {#if autoCheckEnabled}
                {#if currentHost}
                  <label class="site-pause">
                    <input
                      type="checkbox"
                      checked={disabledHosts.includes(currentHost)}
                      onchange={() => void toggleCurrentHost()}
                    />
                    <span>Pause on {currentHost}</span>
                  </label>
                {/if}
                {#if disabledHosts.length > 0}
                  <ul class="host-list">
                    {#each disabledHosts as host (host)}
                      <li>
                        <span>{host}</span>
                        <button
                          type="button"
                          class="refresh-btn"
                          onclick={() => void removeHost(host)}
                        >
                          Resume
                        </button>
                      </li>
                    {/each}
                  </ul>
                {/if}
              {/if}
            </div>

            <div class="field">
              <span id="icon-size-label">Icon size</span>
              <div class="icon-size" role="radiogroup" aria-labelledby="icon-size-label">
                {#each iconSizes as size (size)}
                  <button
                    type="button"
                    class="icon-size-option"
                    role="radio"
                    aria-checked={iconSize === size}
                    onclick={() => void setIconSize(size)}
                  >
                    {size}
                  </button>
                {/each}
              </div>
              <p class="help-text">
                Hidden keeps underlines. Alt+Shift+S opens suggestions for the field you are in.
              </p>
            </div>

            <div class="field">
              <label for="provider-select">API Provider</label>
              <select
                id="provider-select"
                class="select"
                value={providerSelectValue}
                onchange={handleProviderChange}
              >
                <option value="openrouter">OpenRouter</option>
                <option value="groq">Groq</option>
                <option value="ollama">Ollama</option>
                {#if customProviders.length > 0}
                  <optgroup label="Custom providers">
                    {#each customProviders as entry (entry.id)}
                      <option value={`custom:${entry.id}`}>{entry.name}</option>
                    {/each}
                  </optgroup>
                {/if}
                <option value="custom:new">+ Add custom provider…</option>
              </select>
            </div>

            {#if isCustom}
              <div class="custom-provider">
                {#key customId}
                  <CustomProviderFields
                    idPrefix="custom"
                    bind:name={customName}
                    bind:baseUrl={customBaseUrl}
                    bind:apiKey={customApiKey}
                    bind:headersText={customHeadersText}
                    status={customStatus}
                    statusText={customStatusText}
                    onCheck={() => fetchModels(true)}
                    onEdit={() => {
                      // URL, key or headers changed: the loaded list may belong to another server.
                      invalidateModelFetches();
                      hasFetchedCustomModels = false;
                      allModels = getFallbackModels('custom');
                      customStatus = 'idle';
                    }}
                  />
                {/key}
                {#if !customIsNew}
                  <div class="custom-remove-row">
                    <button
                      type="button"
                      class="danger-btn"
                      class:confirming={confirmingRemove}
                      onclick={() => void removeCurrentCustomProvider()}
                    >
                      {confirmingRemove ? `Remove "${customName}"? Click again` : 'Remove provider'}
                    </button>
                    {#if confirmingRemove}
                      <button
                        type="button"
                        class="refresh-btn"
                        onclick={() => (confirmingRemove = false)}
                      >
                        Cancel
                      </button>
                    {/if}
                  </div>
                {/if}
              </div>
            {/if}

            <div class="field">
              <div class="label-row">
                <label for="model-search">LLM Model</label>
                <button
                  class="refresh-btn"
                  onclick={() => fetchModels(true)}
                  disabled={isLoadingModels}
                >
                  {isLoadingModels ? '...' : 'Refresh'}
                </button>
              </div>

              <!-- svelte-ignore a11y_role_has_required_aria_props -->
              <div class="combobox" bind:this={comboboxEl} role="combobox">
                <input
                  id="model-search"
                  type="text"
                  class="combobox-input"
                  placeholder="Search models..."
                  value={isDropdownOpen ? searchQuery : selectedModelDisplay}
                  onfocus={openDropdown}
                  oninput={handleSearchInput}
                  onkeydown={handleComboKeydown}
                  bind:this={inputEl}
                />
                <button
                  class="combobox-toggle"
                  onclick={toggleDropdown}
                  tabindex="-1"
                  aria-label="Toggle model list"
                >
                  <svg
                    width="12"
                    height="12"
                    viewBox="0 0 12 12"
                    fill="none"
                    xmlns="http://www.w3.org/2000/svg"
                  >
                    <path
                      d="M3 5L6 2L9 5"
                      stroke="currentColor"
                      stroke-width="1.5"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    />
                    <path
                      d="M3 7L6 10L9 7"
                      stroke="currentColor"
                      stroke-width="1.5"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    />
                  </svg>
                </button>

                {#if isDropdownOpen}
                  <ul class="combobox-list" bind:this={listEl}>
                    {#each filteredModels as model, i (model.id)}
                      <li
                        class:highlighted={i === highlightedIndex}
                        class:selected={model.id === selectedModel}
                        onclick={() => selectModel(model)}
                        onkeydown={(e: KeyboardEvent) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            selectModel(model);
                          }
                        }}
                        role="option"
                        aria-selected={model.id === selectedModel}
                      >
                        <span class="model-name">{model.name}</span>
                        {#if showPricing}
                          <span class="model-price">{formatPrice(model)}</span>
                        {/if}
                      </li>
                    {/each}
                    {#if canUseTypedModel}
                      <li
                        class="use-typed"
                        class:highlighted={highlightedIndex === filteredModels.length}
                        onclick={useTypedModel}
                        onkeydown={(e: KeyboardEvent) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            useTypedModel();
                          }
                        }}
                        role="option"
                        aria-selected="false"
                      >
                        Use “{searchQuery.trim()}”
                      </li>
                    {:else if filteredModels.length === 0}
                      <li class="no-results">
                        {isCustom ? 'Type a model name to use it' : 'No models found'}
                      </li>
                    {/if}
                  </ul>
                {/if}
              </div>
            </div>

            {#if isOllama}
              <div class="field">
                <label for="endpoint-input">Ollama Endpoint</label>
                <input
                  id="endpoint-input"
                  type="text"
                  class="input"
                  placeholder="http://localhost:11434"
                  value={ollamaEndpoint}
                  oninput={handleEndpointChange}
                />
                <div class="connection-row">
                  <button
                    class="secondary-btn small"
                    onclick={checkOllamaConnection}
                    disabled={connectionStatus === 'checking'}
                  >
                    {connectionStatus === 'checking' ? 'Checking...' : 'Check Connection'}
                  </button>
                  {#if connectionStatus === 'connected'}
                    <span class="status-text connected">
                      Connected ({connectionModelCount}
                      {connectionModelCount === 1 ? 'model' : 'models'})
                    </span>
                  {:else if connectionStatus === 'error'}
                    <span class="status-text error">{connectionError}</span>
                  {/if}
                </div>
                <p class="help-text">Enter the URL of your Ollama instance (local or remote)</p>
              </div>
            {:else if !isCustom}
              <div class="field">
                <label for="api-key-input">{providerConfig.name} API Key</label>
                <input
                  id="api-key-input"
                  type="password"
                  class="input"
                  placeholder="Enter your {providerConfig.name} API key"
                  value={apiKey}
                  oninput={handleApiKeyChange}
                />
                <p class="help-text">
                  Get your API key from <a href={providerConfig.keysUrl} target="_blank"
                    >{providerConfig.name}</a
                  >
                </p>
                {#if isApiKeyFromEnv && import.meta.env.DEV}
                  <div class="env-indicator">API key auto-loaded from .env file</div>
                {/if}
              </div>
            {/if}

            <fieldset class="goals">
              <legend>Writing goals</legend>
              <div class="field">
                <label for="goal-audience">Audience</label>
                <select id="goal-audience" class="select" bind:value={goalAudience}>
                  {#each AUDIENCE_OPTIONS as option (option.id)}
                    <option value={option.id}>{option.label}</option>
                  {/each}
                </select>
              </div>
              <div class="field">
                <label for="goal-formality">Formality</label>
                <select id="goal-formality" class="select" bind:value={goalFormality}>
                  {#each FORMALITY_OPTIONS as option (option.id)}
                    <option value={option.id}>{option.label}</option>
                  {/each}
                </select>
              </div>
              <div class="field">
                <label for="goal-domain">Domain</label>
                <select id="goal-domain" class="select" bind:value={goalDomain}>
                  {#each DOMAIN_OPTIONS as option (option.id)}
                    <option value={option.id}>{option.label}</option>
                  {/each}
                </select>
              </div>
              <div class="field">
                <label for="goal-intent">Intent</label>
                <select id="goal-intent" class="select" bind:value={goalIntent}>
                  {#each INTENT_OPTIONS as option (option.id)}
                    <option value={option.id}>{option.label}</option>
                  {/each}
                </select>
              </div>
              <p class="help-text goals-help">
                Saved on this device and included in each check and rewrite.
              </p>
            </fieldset>

            <WritingPreferences />

            <div class="field">
              <button class="advanced-toggle" onclick={() => (showAdvanced = !showAdvanced)}>
                {showAdvanced ? '▾' : '▸'} Advanced Settings
              </button>
            </div>

            {#if showAdvanced}
              <div class="field">
                <div class="label-row">
                  <label for="system-prompt">System Prompt</label>
                  <button class="refresh-btn" onclick={resetSystemPrompt}>Reset to Default</button>
                </div>
                <textarea
                  id="system-prompt"
                  class="input textarea"
                  placeholder={DEFAULT_SYSTEM_PROMPT}
                  bind:value={customSystemPrompt}
                  rows="4"
                ></textarea>
                <p class="help-text">
                  Customize the instruction sent to the LLM. Leave empty to use the default prompt.
                </p>
              </div>
            {/if}

            <div class="field">
              <button class="primary-btn" onclick={saveSettings} disabled={isLoading}>
                {isLoading ? 'Saving...' : 'Save Settings'}
              </button>
              {#if showSavedPopup}
                <div class="save-feedback" role="status" aria-live="polite">Settings saved.</div>
              {/if}
            </div>

            {#if import.meta.env.DEV}
              <div class="field dev-section">
                <div class="dev-badge">Development Mode</div>
                <button class="secondary-btn" onclick={openTestPage}>Open Test Page</button>
              </div>
            {/if}
          </div>
        {/if}
      </div>
    </section>
  </div>
</main>

<style>
  :global(html),
  :global(body) {
    background: var(--st-bg);
  }

  main {
    width: 100%;
    padding: 0;
    position: relative;
    font-family:
      'Geist Sans',
      Inter,
      -apple-system,
      BlinkMacSystemFont,
      sans-serif;
    background: var(--st-bg);
    color: var(--st-text);
  }

  .content {
    padding: 12px;
    width: 100%;
    box-sizing: border-box;
    background: var(--st-bg);
  }

  .form {
    display: flex;
    flex-direction: column;
    gap: 16px;
    width: 100%;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 6px;
    width: 100%;
  }

  .field label {
    font-size: 13px;
    font-weight: 500;
    color: var(--st-text-secondary);
  }

  .goals {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px 12px;
    margin: 0;
    padding: 0;
    border: 0;
    min-inline-size: 0;
  }

  .goals legend {
    grid-column: 1 / -1;
    padding: 0;
    font-size: 13px;
    font-weight: 600;
    color: var(--st-text);
  }

  .goals-help {
    grid-column: 1 / -1;
  }

  .custom-provider {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 12px;
    border: 1px solid var(--st-border);
    border-radius: 8px;
  }

  .custom-remove-row {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .danger-btn {
    padding: 6px 10px;
    font-size: 12px;
    font-weight: 500;
    color: var(--st-error);
    background: transparent;
    border: 1px solid currentColor;
    border-radius: 6px;
    cursor: pointer;
  }

  .danger-btn.confirming {
    color: #fff;
    background: var(--st-error);
    border-color: var(--st-error);
  }

  .combobox-list li.use-typed {
    font-style: italic;
  }

  .label-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .textarea {
    min-height: 8rem;
    resize: vertical;
    line-height: 1.4;
  }

  /* Theme toggle */
  .theme-toggle {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0.25rem;
    font-family: inherit;
    color: var(--st-text-secondary);
    background: none;
    border: none;
    border-radius: 0.25rem;
    cursor: pointer;
    transition: color 0.15s ease;
  }

  .theme-toggle:hover {
    color: var(--st-text);
  }

  .advanced-toggle {
    background: none;
    border: none;
    color: var(--st-text-secondary);
    font-size: 0.8125rem;
    font-weight: 500;
    font-family: inherit;
    cursor: pointer;
    padding: 4px 0;
    text-align: left;
  }

  .advanced-toggle:hover {
    color: var(--st-text);
  }

  .model-name {
    font-weight: 500;
  }

  .model-price {
    font-size: 0.6875rem;
    color: var(--st-text-secondary);
  }

  /* Scrollbar for dropdown */
  .combobox-list::-webkit-scrollbar {
    width: 4px;
  }
  .combobox-list::-webkit-scrollbar-track {
    background: var(--st-bg-secondary);
  }
  .combobox-list::-webkit-scrollbar-thumb {
    background: var(--st-text-muted);
    border-radius: 2px;
  }

  .connection-row {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-top: 4px;
  }

  /* Inline form feedback */
  .save-feedback {
    margin-top: 0.25rem;
    padding: 0.5rem 0.75rem;
    border-radius: 8px;
    background: var(--st-success-surface);
    box-shadow: 0 0 0 1px var(--st-success-border);
    color: var(--st-success-text);
    font-size: 13px;
    font-weight: 500;
  }

  /* Header sits on the page canvas. No separate fill, matching Coolify's top bar. */
  .header-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: 48px;
    padding: 8px 12px;
    background: transparent;
    border: none;
    box-shadow: none;
  }

  .header-brand {
    display: flex;
    align-items: baseline;
    gap: 6px;
    min-width: 0;
  }

  .header-logo {
    width: 20px;
    height: 20px;
    flex-shrink: 0;
    align-self: center;
  }

  .header-title {
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--st-text);
    letter-spacing: -0.025em;
  }

  .header-controls {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .sponsor-link {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 1.5rem;
    height: 1.5rem;
    color: #ff2d8a;
    text-decoration: none;
    border-radius: 0.25rem;
  }

  .sponsor-link:hover {
    background: var(--st-option-hover-bg);
  }

  .version {
    font-size: 0.6875rem;
    font-weight: 500;
    line-height: 1;
    color: var(--st-text-muted);
    text-decoration: none;
    transition: color 0.15s ease;
  }

  .version:hover {
    color: var(--st-text);
  }

  /* Dev section */
  .dev-section {
    border-top: 1px solid var(--st-border);
    padding-top: 16px;
    margin-top: 4px;
  }

  .dev-badge {
    background: var(--st-brand-surface);
    color: var(--st-brand-text);
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--st-brand) 25%, transparent);
    padding: 3px 8px;
    border-radius: 999px;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.02em;
    display: inline-block;
    margin-bottom: 8px;
  }

  .env-indicator {
    background: var(--st-warning-surface);
    color: var(--st-warning-text);
    box-shadow: 0 0 0 1px var(--st-warning-border);
    padding: 8px 12px;
    border-radius: 8px;
    font-size: 12px;
    font-weight: 500;
    margin-top: 4px;
  }

  .tab-header {
    justify-content: flex-start;
    gap: 0.25rem;
    padding: 0 0.5rem;
  }

  .editor-link {
    margin-left: auto;
    padding: 0 0.5rem;
    height: 2rem;
    font-family: inherit;
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--st-brand);
    background: none;
    border: none;
    border-radius: 6px;
    cursor: pointer;
  }

  .editor-link:hover {
    text-decoration: underline;
  }

  .editor-link:focus-visible {
    outline: 1px solid var(--st-focus-ring);
    outline-offset: 2px;
  }

  .tab {
    position: relative;
    display: inline-flex;
    align-items: center;
    height: 3rem;
    padding: 0 0.75rem;
    font-family: inherit;
    font-size: 0.875rem;
    font-weight: 500;
    color: var(--st-fg-dim);
    background: transparent;
    border: none;
    cursor: pointer;
  }

  .tab:hover {
    color: var(--st-text);
  }

  .tab[aria-selected='true'] {
    color: var(--st-text);
  }

  .tab[aria-selected='true']::after {
    content: '';
    position: absolute;
    right: 0.75rem;
    bottom: 0;
    left: 0.75rem;
    height: 2px;
    border-radius: 2px 2px 0 0;
    background: var(--st-brand);
  }

  .tab:focus-visible {
    outline: 1px solid var(--st-focus-ring);
    outline-offset: -2px;
    border-radius: 6px;
  }

  .icon-size {
    display: flex;
    gap: 6px;
    margin-top: 8px;
  }

  .icon-size-option {
    flex: 1;
    height: 32px;
    border: 1px solid var(--st-btn-border);
    border-radius: 8px;
    background: var(--st-btn-bg);
    color: var(--st-text);
    font: inherit;
    font-size: 13px;
    font-weight: 600;
    text-transform: capitalize;
    cursor: pointer;
  }

  .icon-size-option[aria-checked='true'] {
    color: #fff;
    background: linear-gradient(to bottom, var(--st-primary-from), var(--st-primary-to));
    border-color: var(--st-primary-border);
  }

  .icon-size-option:focus-visible {
    outline: 1px solid var(--st-focus-ring);
    outline-offset: 2px;
  }

  .auto-check-row {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
  }

  .auto-check-copy {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }

  .auto-check-copy span {
    font-size: 13px;
    font-weight: 600;
    color: var(--st-text);
  }

  .switch {
    position: relative;
    flex-shrink: 0;
    width: 36px;
    height: 22px;
    margin-top: 2px;
    padding: 0;
    border: 1px solid var(--st-btn-border);
    border-radius: 999px;
    background: var(--st-fill, #e4e4e7);
    box-shadow: inset 0 1px 2px rgb(0 0 0 / 0.12);
    cursor: pointer;
  }

  .switch[aria-checked='true'] {
    background: linear-gradient(to bottom, var(--st-primary-from), var(--st-primary-to));
    border-color: var(--st-primary-border);
    box-shadow: 0 2px 0 var(--st-primary-depth);
  }

  .switch:focus-visible {
    outline: 1px solid var(--st-focus-ring);
    outline-offset: 2px;
  }

  .switch-knob {
    position: absolute;
    top: 2px;
    left: 2px;
    width: 16px;
    height: 16px;
    border-radius: 50%;
    background: #fff;
    box-shadow: 0 1px 2px rgb(0 0 0 / 0.28);
    transition: transform 120ms var(--st-ease-out, ease);
  }

  .switch[aria-checked='true'] .switch-knob {
    transform: translateX(14px);
  }

  .site-pause {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    color: var(--st-text-secondary);
  }

  .host-list {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .host-list li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    font-size: 12px;
    color: var(--st-text-secondary);
  }
</style>
