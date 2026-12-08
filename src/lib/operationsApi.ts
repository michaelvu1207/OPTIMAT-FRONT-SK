import { fetchEdgeFunction, getApiBackend } from './supabase';

export type OperationsMode = 'combined' | 'origins' | 'destinations';
export interface OperationsFilters {
  provider_id?: string; date_from?: string; date_to?: string; status?: string;
  hour_from?: string; hour_to?: string; mode?: OperationsMode; offset?: string;
}
export interface PairChart {
  id: 'outbound_time' | 'return_time' | 'outbound_travel' | 'return_travel' | 'activity_duration' | 'record_departure' | 'record_travel';
  n: number; mean: number; min: number; max: number;
  bins: { start: number; count: number }[];
}
export interface PairedAnalysis {
  quality: { source_records: number; single_trip_days: number; multi_trip_days: number;
    missing_client_records: number; missing_time_pairs: number; invalid_sequence_pairs: number;
    unmatched_home_pairs: number; valid_pairs: number; excluded_records: number };
  selected_pairs: number; changed_activity_pairs: number;
  charts: PairChart[];
  points: { city: string; lat: number; lng: number; count: number; home_count: number; activity_count: number }[];
  events: { total: number; mapped: number; unmapped: number };
}
export interface OperationsResult {
  demand_comparison?: DemandComparison;
  spatial_analysis?: {
    cell_size_m: number; minimum_events: number; minimum_locations: number;
    geocoded_events: number; displayed_events: number; total_events: number;
    cells: { lat: number; lng: number; count: number }[];
  };
  record_analysis?: {
    records: number;
    daily: { label: string; count: number }[];
    statuses: { label: string; count: number }[];
    cities: { label: string; count: number; kind: string }[];
    departure: PairChart;
    travel: PairChart;
  };
  paired_analysis?: PairedAnalysis;
  imports: { id: string; provider_id: number; provider_name: string; filename: string; date_from: string; date_to: string; row_count: number; imported_at: string; source?: string; record_unit?: string; pairing_note?: string | null; time_note?: string | null }[];
  statuses: string[];
  summary: { records: number; riders: number; client_identified_records?: number; providers: number; date_from: string | null; date_to: string | null };
  event_summary: { total: number; mapped: number; unmapped: number; missing_time: number };
  heat_points: { city: string; lat: number; lng: number; count: number }[];
  hourly: { hour: number; count: number }[];
  trips: { id: string; source_row: number; date: string; provider_id: number; provider_name: string; origin_city: string | null; destination_city: string | null; pickup_time: string | null; dropoff_time: string | null; status: string | null; origin_mapped: boolean; destination_mapped: boolean }[];
  precision: string; timezone: string;
}

export interface DemandComparison {
  coverage: { provider_id: number; provider_name: string; date_from: string; date_to: string; days: number; months: number }[];
  cities: { city: string; lat: number; lng: number; origins: number; destinations: number; origin_total: number; destination_total: number }[];
  cells: { lat: number; lng: number; origins: number; destinations: number; comparable: boolean }[];
  origins: number; destinations: number; origin_total: number; destination_total: number;
  origin_geocoded: number; destination_geocoded: number;
}

export interface HomeActivityResult extends Pick<OperationsResult, 'imports' | 'statuses'> {
  home_activity: DemandComparison & { quality: { records: number; classified: number; profile_classified?: number; morning_assumed?: number; outbound: number; return: number; no_home_evidence: number; unresolved_endpoints: number; profiles: number } };
}

type ChartsResult = Pick<OperationsResult, 'record_analysis' | 'paired_analysis'> & { import_ids: string[] };
type RecordsResult = Pick<OperationsResult, 'trips'> & { import_ids: string[] };

async function fetchDashboard<T>(route: 'operations' | 'home-activity', filters: OperationsFilters, signal?: AbortSignal, section?: 'map' | 'charts' | 'records') {
  const params: Record<string, string> = {};
  for (const [key, value] of Object.entries(filters)) {
    if (value != null && value !== '') params[key] = value;
  }
  if (section) params.section = section;
  if (import.meta.env.DEV && import.meta.env.VITE_OPERATIONS_PREVIEW === '1') {
    try {
      const response = await fetch(`http://127.0.0.1:43112/${route}?${new URLSearchParams(params)}`, { signal });
      if (!response.ok) throw new Error('Local operations preview could not be loaded.');
      return { data: await response.json() as T, error: null };
    } catch (error) { return { data: null, error: error as Error }; }
  }
  if (getApiBackend() !== 'aws') return { data: null, error: new Error('Operational data requires the AWS API backend.') };
  return fetchEdgeFunction<T>(`trip-records/${route}`, { params, signal, timeoutMs: 60000 });
}

export const getOperations = (filters: OperationsFilters, signal: AbortSignal) =>
  fetchDashboard<OperationsResult>('operations', filters, signal, 'map');
export const getOperationCharts = (filters: OperationsFilters, signal: AbortSignal) =>
  fetchDashboard<ChartsResult>('operations', filters, signal, 'charts');
export const getOperationRecords = (filters: OperationsFilters, signal: AbortSignal) =>
  fetchDashboard<RecordsResult>('operations', filters, signal, 'records');
export const getHomeActivity = (filters: OperationsFilters, signal: AbortSignal) =>
  fetchDashboard<HomeActivityResult>('home-activity', filters, signal);
