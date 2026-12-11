<script lang="ts">
  import { languages } from '../../infra/lambda/_shared/rider-language';
  import { riderLanguage, selectLanguage, t } from '$lib/riderLanguage';
</script>

<label class="inline-flex max-w-full items-center gap-1 text-sm">
  <span aria-hidden="true">🌐</span>
  <span class="sr-only">{$t('Language')}</span>
  <select class="min-h-11 max-w-full rounded border border-border bg-background px-2 text-foreground"
    value={$riderLanguage} onchange={(event) => selectLanguage(event.currentTarget.value)}>
    {#each Object.entries(languages) as [code, label]}
      <option value={code} lang={code} dir={code === 'fa' ? 'rtl' : 'ltr'}>{label}</option>
    {/each}
  </select>
</label>
