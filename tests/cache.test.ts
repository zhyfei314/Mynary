/** @vitest-environment jsdom */

import { describe, expect, it } from 'vitest';
import { CacheManager, normalizeCacheData } from '../src/services/cache';
import { DictionaryEntry } from '../src/types';
import type { DictionarySettings } from '../src/settings';

const entry: DictionaryEntry = {
	word: 'test', language: 'en', phonetics: [], meanings: [], translations: [], synonyms: [], antonyms: [],
	source: { id: 'test', name: 'Test', url: 'https://example.com' }, fetchedAt: 1700000000000,
};

function fakePlugin(initial: Record<string, unknown> = {}) {
	let data: Record<string, unknown> = initial;
	return {
		loadData: async () => data,
		saveData: async (next: Record<string, unknown>) => { data = next; },
		read: () => data,
	} as never;
}

function settings(overrides: Partial<DictionarySettings> = {}): DictionarySettings {
	return { defaultLanguage: 'en', languages: [], noteFolder: '', filenameTemplate: '{{word}}', cacheTtlDays: 7, maxCacheEntries: 100, defaultTemplateId: 'basic', templates: [], existingNoteBehavior: 'ask', ttsEnabled: false, ttsAutoGenerate: false, ttsRuntime: 'system', supertonicEndpoint: 'http://127.0.0.1:7788/v1/tts', supertonicVoice: 'M1', supertonicSteps: 8, supertonicSpeed: 1.05, translationEnabled: false, translationProvider: 'mtranserver', libreTranslateEndpoint: 'http://127.0.0.1:5000', libreTranslateApiKey: '', openAiCompatibleEndpoint: 'http://127.0.0.1:8000/v1', openAiCompatibleModel: '', openAiCompatibleApiKey: '', openAiCompatibleProtocol: 'chat-completions', mtranServerEnabled: false, mtranServerEndpoint: 'http://127.0.0.1:8989', mtranServerToken: '', mtranServerTimeoutMs: 15000, mtranSourceLanguage: 'current', mtranTargetLanguage: 'vi', mtranTargetLanguages: {}, ...overrides };
}

describe('cache manager', () => {
	it('normalizes malformed persisted cache data', () => {
		const now = Date.now();
		const normalized = normalizeCacheData({ cache: {
			valid: { key: 'valid', entry, createdAt: now - 10, expiresAt: now + 10000 },
			malformed: { key: 'malformed', entry: { word: 'broken' }, createdAt: now, expiresAt: now + 10000 },
			expired: { key: 'expired', entry, createdAt: now - 20, expiresAt: now - 1 },
		} }, 100);

		expect(Object.keys(normalized)).toEqual(['valid']);
	});

	it('keeps only the newest normalized cache entries', () => {
		const now = Date.now();
		const normalized = normalizeCacheData({ cache: {
			one: { key: 'one', entry, createdAt: now - 30, expiresAt: now + 10000 },
			two: { key: 'two', entry, createdAt: now - 20, expiresAt: now + 10000 },
			three: { key: 'three', entry, createdAt: now - 10, expiresAt: now + 10000 },
		} }, 2);

		expect(Object.keys(normalized)).toEqual(['two', 'three']);
	});

	it('persists and returns a valid entry', async () => {
		const plugin = fakePlugin();
		const cache = new CacheManager(plugin, settings({ cacheTtlDays: 7 }));
		await cache.set('en:test', entry);

		expect(await cache.get('en:test')).toEqual(entry);
		expect((plugin as { read: () => Record<string, unknown> }).read().cache).toBeDefined();
	});

	it('expires entries according to TTL', async () => {
		const expired = { key: 'en:test', entry, createdAt: 1, expiresAt: 2 };
		const cache = new CacheManager(fakePlugin({ cache: { 'en:test': expired } }), settings());
		await new Promise((resolve) => window.setTimeout(resolve, 0));

		expect(await cache.get('en:test')).toBeUndefined();
	});

	it('evicts the oldest entry when the maximum is exceeded', async () => {
		const cache = new CacheManager(fakePlugin(), settings({ maxCacheEntries: 2 }));
		await cache.set('en:one', { ...entry, word: 'one' });
		await cache.set('en:two', { ...entry, word: 'two' });
		await cache.set('en:three', { ...entry, word: 'three' });

		expect(await cache.get('en:one')).toBeUndefined();
		expect((await cache.get('en:two'))?.word).toBe('two');
		expect((await cache.get('en:three'))?.word).toBe('three');
	});

	it('clears all entries', async () => {
		const cache = new CacheManager(fakePlugin(), settings());
		await cache.set('en:test', entry);
		await cache.clear();

		expect(await cache.get('en:test')).toBeUndefined();
	});

	it('reports cache diagnostics and supports pruning by language and age', async () => {
		const now = Date.now();
		const cache = new CacheManager(fakePlugin({
			cache: {
				'en:old': { key: 'en:old', entry: { ...entry, word: 'old', language: 'en' }, createdAt: now - 10 * 86_400_000, expiresAt: now + 10_000 },
				'fr:new': { key: 'fr:new', entry: { ...entry, word: 'bonjour', language: 'fr' }, createdAt: now - 1_000, expiresAt: now + 10_000 },
				'en:expired': { key: 'en:expired', entry: { ...entry, word: 'stale', language: 'en' }, createdAt: now - 20 * 86_400_000, expiresAt: now + 10_000 },
			},
		}), settings());
		const stats = await cache.getStats(now);
		expect(stats.count).toBe(3);
		expect(stats.totalBytes).toBeGreaterThan(0);
		expect(stats.byLanguage).toEqual({ en: 2, fr: 1 });

		expect(await cache.clearOlderThan(15, now)).toBe(1);
		expect(await cache.clearByLanguage('en')).toBe(1);
		expect((await cache.getStats(now)).byLanguage).toEqual({ fr: 1 });
	});
});
