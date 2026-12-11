import { parseCatalogQuestion } from "../services/csvCatalog";
import { normalizeProgramText } from "../services/programCatalog";
import type { IntentRoute } from "./intentRouter";

export function bareCourseSelection(text: string): string | undefined {
  const match = text.trim().match(/^(?:(?:môn|mon|học phần|hoc phan)\s+)?(\d*[a-z]{2,10}\d{3,6}[a-z]?)\s*[?.!]*$/i);
  return match?.[1].toUpperCase();
}

export function asksAboutCurrentCourse(text: string, route: IntentRoute): boolean {
  if (route.courseCodes.length || route.excludedRequest || ["outside", "greeting", "availability", "eligibility"].includes(route.kind)) return false;
  const normalized = normalizeProgramText(text);
  const explicitReference = /\b(?:mon (?:nay|do|ay|vua hoi)|hoc phan (?:nay|do|ay)|no)\b/.test(normalized);
  const shortTree = /\b(?:ve cay|cay phu thuoc|cay dieu kien|so do)\b/.test(normalized) &&
    !/\b(?:chuong trinh|module|mo dun)\b/.test(normalized);
  const question = text.replace(/^(?:\/csv(?=\s|$)|csv:)\s*/i, "");
  return explicitReference || shortTree || parseCatalogQuestion(question).followUp || route.kind === "follow_up" || route.kind === "reverse";
}

/** Add the resolved code while preserving the original question's direction and fields. */
export function withCourseContext(question: string, code: string): string {
  const normalized = normalizeProgramText(question);
  if (/\btruoc\b/.test(normalized) && /\b(?:can hoc|hoc gi|hoc mon gi|can mon|can hoc mon)\b/.test(normalized) &&
      !/\b(?:mon nao can|la dieu kien cua|la tien quyet cua)\b/.test(normalized)) {
    const depth = normalized.match(/\b\d+\s+tang\b/)?.[0];
    return `Điều kiện học của ${code}${depth ? ` ${depth}` : /\b(?:gian tiep|nhieu tang)\b/.test(normalized) ? " nhiều tầng" : ""}`;
  }
  return `${question.trim()} ${code}`;
}

export function explicitScope(text: string): "all" | "relative" | "named" | undefined {
  const normalized = normalizeProgramText(text);
  if (/\bkhong loc\b/.test(normalized)) return "all";
  if (/\b(?:chuong trinh|module|mo dun|khoi kien thuc)\b/.test(normalized)) {
    return /\b(?:cua em|cua toi|cua minh|da chon|cua ban)\b/.test(normalized) ||
      /\b(?:trong chuong trinh|trong module|trong mo dun)\s*$/.test(normalized) ? "relative" : "named";
  }
  if (/\b(?:toan bo|tat ca)\b/.test(normalized)) return "all";
  return undefined;
}

export function scopeChoice(text: string): "selected" | "all" | undefined {
  const normalized = normalizeProgramText(text);
  if (/^(?:1|da chon|cua em|cua toi|cua minh|(?:(?:theo|trong) )?(?:chuong trinh|nganh|module|mo dun)(?: (?:cua )?(?:em|toi|minh)| da chon)?)$/.test(normalized)) return "selected";
  if (/^(?:2|(?:(?:theo|trong) )?(?:toan bo|tat ca)(?: (?:csv|cac mon|hoc phan))?|khong loc)$/.test(normalized)) return "all";
  return undefined;
}
