/** User-confirmed interpretation of the snapshot's weekly duration notation. */
export type DurationParts = { credits: number; theory: number; exercise: number; practice: number; selfStudy: number };

const number = "(\\d+(?:[.,]\\d+)?)";
const durationPattern = new RegExp(`^\\s*${number}\\s*\\(\\s*${number}\\s*-\\s*${number}\\s*-\\s*${number}\\s*-\\s*${number}\\s*\\)\\s*$`);

export function parseDurationNotation(raw: string): DurationParts | undefined {
  const match = raw.match(durationPattern);
  if (!match) return undefined;
  const values = match.slice(1).map(value => Number(value.replace(",", ".")));
  if (values.some(value => !Number.isFinite(value) || value < 0)) return undefined;
  return { credits: values[0], theory: values[1], exercise: values[2], practice: values[3], selfStudy: values[4] };
}

export function describeDurationNotation(raw: string): string {
  const parts = parseDurationNotation(raw);
  if (!parts) return `Thời lượng gốc: ${raw || "chưa có"}. Chưa thể tách các thành phần từ ký hiệu này.`;
  return `Thời lượng ${raw}: ${parts.credits} tín chỉ học phần; ${parts.theory} tiết lý thuyết, ` +
    `${parts.exercise} ở phần bài tập, ${parts.practice} tiết thực hành và ${parts.selfStudy} tiết tự học trong một tuần.`;
}
