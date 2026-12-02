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
  home_activity?: DemandComparison & { quality: { records: number; classified: number; profile_classified?: number; morning_assumed?: number; outbound: number; return: number; no_home_evidence: number; unresolved_endpoints: number; profiles: number } };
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

export async function getOperations(filters: OperationsFilters, signal?: AbortSignal) {
  // Explicit local development only; this branch is removed from production builds.
  if (import.meta.env.DEV && import.meta.env.VITE_OPERATIONS_PREVIEW === '1') {
    try {
      const query = new URLSearchParams(Object.entries(filters).filter(([,v]) => v != null && v !== ''));
      const response = await fetch(`http://127.0.0.1:43112/operations?${query}`, { signal });
      if (!response.ok) throw new Error('Local operations preview could not be loaded.');
      return { data: await response.json() as OperationsResult, error: null };
    } catch (error) { return { data: null, error: error as Error }; }
  }
  if (getApiBackend() !== 'aws') return { data: null, error: new Error('Operational data requires the AWS API backend.') };
  return fetchEdgeFunction<OperationsResult>('trip-records/operations', {
    params: Object.fromEntries(Object.entries(filters).filter(([, value]) => value !== '' && value != null)),
    signal, timeoutMs: 60000,
  });
}
