/** A location's street, city and state, with its ZIP code kept apart. */
export interface Address {
  address: string;
  postalCode: string | null;
}

export type AddressCheck =
  | ({ result: "verified" } & Address)
  | { result: "not found" }
  | { result: "unclear"; matches: string[] }
  | { result: "unavailable" };

const CENSUS_URL = "https://geocoding.geo.census.gov/geocoder/locations/onelineaddress";
const DIRECTIONS = /^(N|S|E|W|NE|NW|SE|SW|US)$/;

/**
 * Looks an address up with the US Census Bureau, which is free and needs no key.
 * It knows which numbers each street has, not which buildings or stores are there.
 */
export async function checkAddress(input: Address): Promise<AddressCheck> {
  const { address, postalCode } = splitAddress(input);
  const query = new URLSearchParams({
    address: [address, postalCode].filter(Boolean).join(", "),
    benchmark: "Public_AR_Current",
    format: "json",
  });
  let found: string[];
  try {
    const response = await fetch(`${CENSUS_URL}?${query}`, { signal: AbortSignal.timeout(10_000) });
    if (!response.ok) throw new Error(`it answered ${response.status}`);
    const body = (await response.json()) as {
      result: { addressMatches: { matchedAddress: string }[] };
    };
    found = body.result.addressMatches.map((match) => match.matchedAddress);
  } catch (error) {
    console.error("Couldn't check an address:", error);
    return { result: "unavailable" };
  }

  const matches = [...new Set(found)].map(readMatch);
  const match =
    matches.length === 1 ? matches[0] : matches.find((each) => each.postalCode === postalCode);
  if (match) return { result: "verified", ...match };
  if (matches.length === 0) return { result: "not found" };
  return {
    result: "unclear",
    matches: matches.slice(0, 5).map((each) => `${each.address} ${each.postalCode}`),
  };
}

/** Moves a ZIP code at the end of the address to where it belongs. */
export function splitAddress({ address, postalCode }: Address): Address {
  const [, start, zip] =
    address.match(/^(.+?)[\s,]+(\d{5})(?:-\d{4})?(?:[\s,]+(?:USA?|United States))?$/i) ?? [];
  return start && zip ? { address: start, postalCode: postalCode ?? zip } : { address, postalCode };
}

/** Reads a match such as "350 5TH AVE, NEW YORK, NY, 10118". */
function readMatch(match: string): Address {
  const parts = match.split(", ");
  const postalCode = parts.pop() ?? null;
  const state = parts.pop() ?? "";
  const words = parts.join(", ").replace(/[^\s,]+/g, (word) =>
    DIRECTIONS.test(word) ? word : word[0] + word.slice(1).toLowerCase(),
  );
  return { address: `${words}, ${state}`, postalCode };
}
