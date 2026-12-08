import { HOME_CTES, HOME_PAYLOAD } from './home-activity.js';
import { errorResponse, jsonResponse, type ParsedRequest } from '../_shared/adapter.js';
import { queryRows } from '../_shared/db.js';
import { PAIR_CANDIDATE_CTES, PAIRED_CTES, PAIRED_PAYLOAD, PAIR_SOURCE_COLUMNS } from './paired-analysis.js';
import { RECORD_ANALYSIS_CTES, RECORD_ANALYSIS_PAYLOAD } from './record-analysis.js';
import { SPATIAL_CTES, SPATIAL_PAYLOAD } from './spatial-analysis.js';
import { COMPARISON_CTES, COMPARISON_PAYLOAD, COVERAGE_CTES } from './demand-comparison.js';

function dateParam(value: string | null): string | null {
  if (!value) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('Use YYYY-MM-DD dates.');
  const parsed = new Date(`${value}T00:00:00Z`);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) throw new Error('Invalid date.');
  return value;
}

function integer(value: string | null, fallback: number, min: number, max: number): number {
  if (value === null || value === '') return fallback;
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) < min || Number(value) > max) {
    throw new Error('Invalid numeric filter.');
  }
  return Number(value);
}

export function parseFilters(params: URLSearchParams) {
  const from = dateParam(params.get('date_from'));
  const to = dateParam(params.get('date_to'));
  if (from && to && from > to) throw new Error('Start date must not follow end date.');
  const mode = params.get('mode') || 'combined';
  if (!['combined', 'origins', 'destinations'].includes(mode)) throw new Error('Invalid map mode.');
  const hourFrom = integer(params.get('hour_from'), 0, 0, 23);
  const hourTo = integer(params.get('hour_to'), 24, 1, 24);
  if (hourFrom >= hourTo) throw new Error('End hour must follow start hour. Split overnight windows into two requests.');
  const status = params.get('status') || null;
  if (status && !/^[A-Za-z0-9_, /-]{1,80}$/.test(status)) throw new Error('Invalid status code.');
  return { from, to, mode, hourFrom, hourTo, status,
    providerId: params.get('provider_id') ? integer(params.get('provider_id'), 0, 1, 2147483647) : null,
    offset: integer(params.get('offset'), 0, 0, 10000000), limit: integer(params.get('limit'), 50, 1, 100) };
}

// Every public query starts from the same allowlist of active imports.
const ALLOWED = `allowed AS MATERIALIZED (
  SELECT i.*, p.provider_name FROM optimat.operation_imports i
  JOIN optimat.providers p ON p.provider_id=i.provider_id
  WHERE i.active AND ((i.source='LINK' AND i.provider_id=2006)
    OR (i.source='WESTCAT' AND i.provider_id=1003)
    OR (i.source='TDT' AND i.provider_id=1002)
    OR (i.source='MM' AND i.provider_id=4021))
    AND ($1::integer IS NULL OR i.provider_id=$1)
)`;
const SELECTED_DATES = `FROM optimat.operation_trips t JOIN allowed a ON a.id=t.import_id
  WHERE ($2::date IS NULL OR t.service_date >= $2::date) AND ($3::date IS NULL OR t.service_date <= $3::date)`;
const TIME_WINDOWS = `(($4=0 AND $5=24) OR (extract(hour FROM t.pickup_depart_time)>=$4 AND extract(hour FROM t.pickup_depart_time)<$5)) IS TRUE AS origin_in_window,
    (($4=0 AND $5=24) OR (extract(hour FROM t.dropoff_arrive_time)>=$4 AND extract(hour FROM t.dropoff_arrive_time)<$5)) IS TRUE AS destination_in_window`;
