// Normalize each provider before combining it with other reporting periods.
// Import coverage is an observation window, not proof that every day was reported.
export const COVERAGE_CTES = `coverage_days AS (
  SELECT DISTINCT a.provider_id, a.provider_name, d::date AS day
  FROM allowed a CROSS JOIN LATERAL generate_series(
    greatest(a.date_from,coalesce($2::date,a.date_from)),
    least(a.date_to,coalesce($3::date,a.date_to)),interval '1 day') d
), coverage AS (
  SELECT provider_id,provider_name,min(day) AS date_from,max(day) AS date_to,count(*) AS days,
    sum(1.0/extract(day FROM (date_trunc('month',day)+interval '1 month - 1 day'))) AS months
  FROM coverage_days GROUP BY provider_id,provider_name
)`;

// Keep physical endpoints even when an imported trip falls outside declared reporting coverage.
// Only monthly statistics require a denominator.
export const COMPARISON_CTES = `${COVERAGE_CTES}, comparison_events AS MATERIALIZED (
  SELECT b.import_id,b.source_row,b.provider_id,c.months,'origins' AS kind,
    b.origin_city AS city,b.origin_lat AS lat,b.origin_lng AS lng
  FROM base b LEFT JOIN coverage c USING(provider_id) WHERE b.origin_in_window
  UNION ALL
  SELECT b.import_id,b.source_row,b.provider_id,c.months,'destinations',
    b.destination_city,b.destination_lat,b.destination_lng
  FROM base b LEFT JOIN coverage c USING(provider_id) WHERE b.destination_in_window
), ${monthlyAggregation('comparison', 'kind')}`;

// Count all contributing providers, including ones with both directions suppressed.
// A cell is comparable only when every contributor publishes both directions.
export function monthlyAggregation(prefix: 'comparison' | 'home', sourceKind: 'kind' | 'source_kind') {
  return `${prefix}_city_groups AS MATERIALIZED (
  SELECT city,lat,lng,kind,count(*) AS events, count(*) * (1.0/max(months)) AS monthly
  FROM ${prefix}_events WHERE months IS NOT NULL GROUP BY provider_id,city,lat,lng,kind
), ${prefix}_cities AS (
  SELECT city,lat,lng,
    coalesce(sum(events) FILTER (WHERE kind='origins'),0) AS origin_total,
    coalesce(sum(events) FILTER (WHERE kind='destinations'),0) AS destination_total,
    coalesce(sum(monthly) FILTER (WHERE kind='origins'),0) AS origins,
    coalesce(sum(monthly) FILTER (WHERE kind='destinations'),0) AS destinations
  FROM ${prefix}_city_groups WHERE lat IS NOT NULL AND lng IS NOT NULL GROUP BY city,lat,lng
), ${prefix}_spatial AS MATERIALIZED (
  SELECT e.provider_id,e.kind,e.months,s.cell_x,s.cell_y,s.location_key FROM ${prefix}_events e
  JOIN optimat.operation_spatial_cells s ON s.import_id=e.import_id AND s.source_row=e.source_row AND s.kind=e.${sourceKind}
), ${prefix}_directions AS (
  SELECT provider_id,cell_x,cell_y,kind,
    CASE WHEN count(*)>=20 AND count(DISTINCT location_key)>=5
      THEN floor(count(*)/10.0)*10/max(months) END AS monthly
  FROM ${prefix}_spatial WHERE months IS NOT NULL GROUP BY provider_id,cell_x,cell_y,kind
), ${prefix}_provider_cells AS (
  SELECT provider_id,cell_x,cell_y,
    max(monthly) FILTER (WHERE kind='origins') AS origins,
    max(monthly) FILTER (WHERE kind='destinations') AS destinations,
    count(monthly) AS safe_directions
  FROM ${prefix}_directions GROUP BY provider_id,cell_x,cell_y
), ${prefix}_cells AS (
  SELECT (cell_y+0.5)*1000/6371000*180/pi() AS lat,
    (cell_x+0.5)*1000/(6371000*cos(38*pi()/180))*180/pi() AS lng,
    coalesce(sum(origins),0) AS origins,coalesce(sum(destinations),0) AS destinations,
    bool_and(safe_directions=2) AS comparable
  FROM ${prefix}_provider_cells GROUP BY cell_x,cell_y HAVING max(safe_directions)>0
)`;
}

export const COMPARISON_PAYLOAD = `jsonb_build_object(
  'coverage',(SELECT coalesce(jsonb_agg(to_jsonb(c) ORDER BY provider_id),'[]') FROM coverage c),
  'cities',(SELECT coalesce(jsonb_agg(to_jsonb(c) ORDER BY city),'[]') FROM comparison_cities c),
  'cells',(SELECT coalesce(jsonb_agg(to_jsonb(c) ORDER BY lat,lng),'[]') FROM comparison_cells c),
  'origins',(SELECT coalesce(sum(monthly),0) FROM comparison_city_groups WHERE kind='origins'),
  'destinations',(SELECT coalesce(sum(monthly),0) FROM comparison_city_groups WHERE kind='destinations'),
  'origin_total',(SELECT coalesce(sum(events),0) FROM comparison_city_groups WHERE kind='origins'),
  'destination_total',(SELECT coalesce(sum(events),0) FROM comparison_city_groups WHERE kind='destinations'),
  'origin_geocoded',(SELECT count(*) FROM comparison_spatial WHERE months IS NOT NULL AND kind='origins'),
  'destination_geocoded',(SELECT count(*) FROM comparison_spatial WHERE months IS NOT NULL AND kind='destinations')
)`;
