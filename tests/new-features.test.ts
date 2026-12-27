import { describe, expect, it } from 'vitest';
import { renderTemplate } from '../src/templates/renderer';
import { buildClozeSentence, extractSurroundingSentence, hasClozeMarkup, renderClozeSide } from '../src/utils/context';
import { extractUnknownWords, parseWordList } from '../src/utils/batch-words';
import { addVocabularyCard, ankiTtsLocale, exportVocabulary } from '../src/services/vocabulary';
import type { DictionaryEntry } from '../src/types';
import { compareDictation } from '../src/utils/dictation';

const entry: DictionaryEntry = {
	word: 'run',
	language: 'en',
	phonetics: [{ text: '/rʌn/' }],
	meanings: [{ partOfSpeech: 'verb', definitions: [{ text: 'To move swiftly.', examples: ['I run every morning.'] }] }],
	translations: [{ word: 'chạy', languageCode: 'vi' }],
	synonyms: ['sprint', 'jog'],
	antonyms: ['walk'],
	source: { id: 'test', name: 'Test', url: 'https://example.com' },
	fetchedAt: 1700000000000,
};

describe('new features', () => {
	it('supports {{#if}}...{{else}}...{{/if}}, {{#each}}, and context variables in templates', () => {
		const rendered = renderTemplate(
			entry,
			'{{#if etymology}}{{etymology}}{{else}}No etymology{{/if}}\n{{#each synonyms}}{{index}}. {{item}}\n{{/each}}{{context}} {{sourceNote}}',
			{ contextSentence: 'She likes to run.', sourceNote: '[[Notes]]' },
		);
		expect(rendered).toContain('No etymology');
		expect(rendered).toContain('1. sprint\n2. jog\n');
		expect(rendered).toContain('She likes to run. [[Notes]]');
	});

	it('captures surrounding sentences and builds/renders cloze cards', () => {
		const text = 'First sentence. She likes to run fast every day. Last sentence.';
		const idx = text.indexOf('run');
		expect(extractSurroundingSentence(text, idx, idx + 3)).toBe('She likes to run fast every day.');
		const cloze = buildClozeSentence('She likes to run fast.', 'run');
		expect(cloze).toBe('She likes to {{c1::run}} fast.');
		expect(hasClozeMarkup(cloze)).toBe(true);
		expect(renderClozeSide(cloze, 'front')).toBe('She likes to […] fast.');
		expect(renderClozeSide(cloze, 'back')).toBe('She likes to **run** fast.');
	});

	it('parses batch word lists and extracts unknown words from notes', () => {
		expect(parseWordList('1. apple\n- banana, apple\ncherry')).toEqual(['apple', 'banana', 'cherry']);
		const unknown = extractUnknownWords('---\ntitle: Test\n---\nI [[apple|apples]] and run with `code` and serendipity.', new Set(['run', 'and']));
		expect(unknown).toContain('serendipity');
		expect(unknown).not.toContain('run');
		expect(unknown).not.toContain('code');
	});

	it('marks exact dictation character mismatches and extras', () => {
		expect(compareDictation('wrods!', 'words')).toEqual([
			{ character: 'w', state: 'match' },
			{ character: 'o', state: 'miss' },
			{ character: 'r', state: 'miss' },
			{ character: 'd', state: 'match' },
			{ character: 's', state: 'match' },
			{ character: '!', state: 'extra' },
		]);
	});

	it('emits Anki native {{tts}} tags when no vault audio file exists', () => {
		const card = addVocabularyCard([], entry, 'learning', 1000)[0]!;
		expect(ankiTtsLocale('en')).toBe('en_US');
		expect(ankiTtsLocale('vi')).toBe('vi_VN');
		const exported = exportVocabulary([card], 'anki', { richHtml: true, includeAnkiTts: true });
		expect(exported).toContain('{{tts en_US:Word}}');
	});
});
