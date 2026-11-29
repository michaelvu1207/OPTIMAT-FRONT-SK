// Normalize each provider before combining it with other reporting periods.
// Import coverage is an observation window, not proof that every day was reported.
export const COMPARISON_CTES = `coverage_days AS (
  SELECT DISTINCT a.provider_id, a.provider_name, d::date AS day
  FROM allowed a CROSS JOIN LATERAL generate_series(
    greatest(a.date_from,coalesce($2::date,a.date_from)),
    least(a.date_to,coalesce($3::date,a.date_to)),interval '1 day') d
), coverage AS (
  SELECT provider_id,provider_name,min(day) AS date_from,max(day) AS date_to,count(*) AS days,
    sum(1.0/extract(day FROM (date_trunc('month',day)+interval '1 month - 1 day'))) AS months
  FROM coverage_days GROUP BY provider_id,provider_name
), comparison_events AS MATERIALIZED (
  SELECT b.import_id,b.source_row,b.provider_id,c.months,'origins' AS kind,
    b.origin_city AS city,b.origin_lat AS lat,b.origin_lng AS lng
  FROM base b JOIN coverage c USING(provider_id) WHERE b.origin_in_window
  UNION ALL
  SELECT b.import_id,b.source_row,b.provider_id,c.months,'destinations',
    b.destination_city,b.destination_lat,b.destination_lng
  FROM base b JOIN coverage c USING(provider_id) WHERE b.destination_in_window
), comparison_cities AS (
  SELECT city,lat,lng,
    count(*) FILTER(WHERE kind='origins') AS origin_total,
    count(*) FILTER(WHERE kind='destinations') AS destination_total,
    coalesce(sum(1.0/months) FILTER(WHERE kind='origins'),0) AS origins,
    coalesce(sum(1.0/months) FILTER(WHERE kind='destinations'),0) AS destinations
  FROM comparison_events WHERE lat IS NOT NULL AND lng IS NOT NULL GROUP BY city,lat,lng
), comparison_spatial AS MATERIALIZED (
  SELECT e.*,s.cell_x,s.cell_y,s.location_key FROM comparison_events e
  JOIN optimat.operation_spatial_cells s USING(import_id,source_row,kind)
), comparison_safe AS (
  SELECT provider_id,cell_x,cell_y,kind,floor(count(*)/10.0)*10/max(months) AS monthly
  FROM comparison_spatial GROUP BY provider_id,cell_x,cell_y,kind
  HAVING count(*)>=20 AND count(DISTINCT location_key)>=5
), comparison_matched AS (
  SELECT provider_id,cell_x,cell_y FROM comparison_safe
  GROUP BY provider_id,cell_x,cell_y HAVING count(*)=2
), comparison_contributors AS (
  SELECT cell_x,cell_y,count(DISTINCT provider_id) AS providers
  FROM comparison_spatial GROUP BY cell_x,cell_y
), comparison_cells AS (
  SELECT (s.cell_y+0.5)*1000/6371000*180/pi() AS lat,
    (s.cell_x+0.5)*1000/(6371000*cos(38*pi()/180))*180/pi() AS lng,
    coalesce(sum(monthly) FILTER(WHERE kind='origins'),0) AS origins,
    coalesce(sum(monthly) FILTER(WHERE kind='destinations'),0) AS destinations,
    bool_and(m.provider_id IS NOT NULL) AND count(DISTINCT s.provider_id)=max(c.providers) AS comparable
  FROM comparison_safe s LEFT JOIN comparison_matched m USING(provider_id,cell_x,cell_y)
  JOIN comparison_contributors c USING(cell_x,cell_y)
  GROUP BY s.cell_x,s.cell_y
)`;

export const COMPARISON_PAYLOAD = `jsonb_build_object(
  'coverage',(SELECT coalesce(jsonb_agg(to_jsonb(c) ORDER BY provider_id),'[]') FROM coverage c),
  'cities',(SELECT coalesce(jsonb_agg(to_jsonb(c) ORDER BY city),'[]') FROM comparison_cities c),
  'cells',(SELECT coalesce(jsonb_agg(to_jsonb(c) ORDER BY lat,lng),'[]') FROM comparison_cells c),
  'origins',(SELECT coalesce(sum(1.0/months),0) FROM comparison_events WHERE kind='origins'),
  'destinations',(SELECT coalesce(sum(1.0/months),0) FROM comparison_events WHERE kind='destinations'),
  'origin_total',(SELECT count(*) FROM comparison_events WHERE kind='origins'),
  'destination_total',(SELECT count(*) FROM comparison_events WHERE kind='destinations'),
  'origin_geocoded',(SELECT count(*) FROM comparison_spatial WHERE kind='origins'),
  'destination_geocoded',(SELECT count(*) FROM comparison_spatial WHERE kind='destinations')
)`;