const BASE = `base AS (
  SELECT t.import_id,t.source_row,t.service_date,t.client_id,t.status,t.pickup_depart_time,t.dropoff_arrive_time,
    t.origin_city,t.origin_lat,t.origin_lng,t.destination_city,t.destination_lat,t.destination_lng,
    a.provider_id,a.provider_name,${TIME_WINDOWS}
${SELECTED_DATES} AND ($6::text IS NULL OR t.status=$6)
)`;
const FILTERED = `filtered AS (
  SELECT * FROM base WHERE ($7 IN ('combined','origins') AND origin_in_window)
    OR ($7 IN ('combined','destinations') AND destination_in_window)
)`;
const EVENTS = `events AS MATERIALIZED (
  SELECT origin_city AS city, origin_lat AS lat, origin_lng AS lng, pickup_depart_time AS event_time, 'origins' AS kind
    FROM filtered WHERE $7 IN ('combined','origins') AND origin_in_window
  UNION ALL
  SELECT destination_city, destination_lat, destination_lng, dropoff_arrive_time, 'destinations'
    FROM filtered WHERE $7 IN ('combined','destinations') AND destination_in_window
)`;
const PAGE = `page AS (
  SELECT import_id || ':' || source_row AS id, source_row, to_char(service_date,'YYYY-MM-DD') AS date,
    provider_id, provider_name, origin_city, destination_city,
    to_char(pickup_depart_time,'HH24:MI:SS') AS pickup_time,
    to_char(dropoff_arrive_time,'HH24:MI:SS') AS dropoff_time, status,
    origin_lat IS NOT NULL AS origin_mapped, destination_lat IS NOT NULL AS destination_mapped
  FROM filtered ORDER BY service_date, pickup_depart_time NULLS LAST, import_id, source_row LIMIT $8 OFFSET $9
)`;
const TRIPS = `'trips',(SELECT coalesce(jsonb_agg(to_jsonb(page) ORDER BY date,pickup_time NULLS LAST,id),'[]'::jsonb) FROM page)`;
const FILTER_OPTIONS = `'imports', (SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'provider_id',provider_id,'provider_name',provider_name,
    'filename',filename,'date_from',to_char(date_from,'YYYY-MM-DD'),'date_to',to_char(date_to,'YYYY-MM-DD'),
    'row_count',row_count,'imported_at',imported_at,'source',source,
    'record_unit',coalesce(quality_report->>'record_unit','trip'),
    'pairing_note',quality_report->>'pairing_note','time_note',quality_report->>'time_note') ORDER BY provider_id),'[]'::jsonb) FROM allowed),
  'statuses', (SELECT coalesce(jsonb_agg(status ORDER BY status),'[]'::jsonb) FROM (
    SELECT DISTINCT t.status FROM optimat.operation_trips t JOIN allowed a ON a.id=t.import_id WHERE t.status IS NOT NULL
  ) codes)`;
const IMPORT_IDS = `'import_ids',(SELECT coalesce(jsonb_agg(id ORDER BY id),'[]') FROM allowed)`;

// Pair evidence always sees every leg in the date range, before status and hour filters.
const PAIR_SOURCE = `pair_source AS MATERIALIZED (
  SELECT ${PAIR_SOURCE_COLUMNS}, a.provider_id, ${TIME_WINDOWS}
${SELECTED_DATES}
)`;
const CHART_CTES = `${PAIR_SOURCE}, ${PAIRED_CTES}, ${RECORD_ANALYSIS_CTES}`;
const CHART_FIELDS = `'record_analysis', ${RECORD_ANALYSIS_PAYLOAD}, 'paired_analysis', ${PAIRED_PAYLOAD}`;

