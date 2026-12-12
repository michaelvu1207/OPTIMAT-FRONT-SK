<script lang="ts">
  import { riderLanguage, t } from '$lib/riderLanguage';
  import type { TripSchedulePrompt, TripScheduleSelection, TripTimeKind } from '../../infra/lambda/_shared/trip-schedule';

  let { id, prompt, disabled, onSend }: {
    id: string;
    prompt: TripSchedulePrompt;
    disabled: boolean;
    onSend: (selection: TripScheduleSelection, message: string) => void;
  } = $props();

  let date = $state('');
  let hour = $state('');
  let minute = $state('');
  let kind = $state<TripTimeKind | ''>('');
  const digits = (value: number) => String(value).padStart(2, '0');
  const hours = Array.from({ length: 24 }, (_, hour) => digits(hour));
  const minutes = Array.from({ length: 60 }, (_, minute) => digits(minute));

  let timeKind = $derived(prompt.time === 'either' ? kind : prompt.time);
  const timeLabels = { arrival: 'Arrival time', pickup: 'Pickup time', return: 'Return time' };
  let timeLabel = $derived(timeKind ? timeLabels[timeKind] : 'Travel time');
  let validDate = $derived(/^\d{4}-\d{2}-\d{2}$/.test(date) && date >= '0100-01-01');
  let displayedDate = $derived(validDate ? new Intl.DateTimeFormat(`${$riderLanguage}-u-ca-gregory`, {
    dateStyle: 'full', timeZone: 'UTC',
  }).format(new Date(`${date}T00:00:00Z`)) : '');
  let hourFormat = $derived(new Intl.DateTimeFormat($riderLanguage, { hour: 'numeric', timeZone: 'UTC' }));
  let timeFormat = $derived(new Intl.DateTimeFormat($riderLanguage, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }));
  let minuteFormat = $derived(new Intl.NumberFormat($riderLanguage, { minimumIntegerDigits: 2 }));
  let complete = $derived((!prompt.date || validDate) && (!prompt.time || Boolean(timeKind && hour && minute)));

  function send() {
    if (disabled || !complete) return;
    const selection: TripScheduleSelection = {};
    const lines: string[] = [];
    if (prompt.date) {
      selection.date = date;
      lines.push(`${$t('Travel date')}: ${displayedDate}`);
    }
    if (prompt.time && timeKind) {
      selection.time = `${hour}:${minute}`;
      selection.time_kind = timeKind;
      const time = timeFormat.format(new Date(`2000-01-01T${selection.time}:00Z`));
      lines.push(`${$t(timeLabel)}: ${time}`);
    }
    onSend(selection, lines.join('\n'));
  }

  const inputClass = 'min-h-11 w-full min-w-0 rounded-md border border-border bg-background px-2 py-1 text-base text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary';
</script>

<fieldset disabled={disabled} aria-describedby={`${id}-help`} data-trip-schedule
  class="min-w-0 space-y-3 rounded-lg border border-border bg-background px-3 pb-3">
  <legend class="px-1 text-sm font-semibold">{$t('Trip schedule')}</legend>
  <p id={`${id}-help`} class="text-sm">{$t('Make a selection for each field, then send. You can also type your answer in the chat.')}</p>
  {#if prompt.date}
    <div class="space-y-1">
      <div class="flex flex-wrap items-center justify-between gap-x-2">
        <label class="text-sm font-semibold" for={`${id}-date`}>{$t('Travel date')}</label>
        {#await import('./TripCalendar.svelte') then { default: TripCalendar }}
          <TripCalendar value={validDate ? date : ''} {disabled} onSelect={(selected) => date = selected} />
        {/await}
      </div>
      <input class={inputClass} id={`${id}-date`} type="date" min="0100-01-01" max="9999-12-31" bind:value={date} required />
      <p class="text-sm" aria-live="polite" aria-atomic="true">{displayedDate}</p>
    </div>
  {/if}
  {#if prompt.time}
    {#if prompt.time === 'either'}
      <div class="space-y-1">
        <label class="block text-sm font-semibold" for={`${id}-kind`}>{$t('Time type')}</label>
        <select id={`${id}-kind`} class={inputClass} bind:value={kind} required>
          <option value="" disabled>{$t('Select')}</option>
          <option value="pickup">{$t('Pickup time')}</option>
          <option value="arrival">{$t('Arrival time')}</option>
        </select>
      </div>
    {/if}
    <fieldset class="min-w-0">
      <legend class="text-sm font-semibold">{$t(timeLabel)}</legend>
      <div class="mt-1 grid grid-cols-1 gap-2 min-[360px]:grid-cols-2">
        <div class="min-w-0 space-y-1">
          <label class="block text-sm" for={`${id}-hour`}>{$t('Hour')}</label>
          <select id={`${id}-hour`} class={inputClass} bind:value={hour} required>
            <option value="" disabled>{$t('Select')}</option>
            {#each hours as option (option)}
              <option value={option}>{hourFormat.format(new Date(`2000-01-01T${option}:00:00Z`))}</option>
            {/each}
          </select>
        </div>
        <div class="min-w-0 space-y-1">
          <label class="block text-sm" for={`${id}-minute`}>{$t('Minutes')}</label>
          <select id={`${id}-minute`} class={inputClass} bind:value={minute} required>
            <option value="" disabled>{$t('Select')}</option>
            {#each minutes as option (option)}
              <option value={option}>{minuteFormat.format(Number(option))}</option>
            {/each}
          </select>
        </div>
      </div>
    </fieldset>
  {/if}
  <button type="button" class="min-h-11 rounded-md bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
    disabled={!complete} onclick={send}>{$t('Send answers')}</button>
</fieldset>
