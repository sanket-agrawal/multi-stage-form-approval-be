/**
 * Strip HTML tags from a string.
 * Uses a regex to remove all angle-bracket delimited content.
 */
function stripHtmlTags(value: string): string {
  return value.replace(/<[^>]*>/g, "");
}

/**
 * Sanitize a string input: trim whitespace and strip HTML tags.
 * Safe for use in Zod `.transform()` pipelines.
 */
export function sanitizeString(value: string): string {
  return stripHtmlTags(value.trim());
}
