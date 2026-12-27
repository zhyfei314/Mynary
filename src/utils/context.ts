/**
 * Reading-context capture and cloze deletion helpers.
 */

export interface LookupContext {
	sentence: string;
	sourceNotePath: string;
	sourceNoteLink: string;
}

/**
 * Extracts the surrounding sentence containing the selected range.
 * Caps output length cleanly to avoid capturing an entire wall of text.
 */
export function extractSurroundingSentence(text: string, selectionStart: number, selectionEnd: number, maxLength = 300): string {
	if (!text) return '';
	const start = Math.max(0, Math.min(selectionStart, text.length));
	const end = Math.max(start, Math.min(selectionEnd, text.length));

	let left = start;
	while (left > 0) {
		const ch = text[left - 1]!;
		if (ch === '\n' || ch === '\r' || ch === '.' || ch === '!' || ch === '?' || ch === '。' || ch === '！' || ch === '？') break;
		left--;
	}
	let right = end;
	while (right < text.length) {
		const ch = text[right]!;
		if (ch === '\n' || ch === '\r') break;
		right++;
		if (ch === '.' || ch === '!' || ch === '?' || ch === '。' || ch === '！' || ch === '？') break;
	}

	const sentence = text.slice(left, right).replace(/\s+/g, ' ').trim();
	if (sentence.length <= maxLength) return sentence;
	const relStart = Math.max(0, start - left);
	const half = Math.floor(maxLength / 2);
	const sliceLeft = Math.max(0, relStart - half);
	const sliceRight = Math.min(sentence.length, sliceLeft + maxLength);
	const prefix = sliceLeft > 0 ? '…' : '';
	const suffix = sliceRight < sentence.length ? '…' : '';
	return `${prefix}${sentence.slice(sliceLeft, sliceRight).trim()}${suffix}`;
}

/**
 * Replaces the target word in a sentence with Anki/Mynary cloze syntax `{{c1::word}}`.
 */
export function buildClozeSentence(sentence: string, word: string): string {
	const cleanSentence = sentence.trim();
	const cleanWord = word.trim();
	if (!cleanSentence || !cleanWord) return '';
	const escaped = cleanWord.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	const boundary = new RegExp(`\\b(${escaped})\\b`, 'i');
	if (boundary.test(cleanSentence)) {
		return cleanSentence.replace(boundary, '{{c1::$1}}');
	}
	const plain = new RegExp(`(${escaped})`, 'i');
	if (plain.test(cleanSentence)) {
		return cleanSentence.replace(plain, '{{c1::$1}}');
	}
	return `${cleanSentence} ({{c1::${cleanWord}}})`;
}

/**
 * Formats cloze text for the front (hidden blanks) or back (revealed highlight).
 */
export function renderClozeSide(markdown: string, side: 'front' | 'back'): string {
	return markdown.replace(/\{\{c\d+::([^}:]+)(?:::([^}]+))?\}\}/gi, (_m, answer: string, hint?: string) => {
		if (side === 'front') return hint ? `[${hint}]` : '[…]';
		return `**${answer}**`;
	});
}

export function hasClozeMarkup(markdown: string): boolean {
	return /\{\{c\d+::[^}]+\}\}/i.test(markdown);
}
