import type { TemplateDefinition } from './types';
import { WIKTIONARY_LANGUAGES } from './providers/language-registry';

export interface LanguageOption { code: string; name: string; }
export interface DictionarySettings {
	defaultLanguage: string;
	doubleClickLookup?: boolean;
	languages: LanguageOption[];
	noteFolder: string;
	filenameTemplate: string;
	cacheTtlDays: number;
	maxCacheEntries: number;
	defaultTemplateId: string;
	templates: TemplateDefinition[];
	existingNoteBehavior: 'ask' | 'overwrite' | 'update-section';
	bilingualNotes?: boolean;
	languageTemplateIds?: Record<string, string>;
	vocabularyFolder?: string;
	defaultVocabularyDeck?: string;
	newCardsPerDay?: number;
	vocabularyRetentionTarget?: number;
	vocabularyLearningSteps?: string;
	vocabularyScheduler?: 'sm2' | 'fsrs-5';
	ankiExportRichHtml?: boolean;
	ankiExportIncludeAudio?: boolean;
	ankiExportIncludeTts?: boolean;
	highlightKnownWords?: boolean;
	batchOnlineLimit?: number;
	batchOnlineDelayMs?: number;
	vocabularyAnswerLanguage?: string;
	defaultVocabularyTemplateId?: string;
	vocabularyDecks?: string[];
	ttsEnabled: boolean;
	ttsAutoGenerate: boolean;
	ttsRuntime: 'system' | 'server' | 'openai-compatible';
	ttsSaveToVault?: boolean;
	ttsAudioFolder?: string;
	ttsVoiceByLanguage?: Record<string, string>;
	ttsFallbackRuntime?: 'none' | 'server' | 'openai-compatible';
	supertonicEndpoint: string;
	supertonicVoice: string;
	supertonicSteps: number;
	supertonicSpeed: number;
	openAiTtsEndpoint?: string;
	openAiTtsApiKey?: string;
	openAiTtsModel?: string;
	openAiTtsVoice?: string;
	openAiTtsSpeed?: number;
	offlineDictionaryEnabled?: boolean;
	offlineDictionaryFallback?: 'online' | 'offline-only';
	offlineDictionaryPackMode?: 'auto' | 'custom';
	offlineDictionarySelectedPacks?: string[];
	offlineDictionarySourceLanguage?: string;
	offlineDictionaryPriority?: 'bilingual-first' | 'input-language' | 'alphabetical';
	offlineDictionarySessionOnly?: boolean;
	offlineFuzzySearch?: boolean;
	offlineSearchAutocomplete?: boolean;
	translationEnabled: boolean;
	translationProvider: 'mtranserver' | 'libretranslate' | 'openai-compatible';
	libreTranslateEndpoint: string;
	libreTranslateApiKey: string;
	openAiCompatibleEndpoint: string;
	openAiCompatibleModel: string;
	openAiCompatibleApiKey: string;
	openAiCompatibleProtocol: 'chat-completions' | 'plamo-3-completions';
	/** Legacy enable toggle retained for settings migration. */
	mtranServerEnabled?: boolean;
	mtranServerEndpoint: string;
	mtranServerToken: string;
	mtranServerTimeoutMs: number;
	mtranSourceLanguage: 'current' | 'auto';
	mtranTargetLanguage: string;
	mtranTargetLanguages: Record<string, string>;
}

export const FLASHCARD_TEMPLATE = `---
mynary-language: {{language}}
---

# {{word}}

<!-- mynary:front:start -->
{{word}}
<!-- mynary:front:end -->

## Answer

<!-- mynary:back:start -->
{{meaningsMarkdown}}

{{#if translationsMarkdown}}### Translation
{{translationsMarkdown}}

{{/if}}{{#if examplesMarkdown}}### Examples
{{examplesMarkdown}}

{{/if}}{{#if IPA}}### Pronunciation
{{IPA}}
{{/if}}
<!-- mynary:back:end -->

## Notes
`;

const LEGACY_FLASHCARD_BASIC_TEMPLATE = `---
mynary-vocabulary-id: {{word}}-{{language}}
mynary-language: {{language}}
---

# {{word}}

<!-- mynary:front:start -->
{{word}}
<!-- mynary:front:end -->

## Answer

<!-- mynary:back:start -->
{{definitionsMarkdown}}
{{#if translationsMarkdown}}
### Translation
{{translationsMarkdown}}
{{/if}}
{{#if examplesMarkdown}}
### Examples
{{examplesMarkdown}}
{{/if}}
<!-- mynary:back:end -->

## Notes
`;

