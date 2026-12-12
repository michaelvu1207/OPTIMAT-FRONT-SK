export type TripTimeKind = 'pickup' | 'arrival' | 'return';

export interface TripSchedulePrompt {
  date: boolean;
  time?: TripTimeKind | 'either';
}

export interface TripScheduleSelection {
  date?: string;
  time?: string;
  time_kind?: TripTimeKind;
}
