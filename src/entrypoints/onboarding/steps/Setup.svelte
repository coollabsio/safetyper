<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import { storage } from '#imports';
  import { browser } from 'wxt/browser';
  import type { ApiProvider, OpenRouterModel } from '../../../lib/content/types';
  import { PROVIDER_CONFIG, DEFAULT_PROVIDER } from '../../../lib/content/config';
  import CustomProviderFields from '../../../components/CustomProviderFields.svelte';
  import {
    formatHeaderLines,
    newCustomProviderId,
    normalizeBaseUrl,
    parseCustomProviders,
    parseHeaderLines,
    pickActiveCustomProvider,
    upsertCustomProvider,
    validateBaseUrl,
    validateCustomApiKey,
    validateCustomProvider,
    type CustomProvider,
  } from '../../../lib/ai/custom-providers';

  interface Props {
    onNext: () => void;
    onBack: () => void;
    onSkip: () => Promise<void>;
  }

  let { onNext, onBack, onSkip }: Props = $props();

  // Storage items (same pattern as popup)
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
  const hasCompletedOnboardingStorage = storage.defineItem<boolean>(
    'local:hasCompletedOnboarding',
    { fallback: false }
  );

  // Fallback models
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
  let ollamaEndpoint = $state('http://localhost:11434');
  let isSaving = $state(false);
  let connectionStatus: 'idle' | 'checking' | 'connected' | 'error' = $state('idle');
  let connectionError = $state('');
  let connectionModelCount = $state(0);

  // Custom OpenAI-compatible provider. Onboarding edits the active entry or adds one.
  let customId = $state('');
  let customName = $state('');
  let customBaseUrl = $state('');
  let customApiKey = $state('');
  let customHeadersText = $state('');
  let customStatus: 'idle' | 'checking' | 'connected' | 'error' = $state('idle');
  let customStatusText = $state('');

  // Model combobox state
  let allModels: OpenRouterModel[] = $state(OPENROUTER_FALLBACK_MODELS);
  let isLoadingModels = $state(false);
  let searchQuery = $state('');
  let isDropdownOpen = $state(false);
  let highlightedIndex = $state(-1);
  let comboboxEl: HTMLDivElement | undefined = $state();
  let listEl: HTMLUListElement | undefined = $state();
  let inputEl: HTMLInputElement | undefined = $state();

  let providerConfig = $derived(PROVIDER_CONFIG[selectedProvider]);
  let isOllama = $derived(selectedProvider === 'ollama');
  let isCustom = $derived(selectedProvider === 'custom');
  let canUseTypedModel = $derived(
    isCustom && searchQuery.trim().length > 0 && !allModels.some((m) => m.id === searchQuery.trim())
  );
  let filteredModels = $derived(
    allModels.filter((m) => {
      const q = searchQuery.trim().toLowerCase();
      if (!q) return true;
      return m.name.toLowerCase().includes(q) || m.id.toLowerCase().includes(q);
    })
  );
  let selectedModelDisplay = $derived(
    allModels.find((m) => m.id === selectedModel)?.name || selectedModel
  );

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
    if (!baseUrl) return;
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
      if (!response?.success) throw new Error(response?.error || 'Could not load models');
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
    customId = entry?.id ?? newCustomProviderId();
    customName = entry?.name ?? '';
    customBaseUrl = entry?.baseUrl ?? '';
    customApiKey = entry?.apiKey ?? '';
    customHeadersText = formatHeaderLines(entry?.headers);
    selectedModel = entry?.model ?? '';
    customStatus = 'idle';
    customStatusText = '';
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
    const existing = parseCustomProviders(await customProvidersStorage.getValue());
    await customProvidersStorage.setValue(
      upsertCustomProvider(existing, {
        id: customId,
        name: customName,
        baseUrl: customBaseUrl,
        apiKey: customApiKey,
        model: selectedModel,
        headers: parsedHeaders.headers,
      })
    );
    await activeCustomProviderStorage.setValue(customId);
    return true;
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

  async function handleProviderChange(event: Event) {
    const newProvider = (event.target as HTMLSelectElement).value as ApiProvider;
    selectedProvider = newProvider;
    const config = PROVIDER_CONFIG[newProvider];

    const switchGen = ++providerSwitchGen;
    ollamaCheckGen += 1;
    if (connectionStatus === 'checking') connectionStatus = 'idle';
    invalidateModelFetches();
    if (newProvider === 'custom') {
      apiKey = '';
      const stored = parseCustomProviders(await customProvidersStorage.getValue());
      const active = pickActiveCustomProvider(stored, await activeCustomProviderStorage.getValue());
      if (switchGen !== providerSwitchGen) return;
      loadCustomEntry(active);
      if (active) await fetchModels();
      return;
    }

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

    allModels = getFallbackModels(newProvider);
    await fetchModels();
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

  async function saveAndContinue() {
    isSaving = true;
    try {
      if (!isOllama && !isCustom && apiKey && apiKey.trim() !== '') {
        const validation = validateApiKey(apiKey);
        if (!validation.valid) {
          alert(validation.error);
          isSaving = false;
          return;
        }
      }

      if (isCustom && !(await saveCustomProvider())) {
        isSaving = false;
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

      await hasCompletedOnboardingStorage.setValue(true);
      onNext();
    } catch (error) {
      console.error('Error saving settings:', error);
      alert('Failed to save settings. Please try again.');
    } finally {
      isSaving = false;
    }
  }

  onMount(async () => {
    try {
      const storedProvider = await selectedProviderStorage.getValue();
      selectedProvider =
        storedProvider && storedProvider in PROVIDER_CONFIG ? storedProvider : DEFAULT_PROVIDER;
      const config = PROVIDER_CONFIG[selectedProvider];

      if (selectedProvider === 'custom') {
        const stored = parseCustomProviders(await customProvidersStorage.getValue());
        loadCustomEntry(
          pickActiveCustomProvider(stored, await activeCustomProviderStorage.getValue())
        );
      } else if (selectedProvider === 'ollama') {
        selectedModel = (await ollamaSelectedModelStorage.getValue()) || config.defaultModel;
        ollamaEndpoint = (await ollamaEndpointStorage.getValue()) || 'http://localhost:11434';
      } else if (selectedProvider === 'openrouter') {
        selectedModel = (await selectedModelStorage.getValue()) || config.defaultModel;
        apiKey = (await openRouterKeyStorage.getValue()) || '';
      } else {
        selectedModel = (await groqSelectedModelStorage.getValue()) || config.defaultModel;
        apiKey = (await groqKeyStorage.getValue()) || '';
      }

      if (selectedProvider !== 'custom') allModels = getFallbackModels(selectedProvider);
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

<div class="setup">
  <section class="layer-card">
    <header class="layer-card-header">
      <div>
        <h2>Configure your provider</h2>
        <p>Choose an AI provider and enter your credentials to get started.</p>
      </div>
    </header>
    <div class="layer-card-body">
      <div class="form">
        <div class="field">
          <label for="provider-select">API Provider</label>
          <select
            id="provider-select"
            class="select"
            value={selectedProvider}
            onchange={handleProviderChange}
          >
            <option value="openrouter">OpenRouter</option>
            <option value="groq">Groq</option>
            <option value="ollama">Ollama (Local)</option>
            <option value="custom">Custom (OpenAI-compatible)</option>
          </select>
          {#if isCustom}
            <p class="help-text">You can add more custom providers later in Settings.</p>
          {/if}
        </div>

        {#if isCustom}
          <CustomProviderFields
            idPrefix="onboarding-custom"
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
        {/if}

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
              oninput={(e: Event) => {
                apiKey = (e.target as HTMLInputElement).value;
              }}
            />
            <p class="help-text">
              Get your API key from <a href={providerConfig.keysUrl} target="_blank"
                >{providerConfig.name}</a
              >
            </p>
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
      </div>
    </div>
  </section>

  <div class="actions">
    <button class="primary-btn" onclick={saveAndContinue} disabled={isSaving}>
      {isSaving ? 'Saving...' : 'Save & Continue'}
    </button>
    <div class="secondary-actions">
      <button class="text-btn" onclick={onBack}>Back</button>
      <button class="text-btn" onclick={onSkip}>Skip</button>
    </div>
  </div>
</div>

<style>
  .setup {
    max-width: 480px;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    gap: 24px;
  }

  .form {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .field label {
    font-size: 13px;
    font-weight: 500;
    color: var(--st-text-secondary);
  }

  .label-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }

  .connection-row {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-top: 4px;
  }

  .actions {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
  }

  .secondary-actions {
    display: flex;
    gap: 16px;
  }

  .actions .primary-btn {
    height: 2.5rem;
  }
</style>