export const LANGUAGES: LanguageOption[] = WIKTIONARY_LANGUAGES.map(({ code, displayName }) => ({ code, name: displayName }));

// MTranServer uses this major-language set for its downloadable translation models.
export const MTRAN_LANGUAGE_OPTIONS: LanguageOption[] = [
	{ code: 'ar', name: 'Arabic' }, { code: 'bg', name: 'Bulgarian' }, { code: 'cs', name: 'Czech' }, { code: 'da', name: 'Danish' }, { code: 'de', name: 'German' }, { code: 'el', name: 'Greek' },
	{ code: 'en', name: 'English' }, { code: 'es', name: 'Spanish' }, { code: 'fi', name: 'Finnish' }, { code: 'fr', name: 'French' }, { code: 'he', name: 'Hebrew' }, { code: 'hi', name: 'Hindi' },
	{ code: 'hu', name: 'Hungarian' }, { code: 'id', name: 'Indonesian' }, { code: 'it', name: 'Italian' }, { code: 'ja', name: 'Japanese' }, { code: 'ko', name: 'Korean' }, { code: 'nl', name: 'Dutch' },
	{ code: 'no', name: 'Norwegian' }, { code: 'pl', name: 'Polish' }, { code: 'pt', name: 'Portuguese' }, { code: 'ro', name: 'Romanian' }, { code: 'ru', name: 'Russian' }, { code: 'sk', name: 'Slovak' },
	{ code: 'sv', name: 'Swedish' }, { code: 'th', name: 'Thai' }, { code: 'tr', name: 'Turkish' }, { code: 'uk', name: 'Ukrainian' }, { code: 'vi', name: 'Vietnamese' }, { code: 'zh', name: 'Chinese' },
];

export const DEFAULT_TEMPLATES: TemplateDefinition[] = [
	{ id: 'basic', name: 'Basic vocabulary', content: '---\nword: {{word}}\nlanguage: {{language}}\nsource: {{source}}\nsource_url: {{sourceUrl}}\nlookup_date: {{lookupDate}}\n---\n\n# {{word}}\n\n{{meaningsMarkdown}}\n\n{{#if examplesMarkdown}}## Examples\n{{examplesMarkdown}}\n{{/if}}' },
	{ id: 'detailed', name: 'Detailed vocabulary', content: '---\nword: {{word}}\nlanguage: {{language}}\n---\n\n# {{word}}\n\n{{#if IPA}}**IPA:** {{IPA}}\n{{/if}}**Part of speech:** {{partOfSpeech}}\n\n## Meanings\n{{meaningsMarkdown}}\n\n{{#if translationsMarkdown}}## Translations\n{{translationsMarkdown}}\n{{/if}}{{#if synonyms}}## Synonyms\n{{synonyms}}\n{{/if}}' },
	{ id: 'flashcard-basic', name: 'Basic flashcard', type: 'flashcard', content: FLASHCARD_TEMPLATE },
	{ id: 'flashcard-simple', name: 'Simple flashcard', type: 'flashcard', content: `---
mynary-language: {{language}}
---

# {{word}}

<!-- mynary:front:start -->
{{word}}
{{#if IPA}}
{{IPA}}
{{/if}}
<!-- mynary:front:end -->

<!-- mynary:back:start -->
{{meaningsMarkdown}}
{{#if examplesMarkdown}}

**Examples**
{{examplesMarkdown}}
{{/if}}
<!-- mynary:back:end -->` },
];

const REDUNDANT_BUILTIN_TEMPLATES: Record<string, string> = {
	learning: '---\nword: {{word}}\nlanguage: {{language}}\n---\n\n# {{word}}\n\n## Meanings\n{{meaningsMarkdown}}\n\n{{#if IPA}}## Pronunciation\n{{IPA}}\n{{/if}}{{#if translationsMarkdown}}## Translations\n{{translationsMarkdown}}\n{{/if}}{{#if examplesMarkdown}}## Source examples\n{{examplesMarkdown}}\n{{/if}}\n## My example\n\n## Notes\n',
	'flashcard-definitions': `---\nmynary-language: {{language}}\n---\n\n<!-- mynary:front:start -->\n{{word}}\n<!-- mynary:front:end -->\n\n<!-- mynary:back:start -->\n{{definition}}{{#if examplesMarkdown}}\n\n**Example**\n{{examplesMarkdown}}{{/if}}\n<!-- mynary:back:end -->\n`,
};

