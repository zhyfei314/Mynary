/**
 * Extracts unique candidate words from a pasted list or raw note text.
 */
export function parseWordList(raw: string): string[] {
	const tokens = raw.split(/[\r\n,;\t]+/u).map((item) => item.trim()).filter(Boolean);
	const seen = new Set<string>();
	const result: string[] = [];
	for (const token of tokens) {
		const cleaned = token.replace(/^[-*•\d.)\s]+/u, '').trim();
		const key = cleaned.toLocaleLowerCase();
		if (cleaned.length < 2 || seen.has(key)) continue;
		seen.add(key);
		result.push(cleaned);
	}
	return result;
}

/**
 * Scans Markdown text for unique unknown words not already in the user's vocabulary set.
 */
export function extractUnknownWords(markdown: string, knownWords: Set<string>): string[] {
	const stripped = markdown
		.replace(/^---[\s\S]*?---/u, ' ')
		.replace(/```[\s\S]*?```/g, ' ')
		.replace(/`[^`]*`/g, ' ')
		.replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
		.replace(/!\[\[[^\]]*\]\]/g, ' ')
		.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_m, target: string, alias?: string) => alias || target)
		.replace(/https?:\/\/\S+/g, ' ');
	const seen = new Set<string>();
	const result: string[] = [];
	for (const match of stripped.matchAll(/\p{L}[\p{L}'’-]{2,}/gu)) {
		const word = match[0];
		const key = word.toLocaleLowerCase();
		if (seen.has(key) || knownWords.has(key)) continue;
		seen.add(key);
		result.push(word);
	}
	return result;
}
