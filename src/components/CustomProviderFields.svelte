<script lang="ts">
  /**
   * Fields for one OpenAI-compatible custom provider.
   * Shared by the popup Settings and the onboarding wizard; the parent owns saving.
   */

  interface Props {
    idPrefix: string;
    name: string;
    baseUrl: string;
    apiKey: string;
    headersText: string;
    status: 'idle' | 'checking' | 'connected' | 'error';
    statusText: string;
    onCheck: () => void;
    onEdit?: () => void;
  }

  let {
    idPrefix,
    name = $bindable(),
    baseUrl = $bindable(),
    apiKey = $bindable(),
    headersText = $bindable(),
    status,
    statusText,
    onCheck,
    onEdit,
  }: Props = $props();

  let showHeaders = $state(false);
  let headersOpen = $derived(showHeaders || headersText.trim().length > 0);
</script>

<div class="custom-fields">
  <div class="field">
    <label for={`${idPrefix}-name`}>Name</label>
    <input
      id={`${idPrefix}-name`}
      type="text"
      class="input"
      placeholder="e.g. My API"
      maxlength="60"
      bind:value={name}
    />
  </div>
  <div class="field">
    <label for={`${idPrefix}-url`}>Base URL</label>
    <input
      id={`${idPrefix}-url`}
      type="url"
      class="input"
      placeholder="https://api.example.com/v1"
      bind:value={baseUrl}
      oninput={() => onEdit?.()}
    />
    <p class="help-text">
      Any OpenAI-compatible API. SafeTyper calls <code>/chat/completions</code> and
      <code>/models</code> under this URL.
    </p>
  </div>
  <div class="field">
    <label for={`${idPrefix}-key`}>API Key (optional)</label>
    <input
      id={`${idPrefix}-key`}
      type="password"
      class="input"
      placeholder="Leave empty if the server needs no key"
      bind:value={apiKey}
      oninput={() => onEdit?.()}
    />
    <p class="help-text">Sent as a Bearer token, only to this base URL.</p>
  </div>
  {#if headersOpen}
    <div class="field">
      <label for={`${idPrefix}-headers`}>Extra headers (optional)</label>
      <textarea
        id={`${idPrefix}-headers`}
        class="input"
        rows="3"
        spellcheck="false"
        placeholder="X-Session-Id: my-session"
        bind:value={headersText}
        oninput={() => onEdit?.()}
      ></textarea>
      <p class="help-text">
        One <code>Name: value</code> per line, sent with every request to this provider. For gateways
        that need a session or routing header.
      </p>
    </div>
  {:else}
    <button type="button" class="link-btn" onclick={() => (showHeaders = true)}>
      + Extra headers
    </button>
  {/if}
  <div class="connection-row">
    <button
      type="button"
      class="secondary-btn small"
      onclick={onCheck}
      disabled={status === 'checking' || !baseUrl.trim()}
    >
      {status === 'checking' ? 'Checking...' : 'Check Connection'}
    </button>
    {#if status === 'connected'}
      <span class="status-text connected">{statusText}</span>
    {:else if status === 'error'}
      <span class="status-text error">{statusText}</span>
    {/if}
  </div>
</div>

<style>
  .custom-fields {
    display: flex;
    flex-direction: column;
    gap: 12px;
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

  textarea.input {
    height: auto;
    min-height: 4rem;
    padding: 0.5rem 0.75rem;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 12px;
    resize: vertical;
  }

  code {
    font-size: 11px;
  }

  .link-btn {
    align-self: flex-start;
    padding: 0;
    font-size: 12px;
    font-weight: 500;
    color: var(--st-text-secondary);
    background: none;
    border: 0;
    cursor: pointer;
  }

  .link-btn:hover {
    color: var(--st-text);
  }

  .connection-row {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-top: 4px;
  }
</style>
