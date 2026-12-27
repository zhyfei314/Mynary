import type { DataAdapter } from 'obsidian';
import type { DictionaryEntry, DictionaryPackManifest, Definition, Meaning, Pronunciation, Translation } from '../types';
import { generateLemmaCandidates } from './lemma';

interface PackIndexItem { word: string; offset: number; length: number; }

/**
 * Reads the deliberately small Mynary pack format.
 *
	 * A pack contains manifest.json, index.json and entries.jsonl(.gz). The JSONL file
 * stores only normalized entry payloads; audio and source HTML never belong in
 * a pack. The index is kept in memory and definitions are read by byte range.
 */
export class OfflineDictionaryProvider {
	private manifest?: DictionaryPackManifest;
	private index?: PackIndexItem[];
	private entriesBuffer?: Uint8Array;

	constructor(private readonly adapter: DataAdapter, private readonly root: string) {}

	async load(): Promise<DictionaryPackManifest | undefined> {
		if (this.manifest && this.index) return this.manifest;
		const manifestPath = joinPath(this.root, 'manifest.json');
		if (!(await this.adapter.exists(manifestPath))) return undefined;
		const manifest = JSON.parse(await this.adapter.read(manifestPath)) as Partial<DictionaryPackManifest>;
		if (manifest.format !== 'mynary-pack-v1' || typeof manifest.id !== 'string' || typeof manifest.language !== 'string'
			|| (manifest.kind !== 'core' && manifest.kind !== 'bilingual')
			|| (manifest.kind === 'bilingual' && typeof manifest.targetLanguage !== 'string')) {
			throw new Error('Invalid Mynary dictionary pack manifest.');
		}
		const indexFile = typeof manifest.indexFile === 'string' ? manifest.indexFile : 'index.json';
		const entriesFile = typeof manifest.entriesFile === 'string' ? manifest.entriesFile : 'entries.jsonl';
		if (!isSafeAssetName(indexFile) || !isSafeAssetName(entriesFile) || (manifest.compressed !== undefined && typeof manifest.compressed !== 'boolean')) {
			throw new Error('Invalid Mynary dictionary pack assets.');
		}
		const index = JSON.parse(await this.adapter.read(joinPath(this.root, indexFile))) as unknown;
		if (!Array.isArray(index) || !index.every(isIndexItem) || (Number.isInteger(manifest.entryCount) && index.length !== manifest.entryCount)) {
			throw new Error('Invalid Mynary dictionary pack index.');
		}
		this.manifest = { ...manifest, indexFile, entriesFile } as DictionaryPackManifest;
		this.index = index;
		return this.manifest;
	}

	async lookup(word: string, allowFuzzy = true): Promise<DictionaryEntry | undefined> {
		const manifest = await this.load();
		if (!manifest || !this.index) return undefined;
		const normalized = normalizeWord(word);
		// Some published packs contain independently sorted index segments. Fall
		// back to a linear probe on a binary-search miss so those valid entries
		// remain reachable without rebuilding a large in-memory index.
		let item = this.findIndexItem(normalized);
		if (!item && allowFuzzy) {
			for (const candidate of generateLemmaCandidates(normalized, manifest.language)) {
				item = this.findIndexItem(candidate);
				if (item) break;
			}
		}
		if (!item) return undefined;
		this.entriesBuffer ??= await readEntries(this.adapter, joinPath(this.root, manifest.entriesFile), manifest.compressed === true);
		const { offset, length } = item;
		if (offset + length > this.entriesBuffer.length) throw new Error('Dictionary pack index points outside the entries file.');
		const bytes = this.entriesBuffer.slice(offset, offset + length);
		const payload = JSON.parse(new TextDecoder().decode(bytes)) as OfflineEntryPayload;
		return toDictionaryEntry(payload, word, manifest);
	}

	async suggest(prefix: string, limit = 8): Promise<string[]> {
		const manifest = await this.load();
		if (!manifest || !this.index || limit <= 0) return [];
		const normalized = normalizeWord(prefix);
		if (!normalized) return [];
		const results: string[] = [];
		const seen = new Set<string>();
		let start = lowerBound(this.index, normalized);
		for (let i = start; i < this.index.length && results.length < limit; i++) {
			const word = this.index[i]!.word;
			if (!word.startsWith(normalized)) break;
			if (!seen.has(word)) {
				seen.add(word);
				results.push(word);
			}
		}
		// If the index had independently sorted segments and binary search found
		// fewer than limit matches, scan linearly only when results are empty.
		if (results.length === 0) {
			for (const item of this.index) {
				if (item.word.startsWith(normalized) && !seen.has(item.word)) {
					seen.add(item.word);
					results.push(item.word);
					if (results.length >= limit) break;
				}
			}
		}
		return results;
	}