const LEGACY_TEMPLATE_CONTENT: Record<string, string> = {
	basic: `---
word: {{word}}
language: {{language}}
source: {{source}}
source_url: {{sourceUrl}}
lookup_date: {{lookupDate}}
---

# {{word}}

{{definitionsMarkdown}}

## Examples
{{examplesMarkdown}}`,
	detailed: `---
word: {{word}}
language: {{language}}
ipa: {{IPA}}
part_of_speech: {{partOfSpeech}}
---

# {{word}}

**IPA:** {{IPA}}

**Part of speech:** {{partOfSpeech}}

## Definitions
{{definitionsMarkdown}}

## Translations
{{translationsMarkdown}}

## Synonyms
{{synonyms}}`,
	learning: `---
word: {{word}}
language: {{language}}
---

# {{word}}

> {{definition}}

## My example

## Source examples
{{examplesMarkdown}}

## Notes`,
	flashcard: `# flashcards/{{language}}_Definition

{{Title}}()::

### Pronunciation
{{IPA}}

### Usage

**1. Context**
{{definition}}

**2. Collocations/Phrase**
{{examplesMarkdown}}

**3. Word Family**
{{synonyms}}

**4. Example**
{{example}}`,
};

/** Updates only untouched templates from versions that predate the current defaults. */
export function migrateTemplates(templates: TemplateDefinition[]): boolean {
	let changed = false;
	for (const template of templates) {
		if (template.id === 'flashcard-basic' && template.content.trim() === LEGACY_FLASHCARD_BASIC_TEMPLATE.trim()) {
			template.content = FLASHCARD_TEMPLATE;
			template.type = 'flashcard';
			changed = true;
		}
	}
	const currentById = new Map(DEFAULT_TEMPLATES.map((template) => [template.id, template]));

	for (const template of templates) {
		const key = currentById.has(template.id) ? template.id : template.name === 'Flashcard' ? 'flashcard' : undefined;
		if (!key || template.content.trim() !== LEGACY_TEMPLATE_CONTENT[key]?.trim()) continue;

		const current = key === 'flashcard' ? FLASHCARD_TEMPLATE : currentById.get(key)?.content;
		if (current && template.content !== current) {
			template.content = current;
			changed = true;
		}
	}
	for (let index = templates.length - 1; index >= 0; index--) {
		const template = templates[index]!;
		const redundantDefault = REDUNDANT_BUILTIN_TEMPLATES[template.id];
		const untouchedLegacyLearningTemplate = template.id === 'learning' && template.content.trim() === LEGACY_TEMPLATE_CONTENT.learning?.trim();
		if (redundantDefault && (template.content.trim() === redundantDefault.trim() || untouchedLegacyLearningTemplate)) {
			templates.splice(index, 1);
			changed = true;
		}
	}
	const legacyFlashcards = templates.filter((template) => template.type === 'flashcard' && template.name === 'Flashcard' && template.id.startsWith('flashcard-'));
	if (legacyFlashcards.length > 1) {
		for (const duplicate of legacyFlashcards) {
			const index = templates.indexOf(duplicate);
			if (index >= 0) { templates.splice(index, 1); changed = true; }
		}
	}

	return changed;
}