function dashboardSql(legacyFullResponse: boolean) {
  return `WITH ${ALLOWED}, ${BASE}, ${FILTERED}, ${EVENTS},
  ${legacyFullResponse ? CHART_CTES + ',' : ''}
  ${COMPARISON_CTES}, ${SPATIAL_CTES},
  ${legacyFullResponse ? HOME_CTES + ',' : ''} points AS (
  SELECT city, lat, lng, count(*)::integer AS count FROM events
  WHERE lat IS NOT NULL AND lng IS NOT NULL GROUP BY city,lat,lng
), hours AS (
  SELECT extract(hour FROM event_time)::integer AS hour, count(*)::integer AS count
  FROM events WHERE event_time IS NOT NULL GROUP BY 1
), ${PAGE}
SELECT jsonb_build_object(
  'demand_comparison', ${COMPARISON_PAYLOAD},
  'spatial_analysis', ${SPATIAL_PAYLOAD},
  ${legacyFullResponse ? `${CHART_FIELDS}, 'home_activity', ${HOME_PAYLOAD},` : ''}
  ${FILTER_OPTIONS},
  'summary', (SELECT jsonb_build_object('records',count(*),'riders',count(DISTINCT (provider_id,client_id)) FILTER (WHERE client_id IS NOT NULL),
    'client_identified_records',count(*) FILTER (WHERE client_id IS NOT NULL),
    'providers',count(DISTINCT provider_id),'date_from',to_char(min(service_date),'YYYY-MM-DD'),
    'date_to',to_char(max(service_date),'YYYY-MM-DD')) FROM filtered),
  'event_summary', (SELECT jsonb_build_object('total',count(*),'mapped',count(*) FILTER (WHERE lat IS NOT NULL AND lng IS NOT NULL),
    'unmapped',count(*) FILTER (WHERE lat IS NULL OR lng IS NULL),'missing_time',count(*) FILTER (WHERE event_time IS NULL)) FROM events),
  'heat_points',(SELECT coalesce(jsonb_agg(to_jsonb(points) ORDER BY count DESC,city),'[]'::jsonb) FROM points),
  'hourly',(SELECT coalesce(jsonb_agg(to_jsonb(hours) ORDER BY hour),'[]'::jsonb) FROM hours),
  ${TRIPS}
) AS payload`;
}

// Older frontends and API clients still use the unsectioned response. Neither new page requests it.
export const OPERATIONS_SQL = dashboardSql(true);
const MAP_SQL = dashboardSql(false);
const CHARTS_SQL = `WITH ${ALLOWED}, ${BASE}, ${FILTERED}, ${EVENTS}, ${CHART_CTES}
SELECT jsonb_build_object(${IMPORT_IDS}, ${CHART_FIELDS}) AS payload`;
const RECORDS_SQL = `WITH ${ALLOWED}, ${BASE}, ${FILTERED}, ${PAGE}
SELECT jsonb_build_object(${IMPORT_IDS}, ${TRIPS}) AS payload`;
const HOME_ACTIVITY_SQL = `WITH ${ALLOWED}, ${PAIR_SOURCE}, ${PAIR_CANDIDATE_CTES}, ${COVERAGE_CTES}, ${HOME_CTES}
SELECT jsonb_build_object(${FILTER_OPTIONS}, 'home_activity', ${HOME_PAYLOAD}) AS payload`;

export type DashboardRoute = 'operations' | 'home-activity';

export function dashboardQuery(route: DashboardRoute, params: URLSearchParams) {
  const f = parseFilters(params);
  const values = [f.providerId, f.from, f.to, f.hourFrom, f.hourTo, f.status];
  if (route === 'home-activity') return { filters: f, sql: HOME_ACTIVITY_SQL, values };
  const section = params.get('section') ?? 'all';
  values.push(f.mode);
  if (section === 'charts') return { filters: f, sql: CHARTS_SQL, values };
  values.push(f.limit, f.offset);
  if (section === 'map') return { filters: f, sql: MAP_SQL, values };
  if (section === 'records') return { filters: f, sql: RECORDS_SQL, values };
  if (section === 'all') return { filters: f, sql: OPERATIONS_SQL, values };
  throw new Error('Invalid dashboard section.');
}

export async function operationsDashboard(req: ParsedRequest, route: DashboardRoute) {
  if (req.method !== 'GET') return errorResponse('Method not allowed.', 405, req.origin);
  let query: ReturnType<typeof dashboardQuery>;
  try { query = dashboardQuery(route, req.searchParams); }
  catch (error) { return errorResponse((error as Error).message, 400, req.origin); }
  try {
    const rows = await queryRows<{ payload: Record<string, unknown> }>(query.sql, query.values);
    const response = jsonResponse({ ...rows[0]?.payload, filters: query.filters, precision: 'city_counts_and_aggregated_1km_cells', timezone: 'America/Los_Angeles' }, 200, req.origin);
    if (typeof response === 'object') response.headers = { ...response.headers, 'Cache-Control': 'no-store' };
    return response;
  } catch (error) {
    const code = (error as { code?: string }).code;
    console.error('Operations query failed', { code });
    return errorResponse(code === '42P01' ? 'Operational data is not installed. Apply migration 0005 through 0007 and import the reviewed operational sources and spatial cells.' : 'Operational data could not be loaded.', 503, req.origin);
  }
}
