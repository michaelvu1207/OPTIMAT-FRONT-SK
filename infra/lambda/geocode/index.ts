/**
 * Geocoding Lambda Function
 *
 * Address geocoding using Amazon Location Service Places.
 *
 * Routes:
 *   POST /address-suggestions { query } or { placeId } → suggestions or selected place
 *   GET /geocode?address=... → { success, formatted_address, lat, lng, place_id }
 */

import { createHandler, jsonResponse, errorResponse } from '../_shared/adapter.js';
import { geocodePlace, suggestPlaces, resolveSuggestedPlace } from '../_shared/location.js';

async function geocodeAddress(address: string) {
  const place = await geocodePlace(address);
  if (!place) {
    return { success: false as const, error: `No results found for address: ${address}` };
  }
  return {
    success: true as const,
    formatted_address: place.address,
    lat: place.lat,
    lng: place.lng,
    place_id: place.placeId,
  };
}

export const handler = createHandler(async (req) => {
  if (req.method === 'POST' && req.pathname === '/address-suggestions') {
    const body = req.body as { query?: unknown; placeId?: unknown } | null;
    const query = typeof body?.query === 'string' ? body.query.trim() : '';
    const placeId = typeof body?.placeId === 'string' ? body.placeId.trim() : '';
    const validQuery = body?.placeId === undefined && query.length >= 3 && query.length <= 200;
    const validSelection = body?.query === undefined && placeId.length > 0 && placeId.length <= 500;
    if (!validQuery && !validSelection) {
      return errorResponse('Enter 3 to 200 characters or choose an address suggestion.', 400, req.origin);
    }

    try {
      const data = validSelection ? { place: await resolveSuggestedPlace(placeId) } : { suggestions: await suggestPlaces(query) };
      const response = jsonResponse(data, 200, req.origin);
      if (typeof response !== 'string') {
        return { ...response, headers: { ...response.headers, 'Cache-Control': 'no-store' } };
      }
      return response;
    } catch {
      return errorResponse('Address suggestions are temporarily unavailable.', 503, req.origin);
    }
  }

  if (req.method !== 'GET') {
    return errorResponse(`Method ${req.method} not allowed. Use GET.`, 405, req.origin);
  }

  const address = req.searchParams.get('address');
  if (!address || address.trim().length === 0) {
    return errorResponse('Missing required parameter: address', 400, req.origin);
  }
  if (address.trim().length < 3) {
    return errorResponse('Address must be at least 3 characters', 400, req.origin);
  }
  if (address.length > 500) {
    return errorResponse('Address exceeds maximum length of 500 characters', 400, req.origin);
  }

  const result = await geocodeAddress(address.trim());

  if (result.success) {
    return jsonResponse(result, 200, req.origin);
  } else {
    const status = result.error.includes('No results') ? 404 : 500;
    return jsonResponse(result, status, req.origin);
  }
});
