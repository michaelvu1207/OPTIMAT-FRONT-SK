// Read-only corrections for known provider records. Leave free text, other
// fields and structured eligibility rules untouched.
export function correctEligibilitySpelling<T extends Record<string, unknown>>(row: T): T {
  const text = row.eligibility_reqs;
  if (typeof text !== 'string') return row;
  let corrected: string;
  switch (String(row.provider_id)) {
    case '2029':
      corrected = text.replace(/\bcomeplete\b/g, 'complete');
      break;
    case '4021':
      corrected = text.replace(/\btransporatation\b/g, 'transportation');
      break;
    case '3014':
      corrected = text.replace(/\bRIchmond\b/g, 'Richmond').replace(/\bresidentcy\b/g, 'residency');
      break;
    case '2007':
    case '2030':
      corrected = text.replace(/\bEligibiliity\b/g, 'Eligibility');
      break;
    default:
      return row;
  }
  return corrected === text ? row : { ...row, eligibility_reqs: corrected };
}