export const DEFAULT_SETTINGS: DictionarySettings = { defaultLanguage: 'en', doubleClickLookup: false, languages: LANGUAGES, noteFolder: '', filenameTemplate: '{{word}}', cacheTtlDays: 7, maxCacheEntries: 100, defaultTemplateId: 'basic', templates: DEFAULT_TEMPLATES, existingNoteBehavior: 'ask', bilingualNotes: false, vocabularyFolder: 'Vocabulary', defaultVocabularyDeck: 'General', newCardsPerDay: 20, vocabularyRetentionTarget: 0.9, vocabularyLearningSteps: '1, 10', vocabularyScheduler: 'sm2', ankiExportRichHtml: true, ankiExportIncludeAudio: true, ankiExportIncludeTts: true, highlightKnownWords: false, batchOnlineLimit: 15, batchOnlineDelayMs: 600, vocabularyAnswerLanguage: '', defaultVocabularyTemplateId: 'flashcard-basic', ttsEnabled: false, ttsAutoGenerate: false, ttsRuntime: 'system', ttsSaveToVault: false, ttsAudioFolder: 'Vocabulary/Audio', ttsVoiceByLanguage: {}, ttsFallbackRuntime: 'none', supertonicEndpoint: 'http://127.0.0.1:7788/v1/tts', supertonicVoice: 'M1', supertonicSteps: 8, supertonicSpeed: 1.05, openAiTtsEndpoint: 'http://127.0.0.1:8000/v1', openAiTtsApiKey: '', openAiTtsModel: 'tts-1', openAiTtsVoice: 'alloy', openAiTtsSpeed: 1, offlineDictionaryEnabled: true, offlineDictionaryFallback: 'online', offlineDictionaryPackMode: 'auto', offlineDictionarySelectedPacks: [], offlineDictionarySourceLanguage: '', offlineDictionaryPriority: 'bilingual-first', offlineDictionarySessionOnly: false, offlineFuzzySearch: true, offlineSearchAutocomplete: true, translationEnabled: false, translationProvider: 'mtranserver', libreTranslateEndpoint: 'http://127.0.0.1:5000', libreTranslateApiKey: '', openAiCompatibleEndpoint: 'http://127.0.0.1:8000/v1', openAiCompatibleModel: '', openAiCompatibleApiKey: '', openAiCompatibleProtocol: 'chat-completions', mtranServerEnabled: false, mtranServerEndpoint: 'http://127.0.0.1:8989', mtranServerToken: '', mtranServerTimeoutMs: 15000, mtranSourceLanguage: 'current', mtranTargetLanguage: 'en', mtranTargetLanguages: {} };

