<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import PageShell from '$lib/components/PageShell.svelte';
  import OperationsDemandMap from '../components/OperationsDemandMap.svelte';
  import OperationsHeatMap from '../components/OperationsHeatMap.svelte';
  import HomeActivityHeatMaps from '../components/HomeActivityHeatMaps.svelte';
  import DemandComparison from '../components/DemandComparison.svelte';
  import PairedTripAnalysis from '../components/PairedTripAnalysis.svelte';
  import RecordActivityCharts from '../components/RecordActivityCharts.svelte';
  import { providerPortalNavItems } from '$lib/providerPortalNav';
  import { getOperations, getOperationCharts, getOperationRecords, getHomeActivity, type HomeActivityResult, type OperationsResult, type OperationsMode, type OperationsFilters } from '$lib/operationsApi';

  export let review = false;

  let data: OperationsResult | null = null;
  let providerOptions: OperationsResult['imports'] = [];
  let statusOptions: string[] = [];
  let homeData: HomeActivityResult | null = null;
  let loading = true;
  let loadingCharts = false;
  let loadingPage = false;
  let chartError = '';
  let error = '';
  let filterError = '';
  let provider = '';
  let dateFrom = '';
  let dateTo = '';
  let status = '';
  let hourFrom = '0';
  let hourTo = '24';
  let mode: OperationsMode = 'combined';
  let offset = 0;
  let applied: OperationsFilters = { mode: 'combined', hour_from: '0', hour_to: '24' };
  let controller: AbortController | null = null;
  let requestId = 0;
  let filterTimer: ReturnType<typeof setTimeout> | undefined;
  let focusedCity = '';
  let locationView: 'endpoints' | 'paired' | 'home' = review ? 'home' : 'endpoints';
  let mapStyle: 'heat' | 'counts' = 'heat';
  const count = (value: number) => value.toLocaleString('en-US');
  const clock = (value: string | null) => value?.slice(0, 5) ?? 'Unknown time';
  const modes: { value: OperationsMode; label: string }[] = [
    { value: 'combined', label: 'Both' }, { value: 'origins', label: 'Origins' }, { value: 'destinations', label: 'Destinations' }
  ];

  onMount(() => {
    void load();
  });
  onDestroy(() => { clearTimeout(filterTimer); requestId += 1; controller?.abort(); });

  async function load() {
    controller?.abort();
    controller = new AbortController();
    const current = ++requestId;
    loading = true;
    error = '';
    data = null;
    homeData = null;
    loadingCharts = false;
    loadingPage = false;
    chartError = '';
    focusedCity = '';
    const signal = controller.signal;
    if (review) {
      const result = await getHomeActivity(applied, signal);
      if (current !== requestId) return;
      homeData = result.data;
      error = result.error?.message ?? '';
    } else {
      const result = await getOperations({ ...applied, offset: String(offset) }, signal);
      if (current !== requestId) return;
      data = result.data;
      error = result.error?.message ?? '';
      if (data && !data.record_analysis) void loadCharts(current, signal);
    }
    loading = false;
    const result = homeData ?? data;
    if (result) {
      if (!applied.provider_id) providerOptions = result.imports;
      statusOptions = result.statuses;
    } else if (!error) error = 'The server returned no operational data.';
  }

  // Do not combine asynchronously loaded panels from two different published imports.
  function sameImports(ids: string[]) {
    return data && Array.isArray(ids) && data.imports.length === ids.length && data.imports.every(item => ids.includes(item.id));
  }

  async function loadCharts(current: number, signal: AbortSignal) {
    chartError = '';
    loadingCharts = true;
    const result = await getOperationCharts(applied, signal);
    if (current !== requestId) return;
    loadingCharts = false;
    if (result.error || !result.data || !data) {
      chartError = result.error?.message ?? 'Charts could not be loaded.';
    } else if (!sameImports(result.data.import_ids)) {
      chartError = 'The published data changed. Refresh to load the updated dashboard.';
    } else {
      data = { ...data, record_analysis: result.data.record_analysis, paired_analysis: result.data.paired_analysis };
    }
  }

  function applyFilters() {
    clearTimeout(filterTimer);
    filterError = '';
    if (dateFrom && dateTo && dateFrom > dateTo) {
      filterError = 'Start date must not follow end date.';
      return;
    }
    if (Number(hourFrom) >= Number(hourTo)) {
      filterError = 'End hour must follow start hour. Use two selections for an overnight window.';
      return;
    }
    offset = 0;
    applied = { provider_id: provider, date_from: dateFrom, date_to: dateTo, status,
      hour_from: hourFrom, hour_to: hourTo, mode };
    void load();
  }

  function autoFilter(event: Event) {
    const target = event.target as HTMLInputElement | HTMLSelectElement;
    if (!target.hasAttribute('data-auto-filter')) return;
    clearTimeout(filterTimer);
    if (target.dataset.autoFilter === 'provider') {
      status = '';
      statusOptions = [];
    }
    // The form receives bubbling events after each control updates its binding.
    if (target.type === 'date') filterTimer = setTimeout(applyFilters, 300);
    else applyFilters();
  }

  function setMode(value: OperationsMode) {
    mode = value;
    applyFilters();
  }

  async function changePage(direction: number) {
    if (!data || !controller || loadingPage) return;
    const current = requestId;
    const next = Math.max(0, offset + direction * 50);
    loadingPage = true;
    error = '';
    const result = await getOperationRecords({ ...applied, offset: String(next) }, controller.signal);
    if (current !== requestId) return;
    loadingPage = false;
    if (result.error || !result.data) {
      error = result.error?.message ?? 'The service records could not be loaded.';
    } else if (!sameImports(result.data.import_ids)) {
      error = 'The published data changed. Refresh to load the updated dashboard.';
    } else {
      offset = next;
      data = { ...data, trips: result.data.trips };
    }
  }
  $: sources = homeData?.imports ?? data?.imports;

  $: points = locationView === 'paired' ? data?.paired_analysis?.points ?? [] : data?.heat_points ?? [];
  $: waitingForPairs = locationView === 'paired' && loadingCharts;
  $: mapError = error || (locationView === 'paired' ? chartError : '');
  $: displayedWindow = `${String(applied.hour_from ?? '0').padStart(2, '0')}:00–${String(applied.hour_to ?? '24').padStart(2, '0')}:00`;
