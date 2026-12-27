export type FlashcardSide = 'front' | 'back';

const MARKER_PATTERN = /<!--\s*mynary\s*[:_-]\s*(front|question|prompt|back|answer|reverse)\s*[:_-]\s*(start|end|begin|close|open|stop)\s*-->/giu;

export function extractFlashcardSide(markdown: string, side: FlashcardSide): string | undefined {
	const markers = [...markdown.matchAll(MARKER_PATTERN)];
	const aliases = side === 'front' ? ['front', 'question', 'prompt'] : ['back', 'answer', 'reverse'];
	const start = markers.find((marker) => aliases.includes((marker[1] ?? '').toLocaleLowerCase()) && isOpening(marker[2] ?? ''));
	if (!start || start.index === undefined) return undefined;
	const end = markers.find((marker) => marker.index !== undefined && marker.index > start.index && aliases.includes((marker[1] ?? '').toLocaleLowerCase()) && isClosing(marker[2] ?? ''));
	if (!end || end.index === undefined) return undefined;
	const startEnd = start.index + start[0].length;
	return markdown.slice(startEnd, end.index).trim() || undefined;
}

export function hasFlashcardSide(markdown: string, side: FlashcardSide): boolean {
	const aliases = side === 'front' ? ['front', 'question', 'prompt'] : ['back', 'answer', 'reverse'];
	return [...markdown.matchAll(MARKER_PATTERN)].some((marker) => aliases.includes((marker[1] ?? '').toLocaleLowerCase()) && isOpening(marker[2] ?? ''));
}

export function replaceFlashcardSide(markdown: string, side: FlashcardSide, content: string): string | undefined {
	const markers = [...markdown.matchAll(MARKER_PATTERN)];
	const aliases = side === 'front' ? ['front', 'question', 'prompt'] : ['back', 'answer', 'reverse'];
	const start = markers.find((marker) => aliases.includes((marker[1] ?? '').toLocaleLowerCase()) && isOpening(marker[2] ?? ''));
	if (!start || start.index === undefined) return undefined;
	const end = markers.find((marker) => marker.index !== undefined && marker.index > start.index && aliases.includes((marker[1] ?? '').toLocaleLowerCase()) && isClosing(marker[2] ?? ''));
	if (!end || end.index === undefined) return undefined;
	const startEnd = start.index + start[0].length;
	const trimmed = content.trim();
	return `${markdown.slice(0, startEnd)}\n${trimmed}\n${markdown.slice(end.index)}`;
}

export function replaceNotesSection(markdown: string, notes: string): string {
	const trimmed = notes.trim();
	const pattern = /^##\s+Notes\s*\r?\n[\s\S]*$/imu;
	const section = `## Notes\n${trimmed ? `${trimmed}\n` : ''}`;
	if (pattern.test(markdown)) return markdown.replace(pattern, section);
	return `${markdown.trimEnd()}\n\n${section}`;
}

function isOpening(value: string) { return value.toLocaleLowerCase() === 'start' || value.toLocaleLowerCase() === 'begin' || value.toLocaleLowerCase() === 'open'; }
function isClosing(value: string) { return value.toLocaleLowerCase() === 'end' || value.toLocaleLowerCase() === 'close' || value.toLocaleLowerCase() === 'stop'; }
