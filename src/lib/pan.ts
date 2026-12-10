export const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
export function maskPan(pan: string | null | undefined): string {
  if (!pan) return "—";
  return pan.length === 10 ? `${pan.slice(0, 2)}XXXXX${pan.slice(7)}` : "XXXXXXXXXX";
}
