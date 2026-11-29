<script lang="ts">
  import type { DemandComparison } from '$lib/operationsApi';
  export let analysis: DemandComparison;
  const fmt = (n: number) => (Math.round(n) || 0).toLocaleString('en-US');
  $: ranked = [...analysis.cities].sort((a,b) => Math.abs(b.origins-b.destinations)-Math.abs(a.origins-a.destinations)).slice(0,8);
</script>

<section aria-label="Origin and destination comparison">
  <h2>Origins and destinations · Monthly average</h2>
  <p>Origins: <strong>{fmt(analysis.origins)}</strong> · Destinations: <strong>{fmt(analysis.destinations)}</strong> · Net: <strong>{fmt(analysis.origins-analysis.destinations)}</strong> endpoints/month</p>
  <p>These are trip departure and arrival locations, not inferred homes and activities. Return trips can reverse their roles. Similar long-term totals do not imply identical locations.</p>
  <table><caption>Largest city differences · Includes city-mapped endpoints outside heatmap coverage</caption><thead><tr><th>City</th><th>Origins/month</th><th>Destinations/month</th><th>Net/month</th></tr></thead><tbody>{#each ranked as city}<tr><td>{city.city}</td><td>{fmt(city.origins)}</td><td>{fmt(city.destinations)}</td><td>{fmt(city.origins-city.destinations)}</td></tr>{/each}</tbody></table>
  <details><summary>Reporting periods and data checks</summary>
    <p>Each provider is averaged separately, then added. Full calendar months count as one month; partial months use covered days divided by days in that month. Date filters intersect the imported reporting periods. Status and hour filters change the numerator, not the reporting duration. Days without records within coverage remain included.</p>
    <p>Coverage comes from imported date ranges. Missing submissions within those ranges cannot be distinguished from days with no activity. Combined averages describe different observed periods, not necessarily the same calendar month.</p>
    {#each analysis.coverage as c}<p><strong>{c.provider_name}</strong>: {c.date_from}–{c.date_to} · {c.days} covered days · {c.months.toLocaleString('en-US', {maximumFractionDigits:2})} month equivalents</p>{/each}
    <p>Raw origins: {fmt(analysis.origin_total)}; geocoded: {fmt(analysis.origin_geocoded)}. Raw destinations: {fmt(analysis.destination_total)}; geocoded: {fmt(analysis.destination_geocoded)}. Heatmap privacy thresholds are applied independently to each provider and direction before averaging.</p>
    <p>{analysis.cells.filter(c => c.comparable).length} cells support the difference view; {analysis.cells.filter(c => !c.comparable).length} published cells lack comparable data on both sides. Fully withheld cells are not listed. City averages are exact; spatial averages use rounded counts.</p>
  </details>
</section>

<style>
  section { background:white; border:1px solid #dbe3ef; border-radius:10px; padding:16px; margin:16px 0; overflow:auto; }
  h2 { font-size:15px; margin:0 0 12px; } p,table,summary { font-size:12px; line-height:1.6; } p { color:#475569; }
  table { width:100%; border-collapse:collapse; } caption { text-align:left; color:#64748b; margin:8px 0; } th,td { text-align:right; padding:7px; border-bottom:1px solid #e2e8f0; } th:first-child,td:first-child { text-align:left; }
  details { margin-top:12px; } summary { cursor:pointer; }
</style>
