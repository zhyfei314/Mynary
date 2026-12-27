import { describe, expect, it } from 'vitest';
import { OfflineDictionaryProvider } from '../src/providers/offline-dictionary';

function adapter(files: Record<string, string | ArrayBuffer>) {
	return {
		exists: async (path: string) => path in files,
		read: async (path: string) => typeof files[path] === 'string' ? files[path] : '',
		readBinary: async (path: string) => files[path] instanceof ArrayBuffer ? files[path] : new TextEncoder().encode(String(files[path])).buffer,
	} as never;
}

describe('offline dictionary packs', () => {
	it('loads an indexed entry without parsing the whole dictionary', async () => {
		const entry = JSON.stringify({ word: 'hello', phonetics: [{ text: 'həˈləʊ' }], meanings: [{ partOfSpeech: 'noun', definitions: [{ text: 'A greeting.' }] }] });
		const provider = new OfflineDictionaryProvider(adapter({
			'dict/manifest.json': JSON.stringify({ format: 'mynary-pack-v1', id: 'en-core', kind: 'core', language: 'en', name: 'English Core', version: '1', entryCount: 1, indexFile: 'index.json', entriesFile: 'entries.jsonl' }),
			'dict/index.json': JSON.stringify([{ word: 'hello', offset: 0, length: new TextEncoder().encode(entry).length }]),
			'dict/entries.jsonl': entry,
		}), 'dict');

		const result = await provider.lookup('Hello');
		expect(result?.word).toBe('hello');
		expect(result?.meanings[0]?.definitions[0]?.text).toBe('A greeting.');
		expect(result?.source.id).toBe('en-core');
	});

	it('returns no result for an unknown word', async () => {
		const provider = new OfflineDictionaryProvider(adapter({
			'dict/manifest.json': JSON.stringify({ format: 'mynary-pack-v1', id: 'en-core', kind: 'core', language: 'en', name: 'English Core', version: '1', entryCount: 0, indexFile: 'index.json', entriesFile: 'entries.jsonl' }),
			'dict/index.json': '[]',
		}), 'dict');

		expect(await provider.lookup('missing')).toBeUndefined();
	});

	it('accepts the shared bilingual manifest schema', async () => {
		const entry = JSON.stringify({ word: 'hello', translations: [{ word: 'xin chào', languageCode: 'vi' }] });
		const provider = new OfflineDictionaryProvider(adapter({
			'dict/manifest.json': JSON.stringify({ format: 'mynary-pack-v1', id: 'en-vi-bilingual', kind: 'bilingual', language: 'en', targetLanguage: 'vi', name: 'English-Vietnamese', version: '1', entryCount: 1, indexFile: 'index.json', entriesFile: 'entries.jsonl' }),
			'dict/index.json': JSON.stringify([{ word: 'hello', offset: 0, length: new TextEncoder().encode(entry).length }]),
			'dict/entries.jsonl': entry,
		}), 'dict');

		await expect(provider.lookup('hello')).resolves.toMatchObject({ translations: [{ word: 'xin chào', languageCode: 'vi' }] });
	});

	it('exposes bilingual gloss definitions as target-language translations', async () => {
		const entry = JSON.stringify({ word: 'hello', meanings: [{ definitions: [{ sense: 'xin chào' }, { text: 'chào bạn' }] }] });
		const provider = new OfflineDictionaryProvider(adapter({
			'dict/manifest.json': JSON.stringify({ format: 'mynary-pack-v1', id: 'en-vi-bilingual', kind: 'bilingual', language: 'en', targetLanguage: 'vi', name: 'English-Vietnamese', version: '2026-09-09', entryCount: 1, indexFile: 'index.json', entriesFile: 'entries.jsonl' }),
			'dict/index.json': JSON.stringify([{ word: 'hello', offset: 0, length: new TextEncoder().encode(entry).length }]),
			'dict/entries.jsonl': entry,
		}), 'dict');

		await expect(provider.lookup('hello')).resolves.toMatchObject({ translations: [
			{ word: 'xin chào', languageCode: 'vi' },
			{ word: 'chào bạn', languageCode: 'vi' },
		] });
	});

	it('falls back to lemma/stem search when an exact inflected form is missing', async () => {
		const runEntry = JSON.stringify({ word: 'run', meanings: [{ partOfSpeech: 'verb', definitions: [{ text: 'To move swiftly.' }] }] });
		const studyEntry = JSON.stringify({ word: 'study', meanings: [{ partOfSpeech: 'verb', definitions: [{ text: 'To learn.' }] }] });
		const runBytes = new TextEncoder().encode(runEntry).length;
		const studyBytes = new TextEncoder().encode(studyEntry).length;
		const provider = new OfflineDictionaryProvider(adapter({
			'dict/manifest.json': JSON.stringify({ format: 'mynary-pack-v1', id: 'en-core', kind: 'core', language: 'en', name: 'English Core', version: '1', entryCount: 2, indexFile: 'index.json', entriesFile: 'entries.jsonl' }),
			'dict/index.json': JSON.stringify([
				{ word: 'run', offset: 0, length: runBytes },
				{ word: 'study', offset: runBytes, length: studyBytes },
			]),
			'dict/entries.jsonl': runEntry + studyEntry,
		}), 'dict');

		expect((await provider.lookup('running'))?.word).toBe('run');
		expect((await provider.lookup('studies'))?.word).toBe('study');
		expect((await provider.lookup('studied'))?.word).toBe('study');
		expect(await provider.lookup('running', false)).toBeUndefined();
	});

	it('returns prefix autocomplete suggestions from the sorted index', async () => {
		const index = ['apple', 'apply', 'apricot', 'banana', 'band'].map((word) => ({ word, offset: 0, length: 10 }));
		const provider = new OfflineDictionaryProvider(adapter({
			'dict/manifest.json': JSON.stringify({ format: 'mynary-pack-v1', id: 'en-core', kind: 'core', language: 'en', name: 'English Core', version: '1', entryCount: index.length, indexFile: 'index.json', entriesFile: 'entries.jsonl' }),
			'dict/index.json': JSON.stringify(index),
			'dict/entries.jsonl': '',
		}), 'dict');

		expect(await provider.suggest('ap', 2)).toEqual(['apple', 'apply']);
		expect(await provider.suggest('ap', 10)).toEqual(['apple', 'apply', 'apricot']);
		expect(await provider.suggest('zz', 5)).toEqual([]);
	});
});
