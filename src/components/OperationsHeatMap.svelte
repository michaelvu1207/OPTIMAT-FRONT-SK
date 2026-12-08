<script lang="ts">
  import { onMount } from 'svelte';
  import type { Map as LeafletMap, LayerGroup } from 'leaflet';
  import { buildOperationClusters, type ActivityPoint } from '$lib/utils/operationClusters';
  import { DEFAULT_MAP_STYLE } from '$lib/mapStyles';
  import { heatSamples, heatReference, heatColor } from '$lib/utils/heatSurface';
  import type { OperationsResult, OperationsMode, DemandComparison } from '$lib/operationsApi';
  export let spatialCells: NonNullable<OperationsResult['spatial_analysis']>['cells'] = [];
  export let points: ActivityPoint[] = [];
  export let focusedCity = '';
  export let comparison: DemandComparison | undefined = undefined;
  export let mode: OperationsMode = 'combined';
  export let onmode: (mode: OperationsMode) => void = () => {};
  export let role: 'home' | 'activity' | undefined = undefined;
  export let view: {lat: number; lng: number; zoom: number} | undefined = undefined;
  export let onview: (view: {lat: number; lng: number; zoom: number}) => void = () => {};
  let difference = false;
  const format = (n: number) => (Math.round(n) || 0).toLocaleString('en-US');
  const modes: {value: OperationsMode; label: string}[] = [{value:'combined',label:'Both'},{value:'origins',label:'Origins'},{value:'destinations',label:'Destinations'}];
  $: monthlyPoints = role ? points : comparison?.cities.map(p => ({...p, count: mode === 'origins' ? p.origin_total : mode === 'destinations' ? p.destination_total : p.origin_total + p.destination_total})) ?? points;
  function monthlyValue(city: string) {
    const p = comparison?.cities.find(p => p.city === city);
    return p ? difference ? p.origins-p.destinations : mode === 'origins' ? p.origins : mode === 'destinations' ? p.destinations : p.origins+p.destinations : 0;
  }
  $: cells = comparison ? comparison.cells.filter(p => !difference || p.comparable).map(p => ({...p,count:difference ? p.origins-p.destinations : mode === 'origins' ? p.origins : mode === 'destinations' ? p.destinations : p.origins+p.destinations})) : spatialCells;
  let showCounts = true;
  let leaflet: typeof import('leaflet') | undefined;
  let markers: LayerGroup | undefined;
  let container: HTMLDivElement;
  let canvas: HTMLCanvasElement;
  let map: LeafletMap | undefined;
  let frame = 0;
  let applyingView = false;
  $: if (map && view) applySharedView(map, view);
  $: levels = buildOperationClusters(monthlyPoints);
  $: if (map && markers && leaflet) { comparison; mode; difference; renderCounts(levels, showCounts); }
  $: if (map && focusedCity) focusCity(focusedCity);
  // The combined field is an upper bound shared by all three endpoint modes.
  $: samples = heatSamples(comparison ? comparison.cells.map(p => ({...p,count:p.origins+p.destinations})) : spatialCells);
  $: reference = difference ? heatReference(heatSamples(cells.map(p => ({...p,count:Math.abs(p.count)})))) : heatReference(samples);
  $: if (map && canvas && cells && reference) schedule();
  function applySharedView(target: LeafletMap, next: NonNullable<typeof view>) {
    if (target.getCenter().equals([next.lat, next.lng], 0.000001) && target.getZoom() === next.zoom) return;
    applyingView = true;
    try {
      target.setView([next.lat, next.lng], next.zoom, { animate: false, reset: true });
    } finally {
      applyingView = false;
    }
  }

  function schedule() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      draw();
    });
  }
  function focusCity(city: string) {
    const point = points.find(p => p.city === city);
    if (point) map?.setView([point.lat,point.lng],13);
  }
  function renderCounts(hierarchy: ReturnType<typeof buildOperationClusters>, visible: boolean) {
    if (!map || !markers || !leaflet) return;
    markers.clearLayers();
    if (!visible) return;
    const zoom = Math.round(map.getZoom());
    for (const group of hierarchy[zoom] ?? []) {
      const label = comparison ? format(group.members.reduce((sum,p) => sum + monthlyValue(p.city),0)) : group.count.toLocaleString('en-US');
      const badge = document.createElement('span');
      badge.className = 'city-count'; badge.textContent = label;
      const description = `${label} ${role ? 'monthly record contributions at '+role+' locations' : comparison ? 'monthly average city endpoints' : 'city endpoint events'}${difference ? ' (origins minus destinations)' : ''}. Select to zoom and view counts.`;
      const marker = leaflet.marker([group.lat,group.lng], {
        icon: leaflet.divIcon({className:'city-count-marker',html:badge,iconSize:[60,60],iconAnchor:[30,30]}),
        title:description,alt:description,keyboard:true
      }).addTo(markers);
      marker.on('click', () => {
        if (!map || !leaflet) return;
        if (group.members.length > 1 && zoom < 13) {
          const members = new Set(group.members);
          let nextZoom = zoom + 1;
          while (nextZoom < 13 && hierarchy[nextZoom].some(g => g.members.length === members.size && g.members.every(p => members.has(p)))) nextZoom++;
          map.setView([group.lat,group.lng],nextZoom);
          return;
        }
        map.setView([group.lat,group.lng],Math.min(13,Math.max(zoom,12)));
        const content = document.createElement('div');
        const heading = document.createElement('strong'); heading.textContent = role ? 'Monthly record contributions at '+role+' locations' : comparison ? 'Monthly average city endpoints' : 'City endpoint counts'; content.append(heading);
        for (const p of group.members) {
          const row = document.createElement('div'); row.textContent = role ? p.city + ": " + format(monthlyValue(p.city)) + "/month" : `${p.city}: ${comparison ? format(monthlyValue(p.city)) + '/month; ' : ''}${p.count.toLocaleString('en-US')} total selected endpoints`; content.append(row);
        }
        const note = document.createElement('p'); note.textContent = 'City totals include events without address-based heatmap coverage. These are not counts for a local hotspot.'; content.append(note);
        leaflet.popup({maxWidth:280}).setLatLng([group.lat,group.lng]).setContent(content).openOn(map);
      });
    }
  }
  function draw() {
    if (!map || !canvas) return;
    const size = map.getSize(), scale = 4;
    leaflet?.DomUtil.setPosition(canvas, map.containerPointToLayerPoint([0,0]));
    canvas.style.width = `${size.x}px`; canvas.style.height = `${size.y}px`;
    canvas.width = Math.ceil(size.x / scale); canvas.height = Math.ceil(size.y / scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const field = new Float32Array(canvas.width * canvas.height);
    const center = map.getCenter();
    const pixelsPerKm = Math.abs(map.latLngToContainerPoint([center.lat + 1000 / 6371000 * 180 / Math.PI, center.lng]).y - size.y / 2) / scale;
    const sigma = Math.max(0.5, pixelsPerKm), radius = Math.ceil(3 * sigma);
    for (const p of cells) {
      const loc = map.latLngToContainerPoint([p.lat, p.lng]), cx = loc.x / scale, cy = loc.y / scale;
      for (let y = Math.max(0, Math.floor(cy - radius)); y <= Math.min(canvas.height - 1, Math.ceil(cy + radius)); y++) {
        for (let x = Math.max(0, Math.floor(cx - radius)); x <= Math.min(canvas.width - 1, Math.ceil(cx + radius)); x++) {
          const d2 = (x - cx) ** 2 + (y - cy) ** 2;
          if (d2 <= radius * radius) field[y * canvas.width + x] += p.count * Math.exp(-d2 / (2 * sigma * sigma));
        }
      }
    }
    const pixels = ctx.createImageData(canvas.width, canvas.height);
    for (let i = 0; i < field.length; i++) {
      const value = field[i] / reference;
      pixels.data.set(difference ? [...(value > 0 ? [230,110,25] : [35,110,210]),Math.round(220*Math.min(1,Math.sqrt(Math.abs(value))))] : heatColor(value), i * 4);
    }
    ctx.putImageData(pixels, 0, 0);
  }
  onMount(() => {
    let disposed = false;
    let observer: ResizeObserver | undefined;
    void import('leaflet').then(L => {
      if (disposed) return;
      leaflet = L;
      map = L.map(container, { center: [37.96,-122.03], zoom: 10, minZoom: 7, maxZoom: 13, zoomAnimation: false });
      const pane = map.createPane('demandHeat'); pane.style.zIndex = '350'; pane.style.pointerEvents = 'none'; pane.appendChild(canvas);
      L.tileLayer(DEFAULT_MAP_STYLE.url, { attribution: DEFAULT_MAP_STYLE.attribution, maxZoom: 13 }).addTo(map);
      markers = L.layerGroup().addTo(map);
      const bounds = role && comparison ? [...comparison.cells,...points] : [...spatialCells,...points];
      if (bounds.length) map.fitBounds(L.latLngBounds(bounds.map(p => [p.lat,p.lng])), { padding: [40,40], maxZoom: 11 });
      map.on('moveend zoomend resize', schedule);
      map.on('zoomend', () => renderCounts(levels,showCounts));
      map.on('moveend', () => { if(map && !applyingView) onview({...map.getCenter(),zoom:map.getZoom()}); });
      renderCounts(levels,showCounts);
      if (focusedCity) focusCity(focusedCity);
      observer = new ResizeObserver(() => { map?.invalidateSize({ pan: false }); if (map && view) applySharedView(map, view); schedule(); });
      observer.observe(container); schedule();
    });
    return () => { disposed = true; cancelAnimationFrame(frame); observer?.disconnect(); map?.remove(); map = undefined; markers = undefined; };
  });
</script>

<div class="heat-map">
  <div bind:this={container} class="tiles" aria-label="Aggregated service demand map"></div>
  <canvas bind:this={canvas} aria-label={difference ? 'Monthly origin minus destination intensity: blue for more destinations, orange for more origins' : 'Continuous monthly endpoint intensity, from lower blue to higher red'}></canvas>
  <div class="map-controls">
    <label><input type="checkbox" bind:checked={showCounts} /> Show numbers on the map</label>
    {#if !role}<div class="modes">{#each modes as item}<button type="button" class:active={!difference && mode === item.value} aria-pressed={!difference && mode === item.value} onclick={() => { difference=false; onmode(item.value); }}>{item.label}</button>{/each}</div>
    {#if comparison}<button type="button" class:active={difference} aria-pressed={difference} onclick={() => difference = !difference}>Origins − destinations</button>{/if}{/if}
  </div>
  {#if !cells.length}<div class="empty">{difference ? 'Insufficient data for a spatial comparison. Neither missing nor withheld values are treated as zero.' : 'No address-based cells meet the privacy thresholds. City numbers remain available.'}</div>{/if}
  <div class="legend"><strong>{role ? role === 'home' ? 'Inferred homes' : 'Inferred activities' : difference ? 'Origins − destinations' : modes.find(m => m.value === mode)?.label} · {comparison ? 'Monthly average' : 'Total endpoints'}</strong><div class="gradient" class:diverging={difference}></div><div class="ends"><span>{difference ? 'More destinations' : 'Lower'}</span><span>{difference ? 'More origins' : 'Higher'}</span></div>{#if difference}<small>Symmetric net scale: −{format(reference)} to +{format(reference)} weighted endpoints/month</small>{/if}<small>Numbers: city {role ? 'record contributions/month' : difference ? 'net monthly endpoints' : comparison ? 'endpoints/month' : 'endpoint totals'} · Click to zoom</small><details><summary>Coverage and precision</summary><small>1 km cells · 1 km smoothing · {difference ? 'Separate symmetric scale for net differences' : 'Shared endpoint color scale'}; changes with filters. Maximum reference: {format(reference)} weighted endpoints/month.</small><small>Difference: only cells with both sides publishable for every contributing provider. Blank areas may be balanced or have insufficient data.</small><small>City numbers include events outside heatmap coverage. Heat weights rounded down before averaging.</small></details></div>
</div>

<style>
  .heat-map { position:relative; height:100%; min-height:400px; isolation:isolate; }
  .tiles { position:absolute; inset:0; z-index:0; }
  canvas { position:absolute; inset:0; width:100%; height:100%; pointer-events:none; z-index:400; }
  .map-controls { position:absolute; top:12px; right:12px; z-index:500; display:grid; gap:7px; padding:9px 12px; background:#fffffff2; border:1px solid #cbd5e1; border-radius:8px; font-size:12px; color:#334155; }
  .modes { display:flex; gap:4px; } button { padding:6px; border:1px solid #cbd5e1; border-radius:5px; background:white; cursor:pointer; } button.active { background:#0f172a; color:white; }
  .tiles :global(.city-count-marker) { background:none; border:0; }
  .tiles :global(.city-count) { display:flex; justify-content:center; align-items:center; width:60px; height:60px; background:transparent; border:0; color:#0f172a; font-size:14px; font-weight:750; text-shadow:0 0 3px white,1px 1px 1px white,-1px -1px 1px white; }
  .tiles :global(.city-count-marker:focus .city-count), .tiles :global(.city-count-marker:hover .city-count) { outline:3px solid #2563eb; outline-offset:2px; }
  .legend { position:absolute; bottom:26px; left:14px; z-index:500; background:#fffffff0; padding:12px 14px; border:1px solid #dbe3ef; border-radius:10px; width:min(330px,85%); font-size:12px; color:#334155; pointer-events:none; }
  .gradient { height:9px; border-radius:5px; margin-top:8px; background:linear-gradient(90deg,#37a5da,#33be6e,#d5e63e,#ffc124,#f56020,#c6232d); }
  .gradient.diverging { background:linear-gradient(90deg,#236ed2,#ffffff,#e66e19); }
  .ends { display:flex; justify-content:space-between; margin-top:3px; }
  details { pointer-events:auto; margin-top:5px; font-size:11px; } summary { cursor:pointer; }
  small { display:block; margin-top:5px; line-height:1.5; }
  .empty { position:absolute; z-index:500; top:145px; left:15%; right:15%; padding:14px; background:white; border-radius:10px; font-size:13px; }
</style>
