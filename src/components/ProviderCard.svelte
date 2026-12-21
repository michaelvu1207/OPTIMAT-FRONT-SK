<script>
  import { t, riderLanguage } from '$lib/riderLanguage';
  import { providerText } from '$lib/providers/riderCopy';
  import { formatEligibilityReqs, isFixedRouteProvider, membershipBillingNotice } from '$lib/providers/providerFields';
  import { guide, riderProgramName, riderRoutingDescription } from '../../infra/lambda/_shared/rider-terminology';
  import ProviderTimeline from './ProviderTimeline.svelte';

  /**
   * A provider, as a rider needs it at the moment of booking: who to call, by when, what it costs,
   * and whether their eligibility is settled.
   *
   * Rendered inline in the conversation, directly under the paragraph that names the provider, so
   * the details sit with the sentence that introduced them instead of in a separate panel the
   * rider has to cross-reference.
   */

  export let provider;
  /** True when the search confirmed the rider meets this provider's requirements. */
  export let qualified = true;
  /** Resolved trip, used for the unconfirmed-hours note. */
  export let trip = null;
  export let selected = false;
  export let onSelect = null;

  const RIDER_FACT_LABELS = {
    age: 'your age',
    disabled: 'whether you have a disability',
    ada_certified: 'the provider’s certification requirement',
    ada_paratransit_eligible: 'the provider’s certification requirement',
    veteran: 'veteran status',
    residence_city: 'where you live'
  };

  function parseMaybeJson(value) {
    if (value && typeof value === 'object') return value;
    if (typeof value !== 'string' || !value.trim()) return null;
    try {
      return JSON.parse(value);
    } catch {
      return null;
    }
  }

  function providerPhone(entry) {
    if (typeof entry?.phone === 'string' && entry.phone.trim()) return entry.phone.trim();
    const booking = parseMaybeJson(entry?.booking);
    if (!booking) return null;
    for (const candidate of [booking.phone, booking.call, booking.contact]) {
      if (typeof candidate === 'string' && candidate.trim()) return candidate.trim();
    }
    const details = [booking.details, booking.instructions].find((value) => typeof value === 'string');
    return details?.match(/(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/)?.[0] || null;
  }

  function fareText(entry) {
    const fare = parseMaybeJson(entry?.fare);
    if (!fare) return null;
    if (fare.type === 'free') return 'Free';
    const cost = typeof fare.cost === 'string' ? fare.cost.trim() : null;
    if (!cost) return null;
    return fare.payment ? `${cost} · pay by ${fare.payment}` : cost;
  }

  function eligibilityLines(entry) {
    const reqs = entry?.eligibility_reqs;
    if (!reqs) return [];
    const text = formatEligibilityReqs(reqs);
    if (!text || /^[\s]*[\[{]/.test(text)) return [];
    return text
      .split(/\.\s+|\s*·\s*/)
      .map((part) => part.trim())
      .filter((part) => part.length > 2)
      .slice(0, 3);
  }

  function missingFactsSentence(entry) {
    const facts = Array.isArray(entry?.missing_facts) ? entry.missing_facts : [];
    if (facts.length === 0) return 'whether you may qualify for this service.';
    return `whether you may qualify — it turns on ${facts.map((fact) => RIDER_FACT_LABELS[fact] || fact).join(' and ')}.`;
  }

  function typeIcon(type) {
    const value = String(type || '').toLowerCase();
    if (value.includes('para') || value.includes('ada')) return '♿';
    if (value.includes('fix')) return '🚌';
    if (value.includes('dial') || value.includes('demand')) return '📞';
    return '🚐';
  }

  function normalizeWebsite(value) {
    if (typeof value !== 'string' || !value.trim()) return null;
    const website = value.trim();
    if (/^https?:\/\//i.test(website)) return website;
    if (/^[a-z0-9.-]+\.[a-z]{2,}(?:\/.*)?$/i.test(website)) return `https://${website}`;
    return null;
  }

  /**
   * The search marks this per provider, but stored snapshots (replayed examples) predate the flag,
   * so fall back to whether hours are present at all rather than warning about hours we have.
   */
  function serviceHoursKnown(entry) {
    if (entry?.service_hours_known !== undefined) return Boolean(entry.service_hours_known);
    const hours = parseMaybeJson(entry?.service_hours);
    return Array.isArray(hours?.hours) ? hours.hours.length > 0 : Boolean(hours);
  }

  $: name = riderProgramName(provider?.provider_name || '');
  $: phone = providerPhone(provider);
  $: fare = fareText(provider);
  $: website = normalizeWebsite(provider?.website);
  $: requirements = eligibilityLines(provider);
  $: hoursKnown = serviceHoursKnown(provider);
  $: fixedRoute = isFixedRouteProvider(provider);
</script>

<article
  class="my-2 rounded-lg border p-3 text-start transition {
    qualified
      ? (selected ? 'border-primary bg-primary/5 ring-1 ring-primary/40' : 'border-border/70 bg-background/80 hover:border-border')
      : (selected ? 'border-amber-500 bg-amber-50 ring-1 ring-amber-400/40 dark:bg-amber-950/30' : 'border-amber-200 bg-amber-50/50 dark:border-amber-900 dark:bg-amber-950/20')
  }"
  data-provider-kind={qualified ? 'callable' : 'verification-required'}
  data-provider-name={provider?.provider_name}
>
  <div class="flex items-start justify-between gap-3">
    <div class="flex min-w-0 items-center gap-2">
      <span class="shrink-0 text-base">{typeIcon(provider?.provider_type)}</span>
      <div class="min-w-0">
        <div class="break-words text-sm font-semibold text-foreground"><bdi>{name}</bdi></div>
        {#if name === guide.oneSeat.label}<p class="text-sm">{$t("A direct trip with no transfers.")}</p>{/if}
        {#if provider?.routing_type}
          <div class="text-sm text-foreground">{$t(riderRoutingDescription(provider.routing_type))}</div>
        {/if}
      </div>
    </div>
    {#if !fixedRoute && qualified}
      <span class="max-w-[55%] rounded-full bg-emerald-100 px-2 py-0.5 text-sm font-medium text-emerald-800">{$t("You may qualify")}</span>
    {:else if !fixedRoute}
      <span class="max-w-[55%] rounded-full bg-amber-100 px-2 py-0.5 text-sm font-medium text-amber-800">{$t("Confirm eligibility")}</span>
    {/if}
  </div>

  {#if typeof provider?.service_area_explanation === 'string' && provider.service_area_explanation.trim()}
    <p class="mt-2 text-sm leading-relaxed text-foreground" data-service-area-explanation>{providerText($riderLanguage, provider, provider.service_area_explanation)}</p>
  {/if}

  <!-- The number is the point of the card, so it is the largest thing on it. -->
  <div class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
    {#if phone}
      <a
        href="tel:{phone.replace(/[^\d+]/g, '')}"
        aria-label={$riderLanguage === 'en' ? `Call ${name} at ${phone}` : `${$t('Call')} ${name} ${phone}`}
        class="text-base font-semibold text-primary hover:underline"
        on:click|stopPropagation
      >
        📞 <bdi dir="ltr">{phone}</bdi>
      </a>
    {:else}
      <span class="text-sm text-foreground">{$t("No phone number on file — see their website")}</span>
    {/if}
    {#if fare}
      <span class="text-sm text-foreground">{providerText($riderLanguage, provider, fare)}</span>
    {/if}
  </div>

  {#if membershipBillingNotice(provider?.fare)}
    <p class="mt-2 text-sm text-foreground" data-membership-notice>{$t(membershipBillingNotice(provider.fare))}</p>
  {/if}
  <ProviderTimeline {provider} />
  {#if !fixedRoute}<p class="mt-2 text-sm text-foreground">{$t("Contact the provider to confirm ride availability, especially for same-day trips.")}</p>{/if}

  {#if !fixedRoute && !qualified}
    <div class="mt-2 rounded-md border border-amber-200 bg-amber-50 px-2 py-1.5 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
      <span class="font-semibold">{$t("Ask when you call:")}</span> {$riderLanguage === 'en' ? missingFactsSentence(provider) : $t('Confirm eligibility')}
      {#if requirements.length > 0}
        <div class="mt-1 text-amber-800 dark:text-amber-300">{providerText($riderLanguage, provider, requirements.join(' · '))}</div>
      {/if}
    </div>
  {/if}

  {#if !hoursKnown}
    <div class="mt-1.5 text-sm text-foreground">
      {$t("Operating hours aren't on file")}{ $riderLanguage !== 'en' ? ` · ${$t('Check with the provider')} ${trip?.time || ''}` : trip?.time ? ` — confirm ${trip.time} works` : ' — confirm your time'}.
    </div>
  {/if}

  <div class="mt-2 flex flex-wrap items-center gap-3 text-sm">
    {#if onSelect}
      <button
        type="button"
        class="rounded-md bg-muted px-2 py-1 font-medium text-foreground transition hover:bg-muted/70"
        aria-label={$riderLanguage !== 'en' ? `${$t(selected ? 'Hide area' : 'Show service area')} · ${name}` : `${selected ? 'Hide' : 'Show'} service area for ${name}`}
        aria-pressed={selected}
        on:click|stopPropagation={() => onSelect(provider)}
      >
        {selected ? $t("Hide area") : $t("Show service area")}
      </button>
    {/if}
    {#if website}
      <a
        href={website}
        aria-label={`${$t('Website')} · ${name} ${$t('(opens in a new tab)')}`}
        target="_blank"
        rel="noopener noreferrer"
        class="text-primary hover:underline"
        on:click|stopPropagation
      >
        {$t("Website")}
      </a>
    {/if}
  </div>
</article>
