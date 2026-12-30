import { parseCatalogQuestion } from "../services/csvCatalog";
import { normalizeProgramText } from "../services/programCatalog";
import type { IntentRoute } from "./intentRouter";
import type { ChatMessage } from "../domain/chat";
import { containsObviousSecret } from "../utils/sensitiveInput";

export function isContextReset(text: string): boolean {
  const normalized = normalizeProgramText(text);
  return /^(?:xoa|quen|lam moi) (?:ngu canh|hoi thoai|phien)(?: hien tai)?$|^(?:bat dau|tao) (?:hoi thoai|phien) moi$/.test(normalized);
}

/** Share a small recent context, never crossing an explicit reset or sending obvious credentials. */
export function recentTurnsForUnderstanding(history: ChatMessage[]): ChatMessage[] {
  let reset = -1;
  history.forEach((message, index) => { if (message.role === "user" && isContextReset(message.content)) reset = index; });
  return history.slice(reset + 1).slice(-8).filter(message => {
    if ((message.role !== "user" && message.role !== "assistant") || typeof message.content !== "string" || message.content.length > 600) return false;
    return !containsObviousSecret(message.content);
  }).map(message => ({ role: message.role, content: message.content }));
}

/** Planner needs recent answers too; truncate them instead of discarding a long answer entirely. */
export function recentTurnsForPlanner(history: ChatMessage[]): ChatMessage[] {
  let reset = -1;
  history.forEach((message, index) => { if (message.role === "user" && isContextReset(message.content)) reset = index; });
  return history.slice(reset + 1).slice(-10).filter(message =>
    (message.role === "user" || message.role === "assistant") &&
    typeof message.content === "string" && !containsObviousSecret(message.content))
    .map(message => ({ role: message.role, content: message.content.slice(0, 1200) }));
}

export function bareCourseSelection(text: string): string | undefined {
  const match = text.trim().match(/^(?:(?:môn|mon|học phần|hoc phan)\s+)?(\d*[a-z]{2,10}\d{3,6}[a-z]?)\s*[?.!]*$/i);
  return match?.[1].toUpperCase();
}

/** Interpret a short answer only in the context of an outstanding direction question. */
export function directionChoice(text: string, code: string): "both" | "forward" | "reverse" | undefined {
  const n = normalizeProgramText(text);
  if (/^(?:3|ca hai|ca 2|hai|ca hai huong|cau hai|tat ca)$/.test(n)) return "both";
  if (/^(?:1|dieu kien|dieu kien de hoc|mon truoc|hoc truoc)$/.test(n)) return "forward";
  if (/^(?:2|mon sau|cac mon sau|mon can|mon lien quan)$/.test(n)) return "reverse";
  const c = code.toLowerCase();
  if (new RegExp(`^(?:cac |nhung )?(?:mon|hoc phan)(?: hoc)? (?:co|can|yeu cau) ${c}(?: trong dieu kien)?$`).test(n)) return "reverse";
  if (new RegExp(`^(?:dieu kien (?:de hoc |cua )|hoc truoc )${c}$`).test(n)) return "forward";
  return undefined;
}

/** Recognize a specific negative hypothetical without treating “chưa học” as absence. */
export function asksCoursesBlockedByAbsence(text: string, codes: string[]): boolean {
  if (codes.length !== 1) return false;
  const n = normalizeProgramText(text);
  const parts = n.split(new RegExp(`\\b${codes[0].toLowerCase()}\\b`));
  return parts.length === 2 && /\b(?:neu|gia su|truong hop)\b/.test(parts[0]) &&
    /\bkhong (?:the )?(?:hoc|dang ky)\b/.test(parts[0]) &&
    /\bkhong (?:the )?(?:hoc|dang ky)(?: duoc)?\b/.test(parts[1]) &&
    /\b(?:mon nao|hoc phan nao|mon gi|hoc phan gi)\b/.test(parts[1]);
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