export function normalizeSettings(raw: unknown): DictionarySettings {
	const data = isRecord(raw) ? raw : {};
	const languages = normalizeLanguages(data.languages);
	const templates = normalizeTemplates(data.templates);
	migrateTemplates(templates);
	const defaultLanguage = typeof data.defaultLanguage === 'string' && languages.some((language) => language.code === data.defaultLanguage) ? data.defaultLanguage : languages.find((language) => language.code === 'en')?.code ?? languages[0]?.code ?? 'en';
	const defaultTemplateId = typeof data.defaultTemplateId === 'string' && templates.some((template) => template.id === data.defaultTemplateId) ? data.defaultTemplateId : templates[0]?.id ?? 'basic';
	const existingNoteBehavior = data.existingNoteBehavior === 'overwrite' || data.existingNoteBehavior === 'update-section' ? data.existingNoteBehavior : 'ask';
	const requestedMtranTarget = typeof data.mtranTargetLanguage === 'string' ? data.mtranTargetLanguage.trim().toLowerCase() : '';
	const mtranTargetLanguage = LANGUAGES.some((language) => language.code === requestedMtranTarget) ? requestedMtranTarget : DEFAULT_SETTINGS.mtranTargetLanguage;
	const mtranTargetLanguages = isRecord(data.mtranTargetLanguages)
		? Object.fromEntries(Object.entries(data.mtranTargetLanguages).filter(([source, target]) => /^[a-z]{2,3}$/u.test(source) && typeof target === 'string' && LANGUAGES.some((language) => language.code === target)).map(([source, target]) => [source, target as string]))
		: {};
	const requestedMtranTimeout = typeof data.mtranServerTimeoutMs === 'number' && Number.isFinite(data.mtranServerTimeoutMs) && data.mtranServerTimeoutMs > 0 ? data.mtranServerTimeoutMs : DEFAULT_SETTINGS.mtranServerTimeoutMs;
	const translationProvider = data.translationProvider === 'libretranslate' || data.translationProvider === 'openai-compatible' ? data.translationProvider : 'mtranserver';
	const translationEnabled = typeof data.translationEnabled === 'boolean' ? data.translationEnabled : data.mtranServerEnabled === true;

	return {
		defaultLanguage,
		doubleClickLookup: data.doubleClickLookup === true,
		languages,
		noteFolder: typeof data.noteFolder === 'string' ? data.noteFolder : '',
		filenameTemplate: typeof data.filenameTemplate === 'string' && data.filenameTemplate.trim() ? data.filenameTemplate : '{{word}}',
		cacheTtlDays: positiveNumber(data.cacheTtlDays, DEFAULT_SETTINGS.cacheTtlDays),
		maxCacheEntries: Math.floor(positiveNumber(data.maxCacheEntries, DEFAULT_SETTINGS.maxCacheEntries)),
		defaultTemplateId,
		templates,
		existingNoteBehavior,
		bilingualNotes: data.bilingualNotes === true,
		languageTemplateIds: isRecord(data.languageTemplateIds)
			? Object.fromEntries(Object.entries(data.languageTemplateIds).filter(([language, templateId]) => /^[a-z]{2,3}$/u.test(language) && typeof templateId === 'string' && templates.some((template) => template.id === templateId)) as Array<[string, string]>)
			: {},
		vocabularyFolder: typeof data.vocabularyFolder === 'string' && data.vocabularyFolder.trim() ? data.vocabularyFolder.trim() : 'Vocabulary',
		defaultVocabularyDeck: typeof data.defaultVocabularyDeck === 'string' && data.defaultVocabularyDeck.trim() ? data.defaultVocabularyDeck.trim() : 'General',
		newCardsPerDay: Math.min(200, Math.max(1, Math.floor(positiveNumber(data.newCardsPerDay, 20)))),
		vocabularyRetentionTarget: Math.min(0.98, Math.max(0.7, positiveNumber(data.vocabularyRetentionTarget, 0.9))),
		vocabularyLearningSteps: typeof data.vocabularyLearningSteps === 'string' && data.vocabularyLearningSteps.trim() ? data.vocabularyLearningSteps.trim() : '1, 10',
		vocabularyScheduler: data.vocabularyScheduler === 'fsrs-5' ? 'fsrs-5' : 'sm2',
		ankiExportRichHtml: data.ankiExportRichHtml !== false,
		ankiExportIncludeAudio: data.ankiExportIncludeAudio !== false,
		ankiExportIncludeTts: data.ankiExportIncludeTts !== false,
		highlightKnownWords: data.highlightKnownWords === true,
		batchOnlineLimit: Math.min(100, Math.max(1, Math.floor(positiveNumber(data.batchOnlineLimit, 15)))),
		batchOnlineDelayMs: Math.min(5000, Math.max(100, Math.floor(positiveNumber(data.batchOnlineDelayMs, 600)))),
		vocabularyAnswerLanguage: typeof data.vocabularyAnswerLanguage === 'string' && MTRAN_LANGUAGE_OPTIONS.some((language) => language.code === data.vocabularyAnswerLanguage) ? data.vocabularyAnswerLanguage : '',
		defaultVocabularyTemplateId: normalizeDefaultFlashcardTemplateId(data.defaultVocabularyTemplateId, templates),
		vocabularyDecks: Array.isArray(data.vocabularyDecks) ? [...new Set(data.vocabularyDecks.filter((deck): deck is string => typeof deck === 'string').map((deck) => deck.trim()).filter(Boolean))] : ['General'],
		ttsEnabled: isEnabledSetting(data.ttsEnabled),
		ttsAutoGenerate: isEnabledSetting(data.ttsAutoGenerate),
		ttsRuntime: data.ttsRuntime === 'server' || data.ttsRuntime === 'openai-compatible' ? data.ttsRuntime : 'system',
		ttsSaveToVault: isEnabledSetting(data.ttsSaveToVault),
		ttsAudioFolder: typeof data.ttsAudioFolder === 'string' && data.ttsAudioFolder.trim() ? data.ttsAudioFolder.trim() : 'Vocabulary/Audio',
		ttsVoiceByLanguage: normalizeStringRecord(data.ttsVoiceByLanguage),
		ttsFallbackRuntime: data.ttsFallbackRuntime === 'server' || data.ttsFallbackRuntime === 'openai-compatible' ? data.ttsFallbackRuntime : 'none',
		supertonicEndpoint: typeof data.supertonicEndpoint === 'string' && data.supertonicEndpoint.trim() ? data.supertonicEndpoint.trim() : DEFAULT_SETTINGS.supertonicEndpoint,
		supertonicVoice: typeof data.supertonicVoice === 'string' && data.supertonicVoice.trim() ? data.supertonicVoice.trim() : DEFAULT_SETTINGS.supertonicVoice,
		supertonicSteps: Math.min(16, Math.max(4, Math.floor(positiveNumber(data.supertonicSteps, DEFAULT_SETTINGS.supertonicSteps)))),
		supertonicSpeed: Math.min(2, Math.max(0.7, positiveNumber(data.supertonicSpeed, DEFAULT_SETTINGS.supertonicSpeed))),
		openAiTtsEndpoint: normalizeEndpoint(data.openAiTtsEndpoint, DEFAULT_SETTINGS.openAiTtsEndpoint ?? 'http://127.0.0.1:8000/v1'),
		openAiTtsApiKey: typeof data.openAiTtsApiKey === 'string' ? data.openAiTtsApiKey : '',
		openAiTtsModel: typeof data.openAiTtsModel === 'string' && data.openAiTtsModel.trim() ? data.openAiTtsModel.trim() : DEFAULT_SETTINGS.openAiTtsModel,
		openAiTtsVoice: typeof data.openAiTtsVoice === 'string' && data.openAiTtsVoice.trim() ? data.openAiTtsVoice.trim() : DEFAULT_SETTINGS.openAiTtsVoice,
		openAiTtsSpeed: Math.min(4, Math.max(0.25, positiveNumber(data.openAiTtsSpeed, DEFAULT_SETTINGS.openAiTtsSpeed ?? 1))),
		offlineDictionaryEnabled: data.offlineDictionaryEnabled !== false,
		offlineDictionaryFallback: data.offlineDictionaryFallback === 'offline-only' ? 'offline-only' : 'online',
		offlineDictionaryPackMode: data.offlineDictionaryPackMode === 'custom' ? 'custom' : 'auto',
		offlineDictionarySelectedPacks: Array.isArray(data.offlineDictionarySelectedPacks)
			? [...new Set(data.offlineDictionarySelectedPacks.filter((id): id is string => typeof id === 'string' && id.trim().length > 0))]
			: [],
		offlineDictionarySourceLanguage: typeof data.offlineDictionarySourceLanguage === 'string' ? data.offlineDictionarySourceLanguage.trim().toLowerCase() : '',
		offlineDictionaryPriority: data.offlineDictionaryPriority === 'input-language' || data.offlineDictionaryPriority === 'alphabetical' ? data.offlineDictionaryPriority : 'bilingual-first',
		offlineDictionarySessionOnly: data.offlineDictionarySessionOnly === true,
		offlineFuzzySearch: data.offlineFuzzySearch !== false,
		offlineSearchAutocomplete: data.offlineSearchAutocomplete !== false,
		translationEnabled,
		translationProvider,
		libreTranslateEndpoint: normalizeEndpoint(data.libreTranslateEndpoint, DEFAULT_SETTINGS.libreTranslateEndpoint),
		libreTranslateApiKey: typeof data.libreTranslateApiKey === 'string' ? data.libreTranslateApiKey : '',
		openAiCompatibleEndpoint: normalizeEndpoint(data.openAiCompatibleEndpoint, DEFAULT_SETTINGS.openAiCompatibleEndpoint),
		openAiCompatibleModel: typeof data.openAiCompatibleModel === 'string' ? data.openAiCompatibleModel.trim() : '',
		openAiCompatibleApiKey: typeof data.openAiCompatibleApiKey === 'string' ? data.openAiCompatibleApiKey : '',
		openAiCompatibleProtocol: data.openAiCompatibleProtocol === 'plamo-3-completions' ? 'plamo-3-completions' : 'chat-completions',
		mtranServerEnabled: data.mtranServerEnabled === true,
		mtranServerEndpoint: typeof data.mtranServerEndpoint === 'string' && data.mtranServerEndpoint.trim() ? data.mtranServerEndpoint.trim().replace(/\/+$/u, '') : DEFAULT_SETTINGS.mtranServerEndpoint,
		mtranServerToken: typeof data.mtranServerToken === 'string' ? data.mtranServerToken : '',
		mtranServerTimeoutMs: Math.min(120000, Math.max(1000, Math.floor(requestedMtranTimeout))),
		mtranSourceLanguage: data.mtranSourceLanguage === 'auto' ? 'auto' : 'current',
		mtranTargetLanguage,
		mtranTargetLanguages,
	};
}