</script>

<PageShell title={review ? 'Home & Activity Review' : 'Universal Service Dashboard'} description={review ? 'Review version · Inferred location roles' : 'Agency operational records · Demand and service activity'} appMode={true} navItems={providerPortalNavItems}>
  <div class="operations">
    <section class="visuals" aria-label="Demand map and service summary">
      <div class="view-navigation">
        {#if review}
          <strong>Review version</strong><span>Inferred home and activity locations. Classification coverage is limited.</span>
          <a href="#/provider-portal/universal-service-dashboard">View original Universal Dashboard</a>
        {:else}
          <span>Original view: trip departure and arrival locations.</span>
          <a href="#/provider-portal/home-activity-review">Compare home and activity review</a>
        {/if}
      </div>
      {#if review && homeData?.home_activity}
        <HomeActivityHeatMaps analysis={homeData.home_activity} />
      {:else}
      <div class="map-panel">
        {#if data?.spatial_analysis && mapStyle === 'heat' && locationView === 'endpoints'}
          <OperationsHeatMap spatialCells={data.spatial_analysis.cells} comparison={data.demand_comparison} {points} {focusedCity} {mode} onmode={setMode} />
        {:else if !review && data && points.length}
          <OperationsDemandMap {points} {focusedCity} paired={locationView === 'paired'} />
        {:else}
          <div class="map-empty">
            <strong>{loading ? 'Loading agency records…' : waitingForPairs ? 'Loading paired trips…' : mapError ? 'Operational data unavailable' : review ? 'Home and activity analysis unavailable' : 'No mapped events'}</strong>
            <p>{loading || waitingForPairs ? 'Preparing the selected records and map layers.' : mapError ? 'Refresh to try loading the data again.' : review ? 'This API does not provide the review analysis. The original dashboard remains available through the link above.' : 'The map displays only events with a resolved city reference point.'}</p>
          </div>
        {/if}
      </div>
      {/if}
      {#if !review}<div class="summary">
        {#if locationView !== 'home' && data?.demand_comparison}<DemandComparison analysis={data.demand_comparison} />{/if}
        <div class="section-heading"><h2>Service summary</h2><span>{data?.summary.date_from ?? '—'} to {data?.summary.date_to ?? '—'}</span></div>
        <p class="note">Displayed: {displayedWindow} America/Los_Angeles · Status {applied.status || 'all raw codes'} · {applied.mode ?? 'combined'}</p>
        {#if locationView === 'paired'}<p class="note">These summary cards cover raw trip records. The paired map and five charts use only validated round trips.</p>{/if}
        <div class="metrics">
          <div><span>Source service records</span><strong>{data ? count(data.summary.records) : '—'}</strong></div>
          <div><span>Identified anonymous riders</span><strong>{data && data.summary.client_identified_records !== 0 ? count(data.summary.riders) : '—'}</strong></div>
          <div><span>Mapped endpoint events</span><strong>{data ? count(data.event_summary.mapped) : '—'}</strong></div>
          <div><span>Unmapped endpoint events</span><strong>{data ? count(data.event_summary.unmapped) : '—'}</strong></div>
        </div>
        <p class="note">Summary mapping counts describe city-level coverage. City circles use Census place reference points. The heatmap separately uses address-based 1 km cells, with low-volume areas withheld. Both mode counts two endpoint slots per record, including unmapped endpoints.</p>
        {#if data?.spatial_analysis}<p class="note">Heatmap coverage: {count(data.spatial_analysis.geocoded_events)} of {count(data.spatial_analysis.total_events)} endpoint events located before privacy suppression. LINK uses estimated address-range locations; WestCAT and Tri Delta use Census street interpolation. Mobility Matters has city/ZIP data only and does not contribute to street-based heat. Each displayed cell needs at least 20 events across five occupied 100 m areas. Colors show relative recorded activity, not unmet demand or verified completed rides.</p>{/if}
        <p class="note">WestCAT events are joined into bookings; Tri Delta records are bookings; Mobility Matters records are rides and may include several trip legs. Totals count these source records, not equivalent trip legs. Rider counts include only records with client IDs: {data ? count(data.summary.client_identified_records ?? data.summary.records) : '—'} records.</p>
        <p class="note">{data ? count(data.event_summary.missing_time) : '—'} displayed events have no time. Full-day views include these events; narrower time windows exclude them.</p>
        {#if loadingCharts}<p role="status">Loading trip charts…</p>{/if}
        {#if chartError}<p role="alert">{chartError}</p>{/if}
        {#if data?.record_analysis}
          <RecordActivityCharts analysis={data.record_analysis} />
        {/if}
        {#if data?.paired_analysis}
          <PairedTripAnalysis analysis={data.paired_analysis} />
        {:else if data && !loadingCharts && !chartError}
          <p class="note">Paired journey analysis is not available from this API version.</p>
        {/if}
      </div>{/if}
    </section>

    <aside class="details">
      <div class="toolbar"><div><h1>Agency operating data</h1><p>LINK · WestCAT · Tri Delta Transit · Mobility Matters</p></div>
        <button type="button" onclick={applyFilters} disabled={loading}>Refresh</button>
      </div>
      <form onsubmit={(event) => { event.preventDefault(); applyFilters(); }} onchange={autoFilter} oninput={(event) => { if ((event.target as HTMLInputElement).type === 'date') autoFilter(event); }} class="filters">
        <label>Provider<select bind:value={provider} data-auto-filter="provider"><option value="">All published providers</option>
          {#each providerOptions as item}<option value={String(item.provider_id)}>{item.provider_name}</option>{/each}
        </select></label>
        <div class="two-columns">
          <label>Start date<input type="date" bind:value={dateFrom} data-auto-filter /></label>
          <label>End date<input type="date" bind:value={dateTo} data-auto-filter /></label>
        </div>
        <div class="two-columns">
          <label>From hour<select bind:value={hourFrom} data-auto-filter>{#each Array.from({ length: 24 }, (_, i) => i) as hour}<option value={String(hour)}>{String(hour).padStart(2, '0')}:00</option>{/each}</select></label>
          <label>Until hour<select bind:value={hourTo} data-auto-filter>{#each Array.from({ length: 24 }, (_, i) => i + 1) as hour}<option value={String(hour)}>{String(hour).padStart(2, '0')}:00</option>{/each}</select></label>
        </div>
        <label>Source status<select bind:value={status} data-auto-filter><option value="">All raw status codes</option>
          {#each statusOptions as code}<option value={code}>{code}</option>{/each}
        </select></label>
        <p class="note">Status meanings are not assumed. These totals describe source records, not verified completed rides.</p>
        {#if !review}<label>Map display<select bind:value={mapStyle}>
          <option value="heat" disabled={!data?.spatial_analysis || locationView === 'paired'}>Continuous heatmap · Address-based coverage</option>
          <option value="counts">City event counts</option>
        </select></label>
        {#if locationView === 'paired'}<p class="note">Paired locations currently use city counts.</p>{/if}
        <label>Map locations<select bind:value={locationView} onchange={() => focusedCity = ''}>
          <option value="endpoints">All trip endpoints</option>
          <option value="paired" disabled={!data?.paired_analysis}>Paired home & activity</option>
        </select></label>
        {#if locationView === 'endpoints' && mapStyle === 'counts'}<div class="layers" aria-label="Map layer">{#each modes as item}
          <button type="button" aria-pressed={mode === item.value} class:active={mode === item.value} onclick={() => setMode(item.value)}>{item.label}</button>
        {/each}</div>{:else if locationView === 'paired'}
          <p class="note">Blue: inferred home. Orange: activity. Each selected round trip contributes two home and two activity endpoint events. Counts are events, not unique homes or people. The whole pair stays together in an hour selection.</p>
          {#if data?.paired_analysis}<p class="note">Paired map: {count(data.paired_analysis.events.mapped)} mapped · {count(data.paired_analysis.events.unmapped)} unmapped endpoint events.</p>{/if}
        {/if}
        {/if}
        <p class="filter-status" role="status">{loading ? 'Updating data…' : 'Filters update automatically.'}</p>
      </form>
      {#if filterError || error}<div class="error" role="alert">{filterError || error}</div>{/if}
      {#if sources && !sources.length}
        <div class="empty">No published operational data is available. Please try again later.</div>
      {/if}
      {#if sources}
        <div class="source">
          {#each sources as item}
            <strong>{item.provider_name} · {item.filename}</strong><span>{item.date_from} to {item.date_to} · {count(item.row_count)} {item.record_unit ?? 'trip'} records</span>
            {#if item.pairing_note}<p class="note">{item.pairing_note}</p>{/if}
            {#if item.time_note}<p class="note">{item.time_note}</p>{/if}
          {/each}
        </div>
      {/if}
      {#if data}
        {#if locationView !== 'home'}<section class="areas"><h2>Area activity</h2>
          {#each points as point}
            <button type="button" class:focused={focusedCity === point.city} onclick={() => { focusedCity = focusedCity === point.city ? '' : point.city; }}><span>{point.city}</span><strong>{count(point.count)} events</strong></button>
          {/each}
          {#if !points.length}<p class="note">No mapped areas match this selection.</p>{/if}
        </section>{/if}
        {#if !review}<section class="records">
          <div class="section-heading"><h2>Service records</h2><span>{count(data.summary.records)} matching</span></div>
          <div class="pagination" aria-busy={loadingPage}>
            <button type="button" onclick={() => changePage(-1)} disabled={loading || loadingPage || offset === 0}>Previous</button>
            <span>{data.summary.records ? offset + 1 : 0}–{Math.min(offset + data.trips.length, data.summary.records)}</span>
            <button type="button" onclick={() => changePage(1)} disabled={loading || loadingPage || offset + 50 >= data.summary.records}>Next</button>
          </div>
          {#each data.trips as trip (trip.id)}
            <article class="trip">
              <div><strong>{trip.provider_name}</strong><span>{trip.date}</span></div>
              <p>{trip.origin_city ?? 'Unknown city'} → {trip.destination_city ?? 'Unknown city'}</p>
              <p>{clock(trip.pickup_time)} → {clock(trip.dropoff_time)} · Status {trip.status ?? 'unknown'}</p>
              <small>Source row {trip.source_row} · {trip.origin_mapped && trip.destination_mapped ? 'Both cities mapped' : 'Partial or unavailable city mapping'}</small>
            </article>
          {/each}
          {#if !data.trips.length}<p class="empty">No trip records match these filters.</p>{/if}
        </section>{/if}
      {/if}
    </aside>
  </div>
</PageShell>

<style>
  .view-navigation {display:flex;align-items:center;flex-wrap:wrap;gap:8px 16px;padding:12px 20px;background:#eff6ff;border-bottom:1px solid #dbe3ef;font-size:13px;flex-shrink:0;}
  .view-navigation a {color:#1d4ed8;text-decoration:underline;}
  .operations { display:grid; grid-template-columns:minmax(0,1.6fr) minmax(340px,1fr); height:100%; min-height:0; overflow:hidden; background:#f8fafc; color:#0f172a; }
  .visuals { display:flex; flex-direction:column; min-height:0; overflow:auto; border-right:1px solid #dbe3ef; }
  .map-panel { position:relative; display:flex; flex-direction:column; height:54vh; min-height:400px; flex-shrink:0; overflow:hidden; background:#e8eef2; }
  .map-empty { height:100%; display:flex; flex-direction:column; align-items:center; justify-content:center; padding:32px; text-align:center; }
  .summary { padding:20px; }
  .section-heading { display:flex; justify-content:space-between; gap:12px; align-items:center; margin-bottom:10px; }
  h1,h2,p { margin:0; }
  h1 { font-size:17px; font-weight:650; }
  h2 { font-size:14px; font-weight:650; }
  .section-heading span,.toolbar p { color:#64748b; font-size:12px; }
  .metrics { display:grid; grid-template-columns:1fr 1fr; gap:12px; margin:14px 0; }
  .metrics>div { background:white; border:1px solid #e2e8f0; border-radius:10px; padding:16px; display:grid; gap:8px; }
  .metrics span { font-size:12px; color:#64748b; }
  .metrics strong { font-size:25px; }
  .note { font-size:12px; line-height:1.6; color:#64748b; margin:8px 0 16px; }
  .details { overflow:auto; background:white; min-height:0; }
  .toolbar { display:flex; justify-content:space-between; gap:12px; align-items:center; padding:20px; border-bottom:1px solid #e2e8f0; }
  .filters,.source,.areas,.records { padding:18px 20px; border-bottom:1px solid #e2e8f0; }
  .filters { display:grid; gap:12px; }
  label { display:grid; gap:6px; font-size:13px; color:#475569; }
  input,select { min-width:0; width:100%; border:1px solid #cbd5e1; border-radius:7px; padding:9px; color:#0f172a; background:white; }
  .two-columns { display:grid; grid-template-columns:1fr 1fr; gap:12px; }
  button { border:1px solid #cbd5e1; padding:8px 12px; border-radius:7px; background:white; cursor:pointer; font-size:13px; }
  button:hover { background:#f1f5f9; }
  button:disabled { opacity:0.5; cursor:default; }
  .layers .active { background:#0f172a; color:white; border-color:#0f172a; }
  .filter-status { margin:0; font-size:12px; color:#64748b; }
  .layers { display:grid; grid-template-columns:repeat(3,1fr); gap:6px; }
  .error,.empty { padding:18px; font-size:13px; line-height:1.6; }
  .error { background:#fef2f2; color:#991b1b; }
  .source { display:grid; gap:4px; font-size:12px; color:#64748b; }
  .source strong { color:#334155; }
  .areas { max-height:250px; overflow:auto; }
  .areas button { display:flex; justify-content:space-between; width:100%; margin-top:8px; text-align:left; gap:8px; font-size:12px; }
  .areas .focused { border-color:#7c3aed; background:#f5f3ff; }
  .pagination { display:flex; justify-content:space-between; align-items:center; font-size:12px; margin-bottom:12px; }
  .trip { border:1px solid #e2e8f0; border-radius:10px; padding:12px; margin-bottom:10px; }
  .trip>div { display:flex; justify-content:space-between; gap:8px; font-size:12px; }
  .trip p { font-size:13px; margin-top:6px; }
  .trip small { color:#64748b; font-size:11px; }
  @media(max-width:850px) { .operations { display:block; overflow:auto; } .visuals,.details { overflow:visible; } .map-panel { height:40vh; } }
</style>