	private findIndexItem(normalized: string): PackIndexItem | undefined {
		if (!this.index) return undefined;
		return binarySearch(this.index, normalized) ?? this.index.find((candidate) => candidate.word === normalized);
	}

	releaseEntriesBuffer() {
		this.entriesBuffer = undefined;
	}
}

export interface OfflineEntryPayload {
	word?: string;
	phonetics?: Array<{ text: string; type?: string }>;
	meanings?: Array<{ partOfSpeech?: string; labels?: string[]; definitions: Array<{ text?: string; sense?: string; examples?: string[]; subDefinitions?: string[] }> }>;
	translations?: Array<{ word: string; language?: string; languageCode?: string; languageName?: string; sense?: string; labels?: string[] }>;
	synonyms?: string[];
	antonyms?: string[];
	etymology?: string;
}

function toDictionaryEntry(payload: OfflineEntryPayload, requestedWord: string, manifest: DictionaryPackManifest): DictionaryEntry {
	const phonetics: Pronunciation[] = (payload.phonetics ?? []).filter((item) => item && typeof item.text === 'string').map((item) => ({ text: item.text, type: item.type }));
	const meanings: Meaning[] = (payload.meanings ?? []).map((meaning) => ({
		partOfSpeech: meaning.partOfSpeech,
		labels: meaning.labels ?? [],
		definitions: (meaning.definitions ?? []).filter((definition) => definition && typeof (definition.text ?? definition.sense) === 'string').map((definition): Definition => {
			const subDefinitions = Array.isArray(definition.subDefinitions) ? definition.subDefinitions.filter((item): item is string => typeof item === 'string') : [];
			return { text: definition.text ?? definition.sense!, examples: definition.examples ?? [], ...(subDefinitions.length ? { subDefinitions } : {}) };
		}),
	}));
	const translations: Translation[] = (payload.translations ?? []).filter((item) => item && typeof item.word === 'string').map((item) => ({ ...item }));
	if (manifest.kind === 'bilingual' && manifest.targetLanguage) {
		for (const definition of meanings.flatMap((meaning) => meaning.definitions)) {
			if (!translations.some((translation) => translation.word === definition.text && translation.languageCode === manifest.targetLanguage)) {
				translations.push({ word: definition.text, languageCode: manifest.targetLanguage, sense: definition.text });
			}
		}
	}
	return {
		word: payload.word || requestedWord,
		language: manifest.language,
		phonetics,
		meanings,
		translations,
		synonyms: payload.synonyms ?? [],
		antonyms: payload.antonyms ?? [],
		etymology: payload.etymology,
		source: { id: manifest.id, name: manifest.name, url: manifest.source ?? '' },
		fetchedAt: Date.now(),
	};
}

function binarySearch(items: PackIndexItem[], target: string) {
	let low = 0;
	let high = items.length - 1;
	while (low <= high) {
		const middle = (low + high) >> 1;
		const word = items[middle]!.word;
		const comparison = word === target ? 0 : word < target ? -1 : 1;
		if (comparison === 0) return items[middle];
		if (comparison < 0) low = middle + 1;
		else high = middle - 1;
	}
	return undefined;
}

function lowerBound(items: PackIndexItem[], target: string): number {
	let low = 0;
	let high = items.length;
	while (low < high) {
		const middle = (low + high) >> 1;
		if (items[middle]!.word < target) low = middle + 1;
		else high = middle;
	}
	return low;
}

function normalizeWord(word: string) {
	return word.trim().normalize('NFKC').toLocaleLowerCase('und');
}

function isIndexItem(value: unknown): value is PackIndexItem {
	if (!value || typeof value !== 'object') return false;
	const item = value as Partial<PackIndexItem>;
	const offset = item.offset;
	const length = item.length;
	return typeof item.word === 'string' && typeof offset === 'number' && Number.isSafeInteger(offset) && offset >= 0 && typeof length === 'number' && Number.isSafeInteger(length) && length > 0;
}

function isSafeAssetName(value: string) {
	return Boolean(value) && !value.includes('..') && !/[\\/]/u.test(value);
}

async function readEntries(adapter: DataAdapter, path: string, compressed: boolean) {
	const bytes = new Uint8Array(await adapter.readBinary(path));
	if (!compressed) return bytes;
	if (typeof DecompressionStream === 'undefined') throw new Error('This Obsidian version cannot read gzip dictionary packs.');
	const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
	return new Uint8Array(await new Response(stream).arrayBuffer());
}

function joinPath(root: string, file: string) {
	const cleanRoot = root.replace(/\\+$/g, '').replace(/\/+$/g, '');
	const cleanFile = file.replace(/^[/\\]+/g, '');
	if (cleanFile.split(/[\\/]/u).includes('..')) throw new Error('Invalid dictionary pack path.');
	return cleanRoot ? `${cleanRoot}/${cleanFile}` : cleanFile;
}
