import { TFile, TFolder, type App } from 'obsidian';
import type { DictionaryEntry } from '../types';
import { extractFlashcardSide } from './flashcard-markers';
import { readFrontmatterNumber, readFrontmatterString } from './frontmatter-helpers';
import { mergeSyncedVocabularyCard, normalizeVocabulary, type VocabularyCard, type VocabularyStatus } from './vocabulary';

export async function importSyncedVocabularyNotes(app: App, existingCards: VocabularyCard[], vocabularyFolderPath: string, onlyPath?: string): Promise<{ cards: VocabularyCard[]; changed: boolean }> {
	const root = `${vocabularyFolderPath.replace(/\/+$/u, '')}/`;
	const folder = app.vault.getAbstractFileByPath(root.slice(0, -1));
	if (!(folder instanceof TFolder)) return { cards: existingCards, changed: false };
	let cards = existingCards;
	let changed = false;
	const files = collectMarkdownFiles(folder).filter((file) => !onlyPath || file.path === onlyPath);
	for (const file of files) {
		if (!file.path.startsWith(root)) continue;
		try {
			const markdown = await app.vault.cachedRead(file);
			const front = extractFlashcardSide(markdown, 'front');
			const back = extractFlashcardSide(markdown, 'back');
			if (!front || !back) continue;
			const properties = app.metadataCache.getFileCache(file)?.frontmatter;
			const language = readFrontmatterString(markdown, 'mynary-language') ?? (typeof properties?.['mynary-language'] === 'string' ? properties['mynary-language'] : undefined) ?? file.basename.match(/\[([a-z]{2,3})\](?:-\d+)?$/iu)?.[1];
			if (!language) continue;
			const word = front.replace(/^#*\s*/u, '').trim();
			if (!word) continue;
			const entry: DictionaryEntry = {
				word, language, phonetics: [], meanings: [{ definitions: [{ text: back, examples: [] }] }],
				translations: [], synonyms: [], antonyms: [],
				source: { id: 'synced-vocabulary-note', name: 'Synced vocabulary note', url: '' },
				fetchedAt: file.stat.mtime,
			};
			const folderDeck = file.path.slice(root.length, file.path.lastIndexOf('/')) || 'General';
			const imported = normalizeVocabulary([{
				entry, deck: folderDeck, filePath: file.path, senseIndex: readFrontmatterNumber(markdown, 'mynary-sense-index'),
				addedAt: readFrontmatterNumber(markdown, 'mynary-added-at') ?? file.stat.ctime,
				dueAt: readFrontmatterNumber(markdown, 'mynary-due-at') ?? file.stat.ctime,
				lastReviewedAt: readFrontmatterNumber(markdown, 'mynary-last-reviewed-at'),
				firstReviewedAt: readFrontmatterNumber(markdown, 'mynary-first-reviewed-at'),
				buriedUntil: readFrontmatterNumber(markdown, 'mynary-buried-until'),
				intervalDays: readFrontmatterNumber(markdown, 'mynary-interval-days') ?? 0,
				ease: readFrontmatterNumber(markdown, 'mynary-ease') ?? 2.5,
				repetitions: readFrontmatterNumber(markdown, 'mynary-repetitions') ?? 0,
				learningStep: readFrontmatterNumber(markdown, 'mynary-learning-step'),
				fsrsStability: readFrontmatterNumber(markdown, 'mynary-fsrs-stability'),
				fsrsDifficulty: readFrontmatterNumber(markdown, 'mynary-fsrs-difficulty'),
				fsrsState: readFrontmatterString(markdown, 'mynary-fsrs-state'),
				fsrsElapsedDays: readFrontmatterNumber(markdown, 'mynary-fsrs-elapsed-days'),
				fsrsScheduledDays: readFrontmatterNumber(markdown, 'mynary-fsrs-scheduled-days'),
				fsrsLapses: readFrontmatterNumber(markdown, 'mynary-fsrs-lapses'),
				status: readFrontmatterString(markdown, 'mynary-status') as VocabularyStatus | undefined,
			}])[0];
			if (!imported) continue;
			const merged = mergeSyncedVocabularyCard(cards, imported, readFrontmatterNumber(markdown, 'mynary-due-at') !== undefined);
			if (merged.changed) { cards = merged.cards; changed = true; }
		} catch (error) {
			console.warn(`Mynary could not read synced vocabulary note ${file.path}.`, error);
		}
	}
	return { cards: changed ? cards.slice(0, 1000) : cards, changed };
}

function collectMarkdownFiles(folder: TFolder): TFile[] {
	return folder.children.flatMap((child) => child instanceof TFolder
		? collectMarkdownFiles(child)
		: child instanceof TFile && child.extension === 'md' ? [child] : []);
}
