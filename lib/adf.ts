/**
 * Extract plain text from Jira ADF (Atlassian Document Format) or string bodies.
 */
export function adfToPlainText(node: unknown): string {
  if (node == null) return "";
  if (typeof node === "string") return node.trim();

  if (Array.isArray(node)) {
    return node.map(adfToPlainText).filter(Boolean).join("\n").trim();
  }

  if (typeof node !== "object") return String(node);

  const obj = node as Record<string, unknown>;

  if (typeof obj.text === "string") {
    return obj.text;
  }

  const type = obj.type as string | undefined;
  const content = obj.content;

  if (!content) {
    if (type === "hardBreak") return "\n";
    return "";
  }

  const inner = adfToPlainText(content);

  if (type === "paragraph" || type === "heading" || type === "blockquote") {
    return `${inner}\n`;
  }
  if (type === "listItem") {
    return `• ${inner.replace(/\n+/g, " ").trim()}\n`;
  }
  if (type === "codeBlock") {
    return `${inner}\n`;
  }

  return inner;
}

const HIGHLIGHT_PATTERNS: Array<{ label: string; re: RegExp }> = [
  { label: "PR", re: /\b(pull\s*request|pr[#:\s-]?\d*|merged?\s+pr|github\.com\/.+\/pull)\b/i },
  { label: "DML/SQL", re: /\b(dml|sql\s+script|migration|liquibase|flyway|executed?\s+script)\b/i },
  { label: "QA", re: /\b(qa\s+update|qa\s+pass|qa\s+fail|ready\s+for\s+qa|in\s+qa)\b/i },
  { label: "Testing", re: /\b(test(ed|ing)?|unit\s+test|e2e|regression|uat)\b/i },
];

export function detectCommentHighlights(text: string): string[] {
  return HIGHLIGHT_PATTERNS.filter(({ re }) => re.test(text)).map(({ label }) => label);
}
