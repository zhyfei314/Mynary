import { describe, expect, it } from 'vitest';
import { DEFAULT_TEMPLATES, LANGUAGES, migrateTemplates, normalizeSettings } from '../src/settings';

describe('settings normalization', () => {
	it('falls back safely when persisted settings are malformed', () => {
		const settings = normalizeSettings({ defaultLanguage: 'missing', languages: 'en', templates: [{ id: 'basic', name: 'Broken' }], cacheTtlDays: -1, maxCacheEntries: 'many', existingNoteBehavior: 'invalid' });

		expect(settings.defaultLanguage).toBe('en');
		expect(settings.languages).toEqual(LANGUAGES);
		expect(settings.templates).toEqual(DEFAULT_TEMPLATES);
		expect(settings.cacheTtlDays).toBe(7);
		expect(settings.maxCacheEntries).toBe(100);
		expect(settings.existingNoteBehavior).toBe('ask');
		expect(settings.vocabularyScheduler).toBe('sm2');
		expect(normalizeSettings({ vocabularyScheduler: 'fsrs-5' }).vocabularyScheduler).toBe('fsrs-5');
	});

	it('preserves valid custom settings and removes duplicate ids', () => {
		const settings = normalizeSettings({
			defaultLanguage: 'vi', languages: [{ code: 'vi', name: 'Vietnamese' }, { code: 'vi', name: 'Duplicate' }],
			noteFolder: 'Vocabulary', filenameTemplate: '{{language}}/{{word}}', cacheTtlDays: 14, maxCacheEntries: 25,
			defaultTemplateId: 'custom', templates: [{ id: 'custom', name: 'Custom', content: '# {{word}}' }, { id: 'custom', name: 'Duplicate', content: 'bad' }], existingNoteBehavior: 'update-section',
		});

		expect(settings.defaultLanguage).toBe('vi');
		expect(settings.languages).toEqual([{ code: 'vi', name: 'Vietnamese' }]);
		expect(settings.templates.find((template) => template.id === 'custom')).toEqual({ id: 'custom', name: 'Custom', content: '# {{word}}' });
		expect(settings.templates.some((template) => template.type === 'flashcard')).toBe(true);
		expect(settings.defaultTemplateId).toBe('custom');
		expect(settings.existingNoteBehavior).toBe('update-section');
	});

	it('migrates the previous default language list to the expanded registry', () => {
		const settings = normalizeSettings({ languages: [
			{ code: 'en', name: 'English' }, { code: 'vi', name: 'Vietnamese' }, { code: 'ja', name: 'Japanese' },
			{ code: 'ko', name: 'Korean' }, { code: 'zh', name: 'Chinese' }, { code: 'fr', name: 'French' },
			{ code: 'de', name: 'German' }, { code: 'es', name: 'Spanish' }, { code: 'it', name: 'Italian' }, { code: 'ru', name: 'Russian' },
		] });

		expect(settings.languages).toEqual(LANGUAGES);
	});

	it('accepts string booleans written by legacy settings controls', () => {
		const settings = normalizeSettings({ ttsEnabled: 'true', ttsAutoGenerate: 'true', ttsRuntime: 'server' });

		expect(settings.ttsEnabled).toBe(true);
		expect(settings.ttsAutoGenerate).toBe(true);
		expect(settings.ttsRuntime).toBe('server');
	});

	it('migrates enabled MTranServer settings without losing its endpoint or credentials', () => {
		const settings = normalizeSettings({ mtranServerEnabled: true, mtranServerEndpoint: 'http://localhost:9000/', mtranServerToken: 'legacy-token', mtranServerTimeoutMs: 24000, mtranSourceLanguage: 'auto', mtranTargetLanguage: 'zh' });
		expect(settings.translationEnabled).toBe(true);
		expect(settings.translationProvider).toBe('mtranserver');
		expect(settings.mtranServerEndpoint).toBe('http://localhost:9000');
		expect(settings.mtranServerToken).toBe('legacy-token');
		expect(settings.mtranServerTimeoutMs).toBe(24000);
		expect(settings.mtranSourceLanguage).toBe('auto');
		expect(settings.mtranTargetLanguage).toBe('zh');
	});

	it('prefers explicit new translation settings over legacy MTran values', () => {
		const settings = normalizeSettings({ translationEnabled: false, translationProvider: 'libretranslate', mtranServerEnabled: true });
		expect(settings.translationEnabled).toBe(false);
		expect(settings.translationProvider).toBe('libretranslate');
	});

	it('migrates legacy Flashcard templates into the flashcard template group', () => {
		const settings = normalizeSettings({ templates: [
			{ id: 'basic', name: 'Basic', content: '# {{word}}' },
			{ id: 'flashcard-custom', name: 'Flashcard', content: '{{word}}()::\n{{definition}}' },
		] });

		expect(settings.templates.find((template) => template.id === 'flashcard-custom')?.type).toBe('flashcard');
		expect(settings.defaultVocabularyTemplateId).toBe('flashcard-basic');
	});

	it('keeps the complete built-in card template and replaces an incomplete marker default', () => {
		const settings = normalizeSettings({
			defaultVocabularyTemplateId: 'flashcard-legacy',
			templates: [{ id: 'flashcard-legacy', name: 'Flashcard', type: 'flashcard', content: '# {{word}}\n<!-- mynary:front:start -->' }],
		});
		const builtIn = settings.templates.find((template) => template.id === 'flashcard-basic');
		expect(settings.defaultVocabularyTemplateId).toBe('flashcard-basic');
		expect(builtIn?.content).toContain('<!-- mynary:front:start -->');
		expect(builtIn?.content).toContain('<!-- mynary:front:end -->');
		expect(builtIn?.content).toContain('<!-- mynary:back:start -->');
		expect(builtIn?.content).toContain('<!-- mynary:back:end -->');
	});

	it('removes duplicate legacy Flashcard templates and falls back to the canonical template', () => {
		const duplicate = '# flashcards/{{language}}_Definition\n{{Title}}()::\n{{definition}}';
		const settings = normalizeSettings({
			defaultVocabularyTemplateId: 'flashcard-old-2',
			templates: [
				{ id: 'basic', name: 'Basic', content: '# {{word}}' },
				{ id: 'flashcard-old-1', name: 'Flashcard', type: 'flashcard', content: duplicate },
				{ id: 'flashcard-old-2', name: 'Flashcard', type: 'flashcard', content: duplicate },
				{ id: 'flashcard-old-3', name: 'Flashcard', type: 'flashcard', content: duplicate },
			],
		});
		migrateTemplates(settings.templates);

		expect(settings.templates.filter((template) => template.type === 'flashcard').map((template) => template.id)).toEqual(['flashcard-basic', 'flashcard-simple']);
		expect(settings.defaultVocabularyTemplateId).toBe('flashcard-basic');
	});
});
