<script lang="ts">
  import OperationsHeatMap from './OperationsHeatMap.svelte';
  import type { OperationsResult } from '$lib/operationsApi';
  export let analysis: NonNullable<OperationsResult['home_activity']>;
  export let spatial: NonNullable<OperationsResult['spatial_analysis']>;
  const count = (n: number) => Math.round(n).toLocaleString('en-US');
  let view: {lat: number; lng: number; zoom: number} | undefined;
  $: points = analysis.cities.map(p => ({...p,count:p.origin_total+p.destination_total}));
</script>

<section class="role-maps" aria-label="Inferred home and activity locations">
  <h2>Home and activity locations · Monthly average</h2>
  <p>Local review: inferred locations, not confirmed home addresses. Each classified source record contributes one home and one activity location in a full-day view. A two-record return journey contributes twice to each map. Counts are not unique people or outings.</p>
  <div class="coverage">
    <strong>{count(analysis.quality.classified)} / {count(analysis.quality.records)} records classified</strong>
    <span>{count(analysis.quality.profile_classified ?? analysis.quality.classified)} inferred from repeated trips</span>
    <span>{count(analysis.quality.morning_assumed ?? 0)} assigned by the morning assumption</span>
    <span>{count(analysis.quality.no_home_evidence)} without sufficient home evidence</span>
    <span>{count(analysis.quality.unresolved_endpoints)} with unresolved endpoint roles</span>
  </div>
  <details><summary>Classification rules and coverage</summary>
    <p>A candidate home must be the first departure and final arrival address on at least three separate days with a valid two-record return journey starting from 05:00 to 12:00. It must account for at least 80% of these days for the same anonymous client within the same source import. Addresses and ZIP codes must match exactly after whitespace and case normalization. This is an inference, not proof of residence.</p>
    <p>Other records, including single-record days, use the repeat-trip profile when exactly one endpoint matches that inferred home and the other has a different address key. Tri Delta and Mobility Matters lack client identifiers and are excluded from this inference. For remaining records with two distinct street addresses, actual departures from 05:00 up to but excluding 12:00 are assumed to start at home and end at an activity location. This assumption can include Tri Delta records. Mobility Matters lacks the departure times and street addresses needed for it.</p>
    <p>Evidence uses the selected date range before status and hour filtering. Changing dates may change inferred homes. Hour filters apply to the actual time at each endpoint. Missing coordinates and privacy suppression further reduce map coverage.</p>
    <p>Located before suppression: {count(analysis.origin_geocoded)} home contributions and {count(analysis.destination_geocoded)} activity contributions. City numbers may include locations outside the heat layer. Both maps share the same intensity scale and synchronized view.</p>
    <p>Monthly denominators: {analysis.coverage.map(c => `${c.provider_name}: ${c.months.toFixed(2)} months`).join('; ')}.</p>
  </details>
  {#if analysis.quality.classified === 0}
    <p role="status">No records in this selection have sufficient evidence to distinguish home from activity locations. Select All trip endpoints to view the available original trip locations. This is a classification gap, not zero demand.</p>
  {:else}<div class="maps">
    <article><h3>Origins · Inferred home locations</h3><p>{count(analysis.origins)} record contributions/month</p><div class="map"><OperationsHeatMap analysis={spatial} comparison={analysis} {points} mode="origins" role="home" {view} onview={v => view=v} /></div></article>
    <article><h3>Destinations · Inferred activity locations</h3><p>{count(analysis.destinations)} record contributions/month</p><div class="map"><OperationsHeatMap analysis={spatial} comparison={analysis} {points} mode="destinations" role="activity" {view} onview={v => view=v} /></div></article>
  </div>{/if}
</section>

<style>
  .role-maps {padding:20px;background:white;color:#334155;border:1px solid #dbe3ef;border-radius:12px;}
  h2 {font-size:20px;font-weight:650;} h3 {font-size:16px;font-weight:600;}
  p {font-size:13px;line-height:1.6;margin:8px 0;}
  .coverage {display:flex;flex-wrap:wrap;gap:10px;margin:12px 0;font-size:13px;}
  .coverage span {background:#f1f5f9;padding:3px 8px;border-radius:4px;}
  details {font-size:13px;margin-bottom:16px;} summary {cursor:pointer;}
  .maps {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;}
  .map {height:500px;overflow:hidden;border-radius:8px;}
  @media(max-width:1400px){.maps{grid-template-columns:1fr;}}
</style>
