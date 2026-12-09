// OPTIMAT Terminology Guide, final Word edition, November 2026.
// Aliases recognize rider questions. The label and definition are the wording we show.
function term(label: string, aliases: string[], definition: string) {
  return { label, aliases, definition };
}

export const guide = {
  // Service types
  paratransit: term('Paratransit service', ['paratransit', 'ADA paratransit', 'ADA complementary paratransit'], 'Paratransit service is an alternative to regular bus or rail service. Some programs serve people who cannot use a bus or train for some or all trips because of a disability. Each provider sets out who may ride.'),
  onDemand: term('On-demand ride service', ['dial-a-ride', 'on-demand service'], 'With an on-demand ride service, you request a ride instead of going to a regular bus or train stop at a scheduled time. Some providers call this dial-a-ride. Ask the provider how far ahead to request a trip.'),
  fixedRoute: term('Bus or rail service', ['fixed-route', 'fixed route transit', 'fixed route service', 'fixed routes'], 'Bus or rail service follows a regular route and stops at designated stops or stations.'),
  rideshare: term('Rideshare service', ['TNC', 'TNC service', 'transportation network company', 'rideshare'], 'A rideshare service connects you with a driver for a trip you request.'),
  volunteer: term('Volunteer driver service', ['volunteer driver program', 'volunteer transportation'], 'A volunteer driver service arranges rides with volunteer drivers.'),
  city: term('City transportation program', ['city-based transportation program', 'municipal paratransit'], 'A city transportation program is a ride service offered through a city. Each program has its own service area and requirements.'),
  shuttle: term('Senior shuttle', ['senior van', 'senior van program', 'senior shuttle program', 'senior transit'], 'A senior shuttle is a ride service for older adults. The program can confirm who may ride and where it goes.'),
  medical: term('Medical transportation', ['NEMT', 'non-emergency medical transport', 'non-emergency medical transportation'], 'Medical transportation provides rides to or from health care appointments when emergency care is not needed.'),
  oneSeat: term('One Seat Ride', ['One Seat', 'One-Seat Regional Ride'], 'One Seat Ride is a direct trip with no transfers. You stay in the same vehicle.'),

  // Eligibility
  certified: term('ADA paratransit certified', ['ADA eligibility', 'ADA eligible', 'ADA certified', 'ADA certification', 'ADA paratransit eligibility', 'ADA paratransit certification'], '“ADA paratransit certified” means a transit agency has formally approved someone to use paratransit service. The agency makes that decision.'),
  allTrips: term('Eligible for all trips', ['unconditional eligibility'], 'Eligible for all trips means the provider has approved the person to use the service without a separate eligibility review for each trip.'),
  someTrips: term('Eligible for some trips', ['conditional eligibility', 'eligible for some trips depending on your condition or the route'], 'Eligible for some trips means you may qualify depending on your condition or the route. The provider decides which trips qualify.'),
  temporary: term('Temporary eligibility', [], 'Temporary eligibility means approval to use a service for a limited time. The provider can confirm when that approval ends.'),
  assessment: term('Eligibility assessment', ['functional assessment', 'functional screening'], 'An eligibility assessment is an in-person visit or an online process the provider uses to decide whether you qualify.'),
  renewal: term('Eligibility renewal', ['recertification'], 'Eligibility renewal is the process of asking the provider to review and continue an existing approval.'),
  pca: term('Personal care attendant (PCA)', ['PCA', 'personal care attendant'], 'A personal care attendant (PCA) is someone who travels with you to help with your personal needs.'),
  companion: term('Companion', [], 'A companion is someone who travels with you.'),

  // Trip planning
  adaArea: term('ADA paratransit service area', ['ADA service area', 'ADA zone', 'ADA corridor'], 'The ADA paratransit service area generally includes places within three-quarters of a mile of a local bus route or a rail station. Some providers serve a wider area. The provider can confirm a specific address.'),
  area: term('Service area', ['coverage area', 'catchment area'], 'A service area is the geographic area where a provider offers rides.'),
  origin: term('Where you’re starting from', ['origin', 'trip origin', 'pickup location'], 'Where you’re starting from is the place where you want to be picked up.'),
  destination: term('Where you’re going', ['destination', 'trip destination', 'drop-off location'], 'Where you’re going is the place where you want to be dropped off.'),
  inquiry: term('Trip inquiry', ['trip request'], 'A trip inquiry means asking about transportation options. To arrange a ride, contact the provider.'),
  recurring: term('Recurring trip', ['subscription trip', 'standing order', 'automatically scheduled trip'], 'A recurring trip is a trip that repeats on a regular schedule, such as a ride to the same appointment every Monday.'),
  sameDay: term('Same-day trip', [], 'A same-day trip is a ride requested for the day you want to travel. The provider must confirm availability.'),
  advance: term('Trip scheduled in advance', ['advance reservation', 'advance reservation trip'], 'A trip scheduled in advance is a ride arranged with the provider ahead of the time you want to travel. The provider can tell you how much notice it needs.'),
  curb: term('Curb-to-curb service', ['curb-to-curb'], 'With curb-to-curb service, the driver picks you up and drops you off at the curb.'),
  door: term('Door-to-door service', ['door-to-door'], 'With door-to-door service, the driver comes to your door.'),
  throughDoor: term('Door-through-door service', ['door-through-door'], 'With door-through-door service, the driver helps you from inside your home.'),
  missed: term('Missed trip', ['no-show'], 'A missed trip is a scheduled ride the rider did not take. The provider can explain its missed-trip policy.'),
  shared: term('Shared ride', [], 'On a shared ride, other riders may travel in the same vehicle with you.'),
  transfer: term('Transfer or connection', ['transfer', 'connection', 'intermodal transfer'], 'A transfer or connection means changing vehicles during a trip.'),
  cancellation: term('Cancellation deadline', ['cancellation window'], 'A cancellation deadline is the latest time the provider asks you to cancel a scheduled ride.'),
  cost: term('Cost for the ride', ['fare', 'cost'], 'The cost for the ride is the amount you pay to take the trip.'),

  // Vehicles and accessibility
  vehicle: term('Wheelchair-accessible vehicle', ['WAV'], 'A wheelchair-accessible vehicle is designed so a rider can board and travel while using a wheelchair.'),
  ambulatory: term('Can board without a wheelchair or mobility device', ['ambulatory', 'ambulatory rider'], 'This describes a rider who can board without a wheelchair or mobility device.'),
  device: term('Wheelchair or mobility device', ['mobility device', 'mobility aid', 'assistive device'], 'A wheelchair or mobility device helps someone move around. Examples include a wheelchair, walker, or cane.'),
  animal: term('Service animal', [], 'A service animal is trained to do work or perform tasks for a person with a disability.'),

  // People
  senior: term('Older adult', ['senior', 'senior rider', 'elderly', 'the elderly'], 'An older adult may also be called a senior. Each transportation program sets its own age requirements.'),
  disability: term('Person with a disability', ['handicapped', 'differently abled', 'special needs'], 'A person with a disability may have a physical, sensory, intellectual, or other disability. Each transportation program has its own requirements.'),
  rider: term('Rider', ['transit rider', 'passenger'], 'A rider is someone taking a trip. Someone on board may also be called a passenger.'),
  caregiver: term('Caregiver', [], 'A caregiver is someone who helps another person with their care. A caregiver can ask about transportation on someone else’s behalf.'),
  accessible: term('Rider who needs accessible transportation', ['disadvantaged traveler'], 'A rider who needs accessible transportation needs a service or feature that helps them make the trip.'),

  // OPTIMAT
  referral: term('Trip referral or recommendation', ['trip referral', 'trip recommendation', 'recommendation', 'OPTIMAT output'], 'A trip referral or recommendation points you to a provider that may meet your needs. Contact the provider to arrange the ride.'),
  user: term('OPTIMAT user', ['inquirer', 'OPTIMAT tool user'], 'An OPTIMAT user is someone asking about transportation, for themselves or for someone else.'),
  oneCall: term('One Call, One Click', ['OCOC'], 'One Call, One Click is the program people contact for transportation information. OPTIMAT is the tool that supports those inquiries.'),
};

// Only interpret values from the routing-type field. Preserve unfamiliar provider descriptions.
export function riderRoutingDescription(value: unknown): string {
  if (typeof value !== 'string') return '';
  const raw = value.trim();
  const key = raw.toLowerCase().replace(/[\s_-]+/g, ' ').replace(/ service$/, '');
  switch (key) {
    case 'fixed route': case 'fixed routes': case 'fixed route transit': return guide.fixedRoute.label;
    case 'curb to curb': return guide.curb.definition;
    case 'door to door': return guide.door.definition;
    case 'door through door': return guide.throughDoor.definition;
    default: return raw;
  }
}

export function riderProgramName(name: unknown): string {
  if (typeof name !== 'string') return '';
  return /^one[ -]seat(?: regional)? ride$/i.test(name.trim()) ? guide.oneSeat.label : name;
}
