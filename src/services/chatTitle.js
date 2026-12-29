export const CHAT_TITLE_MAX_CHARS = 30;

/**
 * Build a fallback chat title from the first user message.
 *
 * The ellipsis is appended only when the message actually has to be truncated.
 * Array.from keeps astral Unicode characters (e.g. emoji) intact at the cut.
 */
export function buildFallbackTitle(message) {
    const text = String(message ?? '').trim();
    const chars = Array.from(text);

    if (chars.length <= CHAT_TITLE_MAX_CHARS) return text;

    return `${chars.slice(0, CHAT_TITLE_MAX_CHARS).join('')}...`;
}
