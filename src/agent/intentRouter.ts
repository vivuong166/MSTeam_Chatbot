import type { AgentIntent } from "../domain/agent";

const COURSE_CODE_PATTERN = /\b\d*[A-Za-z]{2,10}\d{3,6}[A-Za-z]?\b/g;
const OUTSIDE = /\b(viet (?:code|ma|chuong trinh)|lap trinh (?:cho|giup|mot|ung dung)|giai (?:thich|bai tap|bai toan)|lam bai tap|dinh nghia|(?:la gi|hoat dong (?:the nao|ra sao)|su dung nhu the nao)|lo trinh (?:hoc|ca nhan)|tu van (?:nghe nghiep|lo trinh))\b/i;
const GREETING = /^(?:xin chao|chao|hello|hi|hey)(?:\s+(?:bot|ban|tro ly))?[!.?\s]*$|^(?:bot|ban) (?:lam duoc gi|co the lam gi|giup duoc gi)[?.!\s]*$/;
const COURSE_TERMS = /\b(hoc phan|mon hoc|mon nao|mon nay|mon do|mon ay|tin chi|dieu kien|tien quyet|noi dung|muc tieu|hoc gi|chuong trinh|module|mo dun|khoi kien thuc)\b/i;
const DISCOVERY = /^(?:\/rag(?=\s|$)|(?:tim mon):)/i;
const CSV = /^(?:\/csv(?=\s|$)|csv:)/i;

export type RouteKind = "course" | "reverse" | "comparison" | "program" | "follow_up" |
  "availability" | "eligibility" | "greeting" | "outside" | "clarify";

export type IntentRoute = {
  intent: AgentIntent;
  kind: RouteKind;
  courseCodes: string[];
  searchQuery: string | null;
  /** Only this text may be sent to a course tool or model. */
  safeText: string;
  excludedRequest: boolean;
};

function normalize(text: string): string {
  return text.toLocaleLowerCase("vi-VN").normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d");
}

function codesIn(text: string): string[] {
  return [...new Set((text.match(COURSE_CODE_PATTERN) || []).map(code => code.toUpperCase()))];
}

function courseLike(text: string): boolean {
  const n = normalize(text);
  return codesIn(text).length > 0 || COURSE_TERMS.test(n) || CSV.test(n) || DISCOVERY.test(n);
}

function outsideRequest(text: string): boolean {
  const n = normalize(text);
  // Asking what a specific course is remains a catalog question, not general knowledge.
  if (/^(?:(?:mon|hoc phan)\s+)?\d*[a-z]{2,10}\d{3,6}[a-z]?\s+la\s+(?:mon\s+)?gi[?.!\s]*$/.test(n)) return false;
  if (/\b(?:viet\b.{0,30}\b(?:code|ma|chuong trinh)|(?:cho|tao|gui)\b.{0,25}\b(?:code|ham|function|script|chuong trinh)|lap trinh (?:cho|giup|mot|ung dung)|giai (?:bai tap|bai toan)|lam bai tap|dinh nghia|lo trinh (?:hoc|ca nhan)|tu van (?:nghe nghiep|lo trinh))\b/.test(n)) return true;
  if (/\bgiai thich\s+(?!(?:dieu kien|tien quyet|tin chi|muc tieu|noi dung)\b)/.test(n)) return true;
  // 'là gì' and 'giải thích' are valid when asking about a course field, not a free-form topic.
  if (/\b(?:dieu kien|tin chi|muc tieu|noi dung|hoc phan)\b.*\bla gi\b/.test(n) &&
      !/\bgiai thich (?:rest|api)\b/.test(n)) return false;
  return OUTSIDE.test(n.replace(/\bgiai thich\s+(?=(?:dieu kien|tien quyet|tin chi|muc tieu|noi dung)\b)/g, ""));
}

