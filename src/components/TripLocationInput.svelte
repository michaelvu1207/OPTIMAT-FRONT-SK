<script lang="ts">
  import { riderLanguage, t } from '$lib/riderLanguage';
  import { onDestroy } from 'svelte';
  import { getAddressSuggestions, getSuggestedAddress } from '$lib/api';

  export let id: string;
  export let label: string;
  export let value = '';
  export let missingMessage: string;
  export let resolving = false;

  type Suggestion = Awaited<ReturnType<typeof getAddressSuggestions>>[number];

  let input: HTMLInputElement;
  let options: Suggestion[] = [];
  let highlighted = -1;
  let status = '';
  let timer: ReturnType<typeof setTimeout> | undefined;
  let activeRequest: AbortController | undefined;
  let selectionRequest: AbortController | undefined;

  $: listId = `${id}-suggestions`;
  $: expanded = options.length > 0;

  function closeSuggestions(clearStatus = true) {
    clearTimeout(timer);
    timer = undefined;
    const hadSuggestions = options.length > 0 || Boolean(activeRequest);
    activeRequest?.abort();
    activeRequest = undefined;
    options = [];
    highlighted = -1;
    if ((clearStatus || hadSuggestions) && !resolving) status = '';
  }

  function cancelSelection() {
    selectionRequest?.abort();
    selectionRequest = undefined;
    resolving = false;
  }

  async function loadSuggestions(query: string) {
    const request = new AbortController();
    activeRequest = request;
    status = 'Looking for address suggestions.';
    try {
      const results = await getAddressSuggestions(query, request.signal);
      if (activeRequest !== request) return;
      options = results;
      status = results.length
        ? `${results.length} address ${results.length === 1 ? 'suggestion' : 'suggestions'} available.`
        : 'No suggestions found. You can keep typing or use what you entered.';
    } catch {
      if (activeRequest === request) {
        status = 'Address suggestions are unavailable. You can still enter a location.';
      }
    } finally {
      if (activeRequest === request) activeRequest = undefined;
    }
  }

  function scheduleSuggestions(event: Event) {
    cancelSelection();
    closeSuggestions();
    const query = input.value.trim();
    if ((event instanceof InputEvent && event.isComposing) || query.length < 3 || query.length > 200) return;
    timer = setTimeout(() => {
      timer = undefined;
      loadSuggestions(query);
    }, 350);
  }

  async function choose(suggestion: Suggestion) {
    closeSuggestions();
    cancelSelection();
    const request = new AbortController();
    selectionRequest = request;
    resolving = true;
    status = 'Filling in the selected address.';
    try {
      const { name, address } = await getSuggestedAddress(suggestion.placeId, request.signal);
      if (selectionRequest !== request) return;
      value = address.toLowerCase().includes(name.toLowerCase()) ? address : `${name}, ${address}`;
      status = 'Address filled in. You can edit it before sending.';
    } catch {
      if (selectionRequest === request) {
        status = 'Could not load that address. You can still type the location.';
      }
    } finally {
      if (selectionRequest === request) selectionRequest = undefined;
      if (!selectionRequest) resolving = false;
    }
  }

  function handleKeydown(event: KeyboardEvent) {
    if (event.isComposing) return;
    if (event.key === 'Enter' && resolving) event.preventDefault();
    if (event.key === 'Escape' && resolving) cancelSelection();
    if (event.key === 'Escape' && (expanded || timer || activeRequest || status)) {
      event.preventDefault();
      closeSuggestions();
      return;
    }
    if (!expanded) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      highlighted = event.key === 'ArrowDown'
        ? (highlighted + 1) % options.length
        : (highlighted <= 0 ? options.length - 1 : highlighted - 1);
      document.getElementById(`${listId}-${highlighted}`)?.scrollIntoView({ block: 'nearest' });
    } else if (event.key === 'Enter' && highlighted >= 0) {
      event.preventDefault();
      choose(options[highlighted]);
    }
  }

  onDestroy(() => {
    cancelSelection();
    closeSuggestions();
  });
</script>

<label for={id} class="text-sm font-semibold">{label}</label>
<input
  {id}
  bind:this={input}
  bind:value
  dir="auto"
  maxlength="500"
  required
  autocomplete="off"
  role="combobox"
  aria-autocomplete="list"
  aria-expanded={expanded}
  aria-controls={expanded ? listId : undefined}
  aria-activedescendant={highlighted >= 0 ? `${listId}-${highlighted}` : undefined}
  aria-describedby={`trip-location-help ${id}-hint`}
  class="min-h-11 w-full rounded border border-border bg-background px-3 text-base"
  oninput={scheduleSuggestions}
  oncompositionend={scheduleSuggestions}
  onkeydown={handleKeydown}
  onblur={() => closeSuggestions(false)}
/>
{#if expanded}
  <ul id={listId} role="listbox" aria-label={$riderLanguage === 'en' ? `${label} suggestions` : label} class="grid overflow-hidden rounded border border-border">
    {#each options as suggestion, index (`${suggestion.name}|${suggestion.address}`)}
      <!-- svelte-ignore a11y_click_events_have_key_events (The combobox input handles keyboard selection.) -->
      <li
        id={`${listId}-${index}`}
        role="option"
        aria-selected={highlighted === index}
        class="flex min-h-11 cursor-pointer flex-col justify-center break-words border-b border-border px-3 py-2 text-sm last:border-b-0 hover:bg-muted aria-selected:bg-muted"
        onmousedown={(event) => event.preventDefault()}
        onclick={() => choose(suggestion)}
      >
        {#if suggestion.name !== suggestion.address}<span class="font-medium"><bdi>{suggestion.name}</bdi></span>{/if}
        <span><bdi>{suggestion.address}</bdi></span>
      </li>
    {/each}
  </ul>
{/if}
<p id={`${id}-hint`} class="text-sm" role="status">{status && $riderLanguage !== 'en' && /^\d+ address /.test(status) ? $t('Address suggestions: {value}').replace('{value}', status.split(' ')[0]) : $t(status) || (value.trim() ? '' : missingMessage)}</p>
