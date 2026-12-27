import type { DictionaryEntry } from '../types';
import type { VocabularyCard } from './vocabulary';

export function vocabularyCardFrontmatter(card: VocabularyCard) {
	return {
		'mynary-vocabulary-id': card.id,
		'mynary-sense-index': card.senseIndex ?? null,
		'mynary-language': card.entry.language,
		'mynary-deck': card.deck,
		'mynary-status': card.status,
		'mynary-added-at': card.addedAt,
		'mynary-due-at': card.dueAt,
		'mynary-last-reviewed-at': card.lastReviewedAt ?? null,
		'mynary-first-reviewed-at': card.firstReviewedAt ?? null,
		'mynary-buried-until': card.buriedUntil ?? null,
		'mynary-interval-days': card.intervalDays,
		'mynary-ease': card.ease,
		'mynary-repetitions': card.repetitions,
		'mynary-learning-step': card.learningStep ?? null,
		'mynary-fsrs-stability': card.fsrsStability ?? null,
		'mynary-fsrs-difficulty': card.fsrsDifficulty ?? null,
		'mynary-fsrs-state': card.fsrsState ?? null,
		'mynary-fsrs-elapsed-days': card.fsrsElapsedDays ?? null,
		'mynary-fsrs-scheduled-days': card.fsrsScheduledDays ?? null,
		'mynary-fsrs-lapses': card.fsrsLapses ?? null,
	};
}

export function addVocabularyFrontmatter(markdown: string, card: VocabularyCard) {
	const fields = vocabularyCardFrontmatter(card);
	const frontmatter = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u);
	if (!frontmatter || frontmatter.index !== 0) return `---\n${Object.entries(fields).map(([key, value]) => `${key}: ${JSON.stringify(value)}`).join('\n')}\n---\n\n${markdown}`;
	let existing = frontmatter[1] ?? '';
	const additions: string[] = [];
	for (const [key, value] of Object.entries(fields)) {
		const line = `${key}: ${JSON.stringify(value)}`;
		const fieldPattern = new RegExp(`^${key}:.*$`, 'mu');
		if (fieldPattern.test(existing)) existing = existing.replace(fieldPattern, line);
		else additions.push(line);
	}
	const updatedFrontmatter = [existing, ...additions].filter(Boolean).join('\n');
	const afterFrontmatter = markdown.slice(frontmatter[0].length);
	return `---\n${updatedFrontmatter}\n---\n${afterFrontmatter}`;
}

export function readFrontmatterString(markdown: string, key: string) {
	const frontmatter = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u)?.[1];
	const line = frontmatter?.split(/\r?\n/u).find((item) => item.startsWith(`${key}:`));
	if (!line) return undefined;
	const value = line.slice(key.length + 1).trim();
	try {
		const parsed: unknown = JSON.parse(value);
		return typeof parsed === 'string' ? parsed : undefined;
	} catch {
		return value || undefined;
	}
}

export function readFrontmatterNumber(markdown: string, key: string) {
	const value = readFrontmatterString(markdown, key);
	if (value === undefined) {
		const frontmatter = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u)?.[1];
		const raw = frontmatter?.split(/\r?\n/u).find((item) => item.startsWith(`${key}:`))?.slice(key.length + 1).trim();
		if (raw === undefined || raw === 'null' || raw === '') return undefined;
		const parsed = Number(raw);
		return Number.isFinite(parsed) ? parsed : undefined;
	}
	const parsed = Number(value);
	return Number.isFinite(parsed) ? parsed : undefined;
}

export function mergeLegacyFlashcardData(entry: DictionaryEntry, markdown: string): DictionaryEntry {
	const originalMeaning = legacyField(markdown, 1, 'Context');
	const oldExamples = [...legacyList(legacyField(markdown, 2, 'Collocations/Phrase')), ...legacyList(legacyField(markdown, 4, 'Example'))];
	const oldSynonyms = legacyList(legacyField(markdown, 3, 'Word Family')).flatMap((item) => item.split(/[,;]+/u).map((part) => part.trim()).filter(Boolean));
	const ipa = markdown.match(/(?:###\s*Pronunciation\s*\n|\*\*IPA:\*\*\s*)([^\n]+)/iu)?.[1]?.trim();
	const meanings = entry.meanings.map((meaning) => ({ ...meaning, definitions: meaning.definitions.map((definition) => ({ ...definition, examples: [...definition.examples] })) }));
	if (originalMeaning) {
		const existingDefinition = meanings.flatMap((meaning) => meaning.definitions).find((definition) => definition.text.trim().toLocaleLowerCase() === originalMeaning.trim().toLocaleLowerCase());
		if (existingDefinition) existingDefinition.examples = uniqueText([...existingDefinition.examples, ...oldExamples]);
		else meanings.push({ definitions: [{ text: originalMeaning, examples: uniqueText(oldExamples) }] });
	} else if (oldExamples.length && meanings[0]?.definitions[0]) {
		const firstDefinition = meanings[0].definitions[0];
		firstDefinition.examples = uniqueText([...firstDefinition.examples, ...oldExamples]);
	}
	if (!meanings.length && originalMeaning) meanings.push({ definitions: [{ text: originalMeaning, examples: uniqueText(oldExamples) }] });
	const phonetics = ipa && !entry.phonetics.some((item) => item.text === ipa) ? [...entry.phonetics, { text: ipa }] : entry.phonetics;
	return { ...entry, meanings, phonetics, synonyms: uniqueText([...entry.synonyms, ...oldSynonyms]) };
}

function legacyField(markdown: string, index: number, label: string) {
	const marker = new RegExp(`\\*\\*${index}\\.\\s*${label.replaceAll('/', '\\/')}\\*\\*`, 'iu');
	const match = marker.exec(markdown);
	if (!match || match.index === undefined) return '';
	const start = match.index + match[0].length;
	const tail = markdown.slice(start);
	const nextField = tail.search(/\n\s*\*\*\d+\./u);
	const notes = tail.search(/\n\s*##\s+Notes\b/iu);
	const end = [nextField, notes].filter((value) => value >= 0).sort((a, b) => a - b)[0] ?? tail.length;
	return tail.slice(0, end).replace(/^\s*\n/u, '').trim();
}

function legacyList(value: string) {
	return value.split(/\r?\n/u).map((line) => line.replace(/^\s*(?:[-*+]\s+|\d+[.)]\s+|>\s*)/u, '').trim()).filter(Boolean);
}

function uniqueText(values: string[]) {
	const seen = new Set<string>();
	return values.filter((value) => {
		const key = value.trim().toLocaleLowerCase();
		if (!key || seen.has(key)) return false;
		seen.add(key);
		return true;
	});
}

export function extractLegacyNotes(markdown: string) {
	const match = /^##\s+Notes\s*\r?\n([\s\S]*)$/imu.exec(markdown);
	return match?.[1]?.trim() ?? '';
}