export function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeEndpoint(value: unknown, fallback: string) {
	if (typeof value !== 'string' || !value.trim()) return fallback;
	const endpoint = value.trim().replace(/\/+$/u, '');
	try {
		const parsed = new URL(endpoint);
		return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? endpoint : fallback;
	} catch {
		return fallback;
	}
}

function normalizeLanguages(value: unknown): LanguageOption[] {
	if (!Array.isArray(value)) return LANGUAGES.map((language) => ({ ...language }));
	const seen = new Set<string>();
	const languages = value.filter(isRecord).map((item) => ({ code: typeof item.code === 'string' ? item.code.trim().toLowerCase() : '', name: typeof item.name === 'string' ? item.name.trim() : '' })).filter((item) => item.code && item.name).filter((item) => {
		if (seen.has(item.code)) return false;
		seen.add(item.code);
		return true;
	});
	if (languages.length && isLegacyDefaultLanguageList(languages)) return LANGUAGES.map((language) => ({ ...language }));
	return languages.length ? languages : LANGUAGES.map((language) => ({ ...language }));
}

function isLegacyDefaultLanguageList(languages: LanguageOption[]) {
	const legacyCodes = ['en', 'vi', 'ja', 'ko', 'zh', 'fr', 'de', 'es', 'it', 'ru'];
	return languages.length === legacyCodes.length && languages.every((language, index) => language.code === legacyCodes[index]);
}