export class IntentRouter {
  route(text: string): IntentRoute {
    const original = text.trim();
    let safeText = original;
    let excludedRequest = false;
    const parts = original.split(/\s+(?:và|va|rồi|roi|and)\s+|[,;?!]+/i).map(x => x.trim()).filter(Boolean);
    if (parts.some(outsideRequest) || outsideRequest(original)) {
      const permitted = parts.filter(part => courseLike(part) && !outsideRequest(part));
      const prohibited = parts.filter(outsideRequest);
      if (permitted.length === 1 && prohibited.length > 0 && permitted.length + prohibited.length === parts.length) {
        safeText = permitted[0];
        excludedRequest = true;
      } else if (courseLike(original)) {
        return { intent: "general", kind: "clarify", courseCodes: [], searchQuery: null, safeText: "", excludedRequest: true };
      } else {
        return { intent: "general", kind: "outside", courseCodes: [], searchQuery: null, safeText: "", excludedRequest: false };
      }
    }
    const normalized = normalize(safeText);
    const courseCodes = codesIn(safeText);
    const base = { courseCodes, safeText, excludedRequest };
    if (GREETING.test(normalized)) return { ...base, intent: "general", kind: "greeting", searchQuery: null };
    if (/\b(?:ky nay|ky toi|dang)\b.*\b(?:mo lop|mo mon|hoc ky)|\b(?:mo lop|mo mon|hoc ky may|hoc ky nao)\b/.test(normalized))
      return { ...base, intent: "course_search", kind: "availability", searchQuery: null };
    if (/\b(?:em|toi|minh)\b.*\b(?:du dieu kien|dang ky duoc)\b/.test(normalized))
      return { ...base, intent: "course_search", kind: "eligibility", searchQuery: null };
    if (/\b(?:la (?:mon )?(?:dieu kien|tien quyet|hoc truoc|song hanh)(?: hoc truoc| tien quyet| song hanh| truoc| truc tiep| gian tiep| truc tiep va gian tiep)? (?:cua|cho)|dieu kien (?:cua|cho) (?:nhung |cac |tat ca )?mon nao|(?:mon|hoc phan) nao (?:can|yeu cau|co dieu kien|hoc sau|phu thuoc)|danh sach (?:mon|hoc phan) can|mo khoa (?:cac |nhung )?(?:hoc phan|mon)|hoc .* xong .* hoc duoc|hoc .{0,80} (?:roi|xong) .{0,60}hoc (?:tiep|nhung mon|mon nao|hoc phan nao))\b/.test(normalized))
      return { ...base, intent: "course_search", kind: "reverse", searchQuery: null };
    const asksForTree = /\b(?:ve|cay|so do|dependency)\b/.test(normalized) &&
      (/\b(?:phu thuoc|dieu kien|tien quyet|hoc truoc|dependency)\b/.test(normalized) || courseCodes.length > 0);
    if (asksForTree) return { ...base, intent: courseCodes.length > 1 ? "course_group_tree" : "course_dependency_tree", kind: "course", searchQuery: null };
    if (/\b(?:chuong trinh|module|mo dun|khoi kien thuc|bat buoc hay tu chon)\b/.test(normalized))
      return { ...base, intent: "course_search", kind: "program", searchQuery: null };
    if (/\b(?:so sanh|doi chieu)\b/.test(normalized) || courseCodes.length > 1 && !/\b(?:cay|so do|dependency)\b/.test(normalized))
      return { ...base, intent: "course_search", kind: "comparison", searchQuery: null };
    if (courseLike(safeText) || /\bhoc gi\b/.test(normalized)) {
      const followUp = !courseCodes.length && /\b(?:mon do|mon nay|mon ay|the con|vay con)\b/.test(normalized);
      return { ...base, intent: "course_search", kind: followUp ? "follow_up" : "course", searchQuery: courseCodes.length === 1 ? courseCodes[0] : safeText };
    }
    return { ...base, intent: "general", kind: "clarify", searchQuery: null };
  }
}

export const intentRouter = new IntentRouter();
