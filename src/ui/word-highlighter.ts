import type { VocabularyCard, VocabularyStatus } from '../services/vocabulary';

const SKIP_TAGS = new Set(['CODE', 'PRE', 'A', 'SCRIPT', 'STYLE', 'TEXTAREA', 'INPUT', 'BUTTON', 'MARK']);

/**
 * Builds a lowercase word -> status lookup map for fast reading-mode highlighting.
 */
export function buildVocabularyStatusMap(cards: VocabularyCard[]): Map<string, VocabularyStatus> {
	const map = new Map<string, VocabularyStatus>();
	const rank: Record<VocabularyStatus, number> = { known: 3, review: 2, learning: 1, suspended: 0 };
	for (const card of cards) {
		const word = card.entry.word.trim().toLocaleLowerCase();
		if (word.length < 2 || card.status === 'suspended') continue;
		const existing = map.get(word);
		if (!existing || rank[card.status] > rank[existing]) {
			map.set(word, card.status);
		}
	}
	return map;
}

/**
 * Highlights words in a rendered Markdown container using subtle color-coded spans.
 */
export function highlightKnownWordsInElement(container: HTMLElement, statusMap: Map<string, VocabularyStatus>, onLookup?: (word: string) => void): void {
	if (!statusMap.size) return;
	const doc = container.ownerDocument;
	const walker = doc.createTreeWalker(container, NodeFilter.SHOW_TEXT);
	const textNodes: Text[] = [];
	let current = walker.nextNode();
	while (current) {
		if (current.nodeType === Node.TEXT_NODE && current.nodeValue?.trim()) {
			const parent = current.parentElement;
			if (parent && !shouldSkipElement(parent)) {
				textNodes.push(current as Text);
			}
		}
		current = walker.nextNode();
	}

	const wordPattern = /\p{L}[\p{L}'’-]{1,}/gu;
	for (const node of textNodes) {
		const text = node.nodeValue ?? '';
		wordPattern.lastIndex = 0;
		const matches: Array<{ start: number; end: number; word: string; status: VocabularyStatus }> = [];
		let match: RegExpExecArray | null;
		while ((match = wordPattern.exec(text))) {
			const raw = match[0];
			const status = statusMap.get(raw.toLocaleLowerCase());
			if (!status) continue;
			matches.push({ start: match.index, end: match.index + raw.length, word: raw, status });
		}
		if (!matches.length) continue;

		const fragment = createFragment();
		let cursor = 0;
		for (const m of matches) {
			if (m.start > cursor) fragment.appendChild(doc.createTextNode(text.slice(cursor, m.start)));
			const span = createSpan({
				cls: `mynary-word-highlight is-${m.status}`,
				text: m.word,
				attr: { title: onLookup ? `Look up “${m.word}” · ${m.status === 'known' ? 'known' : m.status === 'review' ? 'needs review' : 'learning'}` : m.status === 'known' ? 'Known word' : m.status === 'review' ? 'Needs review' : 'Learning' },
			});
			if (onLookup) {
				span.classList.add('is-clickable');
				span.setAttribute('role', 'button');
				span.setAttribute('tabindex', '0');
				span.addEventListener('click', (event) => { event.preventDefault(); event.stopPropagation(); onLookup(m.word); });
				span.addEventListener('keydown', (event) => {
					if (event.key !== 'Enter' && event.key !== ' ') return;
					event.preventDefault();
					onLookup(m.word);
				});
			}
			fragment.appendChild(span);
			cursor = m.end;
		}
		if (cursor < text.length) fragment.appendChild(doc.createTextNode(text.slice(cursor)));
		node.replaceWith(fragment);
	}
}

function shouldSkipElement(el: HTMLElement): boolean {
	let node: HTMLElement | null = el;
	while (node) {
		if (SKIP_TAGS.has(node.tagName) || node.classList.contains('mynary-word-highlight')) return true;
		node = node.parentElement;
	}
	return false;
}