function normalizeTemplates(value: unknown): TemplateDefinition[] {
	if (!Array.isArray(value)) return DEFAULT_TEMPLATES.map((template) => ({ ...template }));
	const seen = new Set<string>();
	const templates = value.filter(isRecord).map((item) => ({ id: typeof item.id === 'string' ? item.id.trim() : '', name: typeof item.name === 'string' ? item.name.trim() || 'Untitled template' : 'Untitled template', content: typeof item.content === 'string' ? item.content : '', ...(item.type === 'flashcard' || (typeof item.id === 'string' && item.id.startsWith('flashcard-')) || item.name === 'Flashcard' ? { type: 'flashcard' as const } : {}) })).filter((item) => item.id && item.content.trim()).filter((item) => {
		if (seen.has(item.id)) return false;
		seen.add(item.id);
		return true;
	});
	const normalized = templates.length ? templates : DEFAULT_TEMPLATES.map((template) => ({ ...template }));
	if (!normalized.some((template) => template.id === 'flashcard-basic')) normalized.push({ ...DEFAULT_TEMPLATES.find((template) => template.id === 'flashcard-basic')! });
	if (!normalized.some((template) => template.id === 'flashcard-simple')) normalized.push({ ...DEFAULT_TEMPLATES.find((template) => template.id === 'flashcard-simple')! });
	if (!normalized.some((template) => template.type !== 'flashcard')) normalized.push({ ...DEFAULT_TEMPLATES.find((template) => template.id === 'basic')! });
	return normalized;
}

function normalizeDefaultFlashcardTemplateId(value: unknown, templates: TemplateDefinition[]) {
	if (value === undefined) return 'flashcard-basic';
	const selected = typeof value === 'string' ? templates.find((template) => template.id === value && template.type === 'flashcard') : undefined;
	if (!selected || hasIncompleteFlashcardMarkers(selected.content)) return 'flashcard-basic';
	return selected.id;
}

function hasIncompleteFlashcardMarkers(content: string) {
	const markers = [...content.matchAll(/<!--\s*mynary\s*[:_-]\s*(front|question|prompt|back|answer|reverse)\s*[:_-]\s*(start|end|begin|close|open|stop)\s*-->/giu)];
	if (!markers.length) return false;
	const aliases = { front: ['front', 'question', 'prompt'], back: ['back', 'answer', 'reverse'] };
	return (['front', 'back'] as const).some((side) => {
		const names: readonly string[] = aliases[side];
		const hasOpen = markers.some((marker) => names.includes((marker[1] ?? '').toLocaleLowerCase()) && ['start', 'begin', 'open'].includes((marker[2] ?? '').toLocaleLowerCase()));
		const hasClose = markers.some((marker) => names.includes((marker[1] ?? '').toLocaleLowerCase()) && ['end', 'close', 'stop'].includes((marker[2] ?? '').toLocaleLowerCase()));
		return !hasOpen || !hasClose;
	});
}

function positiveNumber(value: unknown, fallback: number) {
	return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback;
}

function isEnabledSetting(value: unknown) {
	return value === true || (typeof value === 'string' && ['true', 'enabled', 'on'].includes(value.toLocaleLowerCase()));
}

function normalizeStringRecord(value: unknown): Record<string, string> {
	if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
	const result: Record<string, string> = {};
	for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
		if (typeof item === 'string' && item.trim()) result[key.trim().toLowerCase()] = item.trim();
	}
	return result;
}
