import { GeoPlacesClient, SearchTextCommand, SuggestCommand, GetPlaceCommand, type SearchTextResultItem } from '@aws-sdk/client-geo-places';
import { GeoRoutesClient, CalculateRoutesCommand } from '@aws-sdk/client-geo-routes';

// Amazon Location Places/Routes is not offered in us-west-1. Use the nearest
// supported region while keeping the application and rider data in us-west-1.
const region = process.env.AWS_LOCATION_REGION || 'us-west-2';
const places = new GeoPlacesClient({ region });
const routes = new GeoRoutesClient({ region });

export type AwsPlace = {
  name: string;
  address: string;
  lat: number;
  lng: number;
  placeId: string;
  placeType?: string;
};

export function normalizePlaceResults(items: SearchTextResultItem[], query: string): AwsPlace[] {
  return items
    .filter((item) => Array.isArray(item.Position) && item.Position.length >= 2 &&
      Number.isFinite(item.Position[0]) && Number.isFinite(item.Position[1]))
    .map((item) => ({
      name: item.Title?.trim() || item.Address?.Label?.trim() || query,
      address: item.Address?.Label?.trim() || item.Title?.trim() || query,
      lng: item.Position![0],
      lat: item.Position![1],
      placeId: item.PlaceId || '',
      placeType: item.PlaceType,
    }));
}

export async function searchPlaces(query: string, maxResults = 5): Promise<AwsPlace[]> {
  const response = await places.send(new SearchTextCommand({
    QueryText: query,
    MaxResults: maxResults,
    BiasPosition: [-122.07, 37.91],
    Filter: { IncludeCountries: ['USA'] },
    IntendedUse: 'SingleUse',
    Language: 'en',
  }));
  return normalizePlaceResults(response.ResultItems || [], query);
}

export async function suggestPlaces(query: string) {
  const response = await places.send(new SuggestCommand({
    QueryText: query,
    MaxResults: 5,
    BiasPosition: [-122.07, 37.91],
    Filter: { IncludeCountries: ['USA'] },
    AdditionalFeatures: ['Core'],
    IntendedUse: 'SingleUse',
    Language: 'en',
  }), { abortSignal: AbortSignal.timeout(3500) });

  const suggestions: { placeId: string; name: string; address: string }[] = [];
  const seen = new Set<string>();
  for (const item of response.ResultItems || []) {
    const place = item.Place;
    const address = place?.Address?.Label?.trim();
    if (!address || !place?.PlaceId || !['PointAddress', 'InterpolatedAddress', 'SecondaryAddress', 'PointOfInterest'].includes(place?.PlaceType || '')) continue;
    const name = item.Title?.trim() || address;
    const key = JSON.stringify([name.toLowerCase(), address.toLowerCase()]);
    if (seen.has(key)) continue;
    seen.add(key);
    suggestions.push({ placeId: place.PlaceId, name, address });
    if (suggestions.length === 5) break;
  }
  return suggestions;
}

export async function resolveSuggestedPlace(placeId: string) {
  // This value can become part of a rider's submitted trip.
  const place = await places.send(new GetPlaceCommand({
    PlaceId: placeId,
    IntendedUse: 'Storage',
    Language: 'en',
  }), { abortSignal: AbortSignal.timeout(3500) });
  const address = place.Address?.Label?.trim();
  return address ? { name: place.Title?.trim() || address, address } : null;
}

export async function geocodePlace(query: string): Promise<AwsPlace | null> {
  return (await searchPlaces(query, 1))[0] || null;
}

export async function calculateRoute(
  originAddress: string,
  destinationAddress: string,
  mode: 'driving' | 'transit',
) {
  const [origin, destination] = await Promise.all([
    geocodePlace(originAddress),
    geocodePlace(destinationAddress),
  ]);
  if (!origin || !destination) return null;

  const response = await routes.send(new CalculateRoutesCommand({
    Origin: [origin.lng, origin.lat],
    Destination: [destination.lng, destination.lat],
    TravelMode: mode === 'transit' ? 'Transit' : 'Car',
    LegGeometryFormat: 'FlexiblePolyline',
    LegAdditionalFeatures: ['Summary'],
    Languages: ['en-US'],
  }));
  const route = response.Routes?.[0];
  if (!route) return null;
  const distance = route.Summary?.Distance ?? null;
  const duration = route.Summary?.Duration ?? null;
  return {
    summary: route.MajorRoadLabels?.map((label) => label.RoadName?.Value || label.RouteNumber?.Value).filter(Boolean).join(', ') || null,
    distance_text: distance === null ? null : `${(distance / 1609.344).toFixed(1)} mi`,
    distance_meters: distance,
    duration_text: duration === null ? null : `${Math.round(duration / 60)} mins`,
    duration_seconds: duration,
    polyline: route.Legs?.map((leg) => leg.Geometry?.Polyline).filter(Boolean).join('') || null,
    legs: route.Legs || [],
    warnings: (response.Notices || []).map((notice) => notice.Code || 'route_notice'),
    origin,
    destination,
  };
}
