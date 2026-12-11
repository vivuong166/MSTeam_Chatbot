/** Parses the syntax supplied for the current course-condition snapshot.
 * It preserves the original text and never repairs malformed expressions.
 * An unmarked course is a prior course under the user's confirmed convention.
 */
export type ConditionRelation = "prerequisite" | "concurrent" | "prior" | "unknown";

export type ConditionNode =
  | { kind: "course"; code: string; relation: ConditionRelation }
  | { kind: "and" | "or"; children: ConditionNode[] }
  | { kind: "group"; child: ConditionNode; relation: ConditionRelation };

export type ParseConditionResult =
  | { ok: true; raw: string; expression: ConditionNode }
  | { ok: false; raw: string; error: { code: string; message: string; offset: number } };

const MAX_LENGTH = 4096;
const MAX_DEPTH = 32;
const MAX_NODES = 2000;
const COURSE_CODE = /^\d*[A-Za-z]{2,10}\d{3,6}[A-Za-z]?/;

class ParseError extends Error {
  constructor(readonly code: string, message: string, readonly offset: number) {
    super(message);
  }
}

class Reader {
  private offset = 0;
  private nodes = 0;
  constructor(private readonly raw: string) {}

  parse(): ConditionNode {
    this.skipWhitespace();
    if (this.offset === this.raw.length) this.fail("EMPTY", "Điều kiện trống");
    const result = this.conjunction(0);
    this.skipWhitespace();
    if (this.offset !== this.raw.length) this.fail("UNEXPECTED_TOKEN", "Ký hiệu hoặc toán tử không hợp lệ");
    return result;
  }

  private conjunction(depth: number): ConditionNode {
    const children = [this.disjunction(depth)];
    while (this.take(",")) children.push(this.disjunction(depth));
    return children.length === 1 ? children[0] : this.node({ kind: "and", children });
  }

  private disjunction(depth: number): ConditionNode {
    const children = [this.term(depth)];
    while (this.take("/")) children.push(this.term(depth));
    return children.length === 1 ? children[0] : this.node({ kind: "or", children });
  }

  private term(depth: number): ConditionNode {
    this.skipWhitespace();
    if (this.take("(")) {
      if (depth >= MAX_DEPTH) this.fail("TOO_DEEP", "Biểu thức lồng quá nhiều cấp");
      const child = this.conjunction(depth + 1);
      if (!this.take(")")) this.fail("MISSING_CLOSE", "Thiếu dấu đóng ngoặc");
      return this.node({ kind: "group", child, relation: this.marker("unknown") });
    }

    this.skipWhitespace();
    const match = this.raw.slice(this.offset).match(COURSE_CODE);
    if (!match) this.fail("EXPECTED_COURSE", "Cần mã học phần hoặc nhóm điều kiện");
    this.offset += match![0].length;
    // Reject a valid-looking prefix of a malformed or unknown identifier.
    const next = this.raw[this.offset];
    if (next && /[A-Za-z0-9_?]/.test(next)) this.fail("INVALID_CODE", "Mã học phần không xác định");
    return this.node({ kind: "course", code: match![0].toUpperCase(), relation: this.marker("prior") });
  }

  private marker(unmarked: ConditionRelation): ConditionRelation {
    this.skipWhitespace();
    const symbol = this.raw[this.offset];
    if (symbol !== "!" && symbol !== "=") return unmarked;
    this.offset++;
    this.skipWhitespace();
    if (this.raw[this.offset] === "!" || this.raw[this.offset] === "=") {
      this.fail("MULTIPLE_MARKERS", "Một điều kiện có nhiều ký hiệu loại quan hệ");
    }
    return symbol === "!" ? "prerequisite" : "concurrent";
  }

  private take(symbol: string): boolean {
    this.skipWhitespace();
    if (this.raw[this.offset] !== symbol) return false;
    this.offset++;
    return true;
  }

  private skipWhitespace(): void {
    while (this.offset < this.raw.length && /\s/.test(this.raw[this.offset])) this.offset++;
  }

  private node<T extends ConditionNode>(node: T): T {
    this.nodes++;
    if (this.nodes > MAX_NODES) this.fail("TOO_MANY_NODES", "Biểu thức có quá nhiều thành phần");
    return node;
  }

  private fail(code: string, message: string): never {
    throw new ParseError(code, message, this.offset);
  }
}

export function parseCondition(raw: string): ParseConditionResult {
  if (typeof raw !== "string") {
    throw new TypeError("Condition text must be a string");
  }
  if (raw.length > MAX_LENGTH) {
    return { ok: false, raw, error: { code: "TOO_LONG", message: "Điều kiện quá dài", offset: MAX_LENGTH } };
  }
  try {
    return { ok: true, raw, expression: new Reader(raw).parse() };
  } catch (error) {
    if (!(error instanceof ParseError)) throw error;
    return { ok: false, raw, error: { code: error.code, message: error.message, offset: error.offset } };
  }
}
