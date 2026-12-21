// Project scope, not operating status. Keep Richmond Moves in the admin directory.
export function isPubliclyAvailableProvider(row: Record<string, unknown>): boolean {
  const provider = row.properties && typeof row.properties === 'object'
    ? row.properties as Record<string, unknown> : row;
  return provider.is_operating !== false && String(provider.provider_id) !== '5029';
}

// Web sources and model drafts have no database IDs. Match the program, not the city.
export function mentionsExcludedService(text: string): boolean {
  return /\brichmond[\s-]*moves\b/i.test(text);
}
