import { normalizeProgramText } from "../services/programCatalog";

/** Conservative screening at local API ingress, before writing raw requests. */
export function containsObviousSecret(text: string): boolean {
  const value = normalizeProgramText(text);
  return /\b(?:mat khau|password|passcode|ma otp|otp|api key|access token|bearer token|ma xac thuc)\b/.test(value);
}
