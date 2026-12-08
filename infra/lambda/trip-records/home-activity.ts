import { monthlyAggregation, COMPARISON_PAYLOAD } from './demand-comparison.js';

// Reuse the endpoint aggregation and privacy policy after classifying physical
// endpoints into roles. The public response never includes address or client keys.
export const HOME_CTES = `home_evidence AS (
  SELECT import_id,client_id,origin_key,count(DISTINCT service_date) AS days
  FROM pair_candidates
  WHERE quality='valid' AND same_activity AND origin_key<>destination_key
    AND pickup_depart_time >= time '05:00' AND pickup_depart_time < time '12:00'
  GROUP BY import_id,client_id,origin_key
), home_ranked AS (
  SELECT *,sum(days) OVER (PARTITION BY import_id,client_id) AS all_days
  FROM home_evidence
), home_profiles AS (
  SELECT * FROM home_ranked WHERE days>=3 AND days::numeric/all_days>=0.8
), home_selected AS MATERIALIZED (
  SELECT b.import_id,b.source_row,b.provider_id,b.origin_in_window,b.destination_in_window,
    b.origin_city,b.origin_lat,b.origin_lng,b.destination_city,b.destination_lat,b.destination_lng,
    CASE WHEN b.origin_key=h.origin_key AND b.destination_key<>h.origin_key THEN 'outbound'
      WHEN b.destination_key=h.origin_key AND b.origin_key<>h.origin_key THEN 'return'
      WHEN b.pickup_depart_time >= time '05:00' AND b.pickup_depart_time < time '12:00'
        AND nullif(trim(b.origin_address),'') IS NOT NULL
        AND nullif(trim(b.destination_address),'') IS NOT NULL
        AND upper(regexp_replace(trim(b.origin_address), '[[:space:]]+', ' ', 'g'))
          <> upper(regexp_replace(trim(b.destination_address), '[[:space:]]+', ' ', 'g'))
        THEN 'morning_assumed'
      WHEN h.origin_key IS NULL THEN 'no_home_evidence'
      ELSE 'unresolved_endpoints' END AS role_direction
  FROM pair_source b
  LEFT JOIN home_profiles h ON h.import_id=b.import_id AND h.client_id=b.client_id
  WHERE ($6::text IS NULL OR b.status=$6) AND (b.origin_in_window OR b.destination_in_window)
), home_events AS MATERIALIZED (
  SELECT b.import_id,b.source_row,b.provider_id,c.months,
    CASE WHEN role_direction IN ('outbound','morning_assumed') THEN 'origins' ELSE 'destinations' END AS kind,
    'origins' AS source_kind,origin_city AS city,origin_lat AS lat,origin_lng AS lng
  FROM home_selected b JOIN coverage c USING(provider_id)
  WHERE role_direction IN ('outbound','return','morning_assumed') AND origin_in_window
  UNION ALL
  SELECT b.import_id,b.source_row,b.provider_id,c.months,
    CASE WHEN role_direction='return' THEN 'origins' ELSE 'destinations' END,
    'destinations',destination_city,destination_lat,destination_lng
  FROM home_selected b JOIN coverage c USING(provider_id)
  WHERE role_direction IN ('outbound','return','morning_assumed') AND destination_in_window
), ${monthlyAggregation('home', 'source_kind')}`;

export const HOME_PAYLOAD = `(${COMPARISON_PAYLOAD.replaceAll('comparison_', 'home_')} || jsonb_build_object(
  'quality',(SELECT jsonb_build_object(
    'records',count(*),
    'classified',count(*) FILTER (WHERE role_direction IN ('outbound','return','morning_assumed')),
    'outbound',count(*) FILTER (WHERE role_direction IN ('outbound','morning_assumed')),
    'profile_classified',count(*) FILTER (WHERE role_direction IN ('outbound','return')),
    'morning_assumed',count(*) FILTER (WHERE role_direction='morning_assumed'),
    'return',count(*) FILTER (WHERE role_direction='return'),
    'no_home_evidence',count(*) FILTER (WHERE role_direction='no_home_evidence'),
    'unresolved_endpoints',count(*) FILTER (WHERE role_direction='unresolved_endpoints'),
    'profiles',(SELECT count(*) FROM home_profiles)
  ) FROM home_selected)))`;
