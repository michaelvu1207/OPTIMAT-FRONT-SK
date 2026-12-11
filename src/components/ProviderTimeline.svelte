<script lang="ts">
  import { t, riderLanguage } from '$lib/riderLanguage';
  import { providerText } from '$lib/providers/riderCopy';
  import { providerTimeline } from '$lib/providers/providerTimeline';

  export let provider: Record<string, unknown>;
  export let showApplicationLink = true;
  $: timeline = providerTimeline(provider);
</script>

{#if !timeline.fixedRoute}
  <section class="mt-3 rounded-lg border border-border bg-background p-3 text-sm text-foreground" aria-label={`Application and booking for ${provider?.provider_name || 'this provider'}`} data-provider-timeline>
    <h5 class="font-semibold">{$t("Application and booking")}</h5>
    <dl class="mt-2 space-y-2">
      <div>
        <dt class="font-medium">{$t("Application")}</dt>
        <dd>{timeline.required === true ? $t("Required before your first ride. Allow time for the provider to process your application.") : timeline.required === false ? $t("No application required.") : $t("Contact the provider to confirm whether you need to apply before your first ride.")}</dd>
      </div>
      {#if timeline.required !== false}
        <div>
          <dt class="font-medium">{$t("Application processing time")}</dt>
          <dd>{(timeline.processingTime && providerText($riderLanguage, provider, timeline.processingTime)) || $t("Contact the provider to confirm processing time.")}</dd>
        </div>
      {/if}
      <div>
        <dt class="font-medium">{$t("Booking notice")}</dt>
        <dd>{providerText($riderLanguage, provider, timeline.bookingNotice)}</dd>
        {#if timeline.regionalNotice}
          <dd class="mt-1">{$t("Regional trips:")} {providerText($riderLanguage, provider, timeline.regionalNotice)}</dd>
        {/if}
      </div>
    </dl>
    {#if timeline.required !== false}
      <p class="mt-2">{$t("Booking notice is separate from application processing. A possible eligibility match does not mean you can book a ride immediately.")}</p>
    {/if}
    {#if timeline.instructions}
      <p class="mt-2 whitespace-pre-line">{providerText($riderLanguage, provider, timeline.instructions)}</p>
    {/if}
    {#if (showApplicationLink && timeline.sourceUrl) || timeline.verifiedAt}
      <p class="mt-2 flex flex-wrap gap-x-3 gap-y-1">
        {#if showApplicationLink && timeline.sourceUrl}
          <a href={timeline.sourceUrl} target="_blank" rel="noopener noreferrer" class="font-medium text-primary underline" on:click|stopPropagation>{$t("Application information (opens in a new tab)")}</a>
        {/if}
        {#if timeline.verifiedAt}<span>{$t("Last verified:")} {timeline.verifiedAt}</span>{/if}
      </p>
    {/if}
  </section>
{/if}
