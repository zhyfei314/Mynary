import {
	Editor,
	MarkdownView,
	Menu,
	normalizePath,
	Notice,
	Plugin,
	setIcon,
	requestUrl,
	TFile,
	TFolder,
} from 'obsidian';
import { AudioSource, DictionaryEntry, DictionaryPackManifest } from './types';
import { DictionarySettings, isRecord, migrateTemplates, normalizeSettings } from './settings';
import { WiktionaryProvider } from './providers/wiktionary';
import type { WiktionaryHttpResponse, WiktionaryRequester } from './providers/wiktionary';
import { CacheManager } from './services/cache';
import { addVocabularyFrontmatter, extractLegacyNotes, mergeLegacyFlashcardData, vocabularyCardFrontmatter } from './services/frontmatter-helpers';
import { downloadPackAsset, isPackAssetFilename, isValidDictionaryPackManifest, requestDictionaryManifestUrl, validateHttpUrl } from './services/pack-helpers';
import { VocabularyDeckModal } from './ui/vocabulary-deck-modal';
import {
	DictionaryPackCatalogModal,
	DictionaryPackManagerModal,
	isCatalogPackOption,
	isPackUpdateAvailable,
	type DictionaryPackCatalog,
} from './ui/pack-modals';
import type { SupertonicRequester } from './providers/supertonic';
import type { TtsBinaryRequester } from './providers/openai-tts';
import { createFallbackTtsProvider } from './services/tts-service';
import { importSyncedVocabularyNotes } from './services/vocabulary-sync';
import { SupertonicProvider } from './providers/supertonic';
import { OpenAiCompatibleTtsProvider } from './providers/openai-tts';
import { SystemSpeechProvider } from './providers/system-speech';
import { OfflineDictionaryProvider } from './providers/offline-dictionary';
import { selectOfflinePacks } from './providers/offline-pack-selection';
import { MTranServerProvider } from './providers/mtranserver';
import { LibreTranslateProvider, OpenAiCompatibleTranslationProvider } from './providers/translation-providers';
import type { TranslationRequester } from './providers/translation-providers';
import { AssetManager } from './services/asset-manager';
import { createVocabularyNote, renderTemplate } from './templates/template';
import { prepareFlashcardNote } from './templates/flashcard-renderer';
import { analyzeSelection, normalizeSelection } from './utils/selection';
import { openTemplatePicker, TemplateManagerModal } from './ui/template-modals';
import type { TemplateAction } from './ui/template-modals';
import { TranslationModal } from './ui/translation-modal';
import { DictionaryView, LookupModal, VIEW_TYPE_DICTIONARY } from './ui/dictionary-view';
import { DictionarySettingTab } from './ui/settings-tab';
import { BatchImportModal } from './ui/batch-import-modal';
import { buildVocabularyStatusMap, highlightKnownWordsInElement } from './ui/word-highlighter';
import { buildClozeSentence, extractSurroundingSentence, type LookupContext } from './utils/context';
import { VocabularyView, VIEW_TYPE_VOCABULARY, type InlineCardContent } from './ui/vocabulary-view';
import { LegacyFlashcardMigrationModal } from './ui/legacy-flashcard-migration';
import type { LegacyFlashcardCandidate, LegacyFlashcardUpgradeMode } from './ui/legacy-flashcard-migration';
import { addVocabularyCardsByMeaning, buryVocabularyCard, exportVocabulary, normalizeReviewLog, normalizeVocabulary, reviewVocabularyCard, setVocabularyStatus, suspendVocabularyCard } from './services/vocabulary';
import type { ReviewLogEntry, ReviewRating, VocabularyCard, VocabularySchedulingOptions, VocabularyStatus } from './services/vocabulary';
import { hasFlashcardSide, extractFlashcardSide, replaceFlashcardSide, replaceNotesSection } from './services/flashcard-markers';
import { getLegacyFlashcardLanguage, getLegacyFlashcardWord, hasLanguageLabelInFilename, isLegacyFlashcardNote, isMynaryFlashcardNote, languageLabeledNotePath, MAX_LEGACY_FLASHCARD_REFRESHES } from './services/legacy-flashcards';

export { VIEW_TYPE_DICTIONARY, LookupModal, DictionaryView };
const CACHE_FORMAT_VERSION = 'v7';
const PACK_CATALOG_URLS = [
	'https://huggingface.co/datasets/zhyfei314/Mynary-Offline-Dictionary/resolve/main/catalog.json',
	'https://raw.githubusercontent.com/zhyfei314/Mynary/master/dictionary-catalog/catalog.json',
];
const requestWiktionary: WiktionaryRequester = async (url): Promise<WiktionaryHttpResponse> => {
	const response = await requestUrl(url);
	return { status: response.status, json: response.json as unknown };
};
const requestSupertonic: SupertonicRequester = async (url, body) => {
	const response = await requestUrl({ url, method: 'POST', headers: { 'content-type': 'application/json' }, body });
	return { status: response.status, arrayBuffer: response.arrayBuffer, mimeType: response.headers['content-type'] };
};
const requestTtsBinary: TtsBinaryRequester = async (url, body, headers) => {
	const response = await requestUrl({ url, method: 'POST', headers, body, throw: false });
	return { status: response.status, arrayBuffer: response.arrayBuffer, mimeType: response.headers['content-type'] };
};
const requestMTranServer = async (url: string, body: string, token: string) => {
	const headers: Record<string, string> = { 'content-type': 'application/json' };
	if (token.trim()) headers.authorization = `Bearer ${token.trim()}`;
	const response = await requestUrl({ url, method: 'POST', headers, body, throw: false });
	return { status: response.status, json: response.json as unknown };
};
const requestTranslation: TranslationRequester = async (url, body, headers) => {
	const response = await requestUrl({ url, method: 'POST', headers, body, throw: false });
	return { status: response.status, json: response.json as unknown };
};

function translationProviderName(provider: DictionarySettings['translationProvider'], protocol: DictionarySettings['openAiCompatibleProtocol']) {
	if (provider === 'mtranserver') return 'MTranServer';
	if (provider === 'libretranslate') return 'LibreTranslate';
	return protocol === 'plamo-3-completions' ? 'PLaMo 3' : 'OpenAI-compatible server';
}
type LookupStatus = 'idle' | 'loading' | 'success' | 'error';
type LookupListener = (status: LookupStatus) => void;

function waitForAudioReady(player: HTMLAudioElement) {
	if (player.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) return Promise.resolve();
	return new Promise<void>((resolve, reject) => {
		let timeoutId: number | undefined;
		const cleanup = () => {
			player.removeEventListener('canplay', onReady);
			player.removeEventListener('loadeddata', onReady);
			player.removeEventListener('error', onError);
			if (timeoutId !== undefined) window.clearTimeout(timeoutId);
		};
		const onReady = () => { cleanup(); resolve(); };
		const onError = () => { cleanup(); reject(new Error('The generated audio could not be loaded.')); };
		player.addEventListener('canplay', onReady, { once: true });
		player.addEventListener('loadeddata', onReady, { once: true });
		player.addEventListener('error', onError, { once: true });
		timeoutId = window.setTimeout(() => { cleanup(); reject(new Error('The generated audio took too long to load.')); }, 10_000);
		player.load();
	});
}

export default class MynaryPlugin extends Plugin {
	settings!: DictionarySettings;
	cache!: CacheManager;
	provider!: WiktionaryProvider;
	lastEntry?: DictionaryEntry;
	lastEntries: DictionaryEntry[] = [];
	lastLookupContext?: LookupContext;
	private sessionOfflineOnly?: boolean;
	private history: string[] = [];
	private vocabulary: VocabularyCard[] = [];
	private reviewLog: ReviewLogEntry[] = [];
	private lookupListeners = new Set<LookupListener>();
	private lookupSequence = 0;
	private readAudioCache = new Map<string, { url: string; mimeType?: string }>();
	private readAudioInFlight = new Map<string, Promise<{ url: string; mimeType?: string }>>();
	private activeReader?: HTMLAudioElement;
	lookupStatus: LookupStatus = 'idle';
	lookupError = '';
	currentQuery = '';
	lastLookupWasCached = false;
	private historySave: Promise<void> = Promise.resolve();
	private vocabularyImportQueue: Promise<void> = Promise.resolve();
	private vocabularySyncTimers = new Map<string, number>();
	private offlineProviderLanguage?: string;
	private offlinePackProviders = new Map<string, OfflineDictionaryProvider>();

	async onload() {
		this.register(() => window.speechSynthesis?.cancel());
		const raw = await this.loadData() as unknown;
		this.settings = normalizeSettings(raw);
		this.history = normalizeHistory(raw);
		this.vocabulary = normalizeVocabulary(isRecord(raw) ? raw.vocabulary : undefined);
		this.reviewLog = normalizeReviewLog(isRecord(raw) ? raw.reviewLog : undefined);
		void this.queueVocabularyImport();
		this.register(() => { for (const timer of this.vocabularySyncTimers.values()) window.clearTimeout(timer); this.vocabularySyncTimers.clear(); });
		let templatesChanged = migrateTemplates(this.settings.templates)
			|| (isRecord(raw) && Array.isArray(raw.templates) && raw.templates.length !== this.settings.templates.length);
		if (!this.settings.templates.some((template) => template.id === this.settings.defaultTemplateId && template.type !== 'flashcard')) {
			this.settings.defaultTemplateId = 'basic';
			templatesChanged = true;
		}
		if (!this.settings.templates.some((template) => template.id === this.settings.defaultVocabularyTemplateId && template.type === 'flashcard')) {
			this.settings.defaultVocabularyTemplateId = 'flashcard-basic';
			templatesChanged = true;
		}
		for (const [language, templateId] of Object.entries(this.settings.languageTemplateIds ?? {})) {
			if (!this.settings.templates.some((template) => template.id === templateId && template.type !== 'flashcard')) {
				delete this.settings.languageTemplateIds?.[language];
				templatesChanged = true;
			}
		}
		if (templatesChanged) await this.saveSettings();
		this.cache = new CacheManager(this, this.settings);
		this.rebuildProvider();
		this.registerView(VIEW_TYPE_DICTIONARY, (leaf) => new DictionaryView(leaf, this));
		this.registerView(VIEW_TYPE_VOCABULARY, (leaf) => new VocabularyView(leaf, this));
		this.registerEvent(this.app.vault.on('create', (file) => {
			if (!(file instanceof TFile) || file.extension !== 'md') return;
			this.scheduleVocabularyImport(file);
		}));
		this.registerEvent(this.app.vault.on('modify', (file) => {
			if (!(file instanceof TFile) || file.extension !== 'md') return;
			this.scheduleVocabularyImport(file);
		}));
		this.registerEvent(this.app.vault.on('rename', (file, oldPath) => {
			let changed = false;
			this.vocabulary = this.vocabulary.map((card) => {
				const previousPath = card.filePath;
				if (!previousPath || previousPath !== oldPath && !previousPath.startsWith(`${oldPath}/`)) return card;
				changed = true;
				const filePath = `${file.path}${previousPath.slice(oldPath.length)}`;
				const root = `${this.settings.vocabularyFolder ?? 'Vocabulary'}/`;
				const relative = filePath.startsWith(root) ? filePath.slice(root.length) : '';
				const deck = relative.includes('/') ? relative.slice(0, relative.lastIndexOf('/')) : '';
				return { ...card, filePath, ...(deck ? { deck } : {}) };
			});
			if (changed) { void this.persistVocabulary(); this.refreshVocabularyView(); }
		}));
		this.registerEvent(this.app.vault.on('delete', (file) => {
			const remaining = this.vocabulary.filter((card) => card.filePath !== file.path && !card.filePath?.startsWith(`${file.path}/`));
			if (remaining.length !== this.vocabulary.length) {
				this.vocabulary = remaining;
				void this.persistVocabulary();
				this.refreshVocabularyView();
			}
		}));
		this.registerEvent(this.app.workspace.on('editor-menu', (menu: Menu, editor: Editor) => {
			if (!editor.getSelection().trim()) return;
			menu.addItem((item) => item.setTitle('Lookup').setIcon('search').onClick(() => void this.lookupSelected(editor)));
			menu.addItem((item) => item.setTitle('Read aloud').setIcon('volume-2').onClick(() => void this.readSelected(editor)));
			menu.addItem((item) => item.setTitle('Translate selected text').setIcon('languages').onClick(() => void this.translateSelected(editor)));
		}));
		this.registerDomEvent(document, 'dblclick', (event) => {
			if (!this.settings.doubleClickLookup) return;
			const target = event.target;
			if (!(target instanceof HTMLElement) || !target.closest('.markdown-source-view, .markdown-preview-view')) return;
			window.setTimeout(() => {
				const selection = window.getSelection()?.toString().trim();
				if (selection) new LookupModal(this.app, this, selection, analyzeSelection(selection).tooLong).open();
			}, 0);
		});

		this.addRibbonIcon('book-open', 'Open dictionary sidebar', () => this.activateView());
		this.addRibbonIcon('library', 'Open vocabulary study', () => this.activateVocabularyView());
		this.addCommand({
			id: 'lookup-selected-word',
			name: 'Lookup selected word',
			icon: 'search',
			hotkeys: [{ modifiers: ['Mod', 'Shift'], key: 'L' }],
			editorCallback: (editor) => void this.lookupSelected(editor),
		});
		this.addCommand({
			id: 'translate-selected-text',
			name: 'Translate selected text',
			icon: 'languages',
			editorCallback: (editor) => void this.translateSelected(editor),
		});
		this.addCommand({
			id: 'read-selected-word',
			name: 'Read selected text with offline speech',
			icon: 'volume-2',
			hotkeys: [{ modifiers: ['Mod', 'Shift'], key: 'R' }],
			editorCallback: (editor) => void this.readSelected(editor),
		});
		this.addCommand({
			id: 'upgrade-active-legacy-flashcard',
			name: 'Upgrade active legacy flashcard',
			checkCallback: (checking) => {
				const file = this.app.workspace.getActiveFile();
				if (!file) return false;
				if (!checking) void this.openLegacyFlashcardMigration(file.path);
				return true;
			},
		});
		this.addCommand({ id: 'open-dictionary-sidebar', name: 'Open dictionary sidebar', callback: () => this.activateView() });
		this.addCommand({ id: 'open-vocabulary-study', name: 'Open vocabulary study', callback: () => this.activateVocabularyView() });
		this.addCommand({ id: 'rescan-vocabulary-notes', name: 'Rescan synced vocabulary notes', callback: () => void this.rescanVocabularyNotes() });
		this.addCommand({ id: 'review-due-vocabulary', name: 'Review due vocabulary', callback: () => this.activateVocabularyView(true) });
		this.addCommand({ id: 'create-vocabulary-note', name: 'Create vocabulary note from lookup', checkCallback: (checking) => this.commandWithEntry(checking, () => this.createNote()) });
		this.addCommand({ id: 'insert-lookup-result', name: 'Insert lookup result', checkCallback: (checking) => this.commandWithEntry(checking, () => this.insertResult()) });
		this.addCommand({ id: 'clear-dictionary-cache', name: 'Clear dictionary cache', callback: async () => { await this.cache.clear(); new Notice('Dictionary cache cleared.'); } });
		this.addCommand({ id: 'install-dictionary-pack', name: 'Install offline dictionary pack from URL', callback: () => void this.installDictionaryPackFromUrl() });
		this.addCommand({ id: 'batch-import-words', name: 'Batch import words', icon: 'list-plus', callback: () => this.openBatchImport() });
		this.registerMarkdownPostProcessor((element) => {
			if (this.settings.highlightKnownWords !== true) return;
			highlightKnownWordsInElement(element, buildVocabularyStatusMap(this.vocabulary), (word) => {
				void this.lookup(word).then((entry) => { if (entry) void this.activateView(); });
			});
		});
		this.addSettingTab(new DictionarySettingTab(this.app, this));

		// Cache loading is independent of the popup and the command lifecycle.
		// Keep history hydration in the background so a cold start does not make
		// lookup actions wait for the cache before they become available.
		void this.hydrateHistory();
	}

	private async hydrateHistory() {
		await this.cache.whenReady();
		if (this.history.length) return;
		this.history = this.cache.getRecentWords();
		this.notifyLookupListeners();
	}

	async saveSettings() {
		const raw = await this.loadData() as unknown;
		const existing = isRecord(raw) ? raw : {};
		await this.saveData({ ...existing, ...this.settings });
	}

	rebuildProvider() {
		this.clearReadAudioCache();
		this.offlineProviderLanguage = undefined;
		this.offlinePackProviders.clear();
		const tts = this.settings.ttsEnabled
			? this.settings.ttsRuntime === 'server'
				? new SupertonicProvider(requestSupertonic, this.settings.supertonicEndpoint, this.settings.supertonicVoice, this.settings.supertonicSteps, this.settings.supertonicSpeed)
				: this.settings.ttsRuntime === 'openai-compatible'
					? new OpenAiCompatibleTtsProvider(requestTtsBinary, this.settings.openAiTtsEndpoint, this.settings.openAiTtsModel, this.settings.openAiTtsVoice, this.settings.openAiTtsApiKey, this.settings.openAiTtsSpeed)
					: new SystemSpeechProvider((language) => this.settings.ttsVoiceByLanguage?.[language.toLowerCase()])
			: undefined;
		const offline = this.settings.offlineDictionaryEnabled
			? async (language: string) => {
				if (this.offlineProviderLanguage !== language) {
					this.offlinePackProviders.clear();
					this.offlineProviderLanguage = language;
				}
				const installed = await this.getInstalledDictionaryPacks();
				return selectOfflinePacks(installed, {
					activeLanguage: language,
					mode: this.settings.offlineDictionaryPackMode ?? 'auto',
					selectedPackIds: this.settings.offlineDictionarySelectedPacks ?? [],
					sourceLanguage: this.settings.offlineDictionarySourceLanguage ?? '',
					priority: this.settings.offlineDictionaryPriority ?? 'bilingual-first',
				}).map((pack) => {
					let provider = this.offlinePackProviders.get(pack.storagePath);
					if (!provider) {
						provider = new OfflineDictionaryProvider(this.app.vault.adapter, pack.storagePath);
						this.offlinePackProviders.set(pack.storagePath, provider);
					}
					return provider;
				});
			}
			: undefined;
		this.provider = new WiktionaryProvider(requestWiktionary, tts, this.settings.ttsAutoGenerate, offline);
	}

	async installDictionaryPackFromUrl(onComplete?: () => void) {
		const manifestUrl = await requestDictionaryManifestUrl(this.app);
		if (!manifestUrl) return;
		await this.installDictionaryPack(manifestUrl, onComplete);
	}

	async installDictionaryPackFromCatalog(onComplete?: () => void) {
		try {
			const catalog = await this.getDictionaryPackCatalog();
			const installed = await this.getInstalledDictionaryPacks();
			new DictionaryPackCatalogModal(this.app, catalog, installed, (url) => this.installDictionaryPack(url, onComplete)).open();
		} catch (error) {
			new Notice(error instanceof Error ? error.message : 'Could not load the dictionary catalog.');
		}
	}

	async getDictionaryPackCatalog() {
		let lastError: unknown;
		for (const catalogUrl of PACK_CATALOG_URLS) {
			try {
				const response = await requestUrl(catalogUrl);
				const catalog = response.json as Partial<DictionaryPackCatalog>;
				if (catalog.format !== 'mynary-pack-catalog-v1' || !Array.isArray(catalog.packs)) throw new Error('The dictionary catalog has an unsupported format.');
				const packs = catalog.packs.filter(isCatalogPackOption);
				return { format: catalog.format, generatedAt: typeof catalog.generatedAt === 'string' ? catalog.generatedAt : '', source: catalogUrl, packs };
			} catch (error) {
				lastError = error;
			}
		}
		throw lastError instanceof Error ? lastError : new Error('Could not load the dictionary catalog.');
	}

	private async installDictionaryPack(manifestUrl: string, onComplete?: () => void) {
		let downloadNotice: Notice | undefined;
		try {
			const validatedManifestUrl = validateHttpUrl(manifestUrl.trim());
			new Notice('Downloading dictionary pack manifest…');
			const manifestResponse = await requestUrl(validatedManifestUrl);
			const manifest = manifestResponse.json as Partial<DictionaryPackManifest>;
			if (!isValidDictionaryPackManifest(manifest)) throw new Error('The URL is not a valid Mynary pack manifest or is missing required fields or SHA-256 checksums.');
			const baseUrl = new URL('.', validatedManifestUrl).toString();
			downloadNotice = new Notice(`Preparing ${manifest.name ?? 'dictionary pack'}…`, 0);
			const fetchAsset = (file: string) => downloadPackAsset(new URL(file, baseUrl).toString(), downloadNotice!, file);
			const index = await fetchAsset(manifest.indexFile);
			const entries = await fetchAsset(manifest.entriesFile);
			const manager = new AssetManager(this.app.vault.adapter);
			const packId = manifest.id;
			const suffix = Math.random().toString(36).slice(2, 9);
			const stagingRoot = `.mynary/dictionary-staging/${packId}-${Date.now()}-${suffix}`;
			const installedRoot = `.mynary/dictionaries/${packId}-${manifest.version}-${suffix}`;
			const previousPaths = (await this.getInstalledDictionaryPacks()).filter((pack) => pack.id === packId).map((pack) => pack.storagePath);
			try {
				await manager.install({ id: `${packId}-index`, url: 'inline', destination: `${stagingRoot}/${manifest.indexFile}`, sha256: manifest.indexSha256 }, async () => index);
				await manager.install({ id: `${packId}-entries`, url: 'inline', destination: `${stagingRoot}/${manifest.entriesFile}`, sha256: manifest.entriesSha256 ?? manifest.sha256 }, async () => entries);
				await this.app.vault.adapter.write(`${stagingRoot}/manifest.json`, JSON.stringify(manifest, null, 2));
				const dictionaryRoot = '.mynary/dictionaries';
				if (!(await this.app.vault.adapter.exists(dictionaryRoot))) await this.app.vault.adapter.mkdir(dictionaryRoot);
				await this.app.vault.adapter.rename(stagingRoot, installedRoot);
			} catch (error) {
				if (await this.app.vault.adapter.exists(stagingRoot)) await this.app.vault.adapter.rmdir(stagingRoot, true);
				throw error;
			}
			for (const previousPath of previousPaths) {
				try { await this.app.vault.adapter.rmdir(previousPath, true); } catch { /* Keep a valid new pack if old-file cleanup fails. */ }
			}
			this.rebuildProvider();
			await this.cache.clear();
			downloadNotice.hide();
			downloadNotice = undefined;
			new Notice(`Installed offline ${manifest.name ?? manifest.language} dictionary.`);
			onComplete?.();
		} catch (error) {
			downloadNotice?.hide();
			new Notice(error instanceof Error ? error.message : 'Could not install dictionary pack.');
		}
	}

	async getInstalledDictionaryPacks() {
		const root = '.mynary/dictionaries';
		if (!(await this.app.vault.adapter.exists(root))) return [];
		const listing = await this.app.vault.adapter.list(root);
		const packs: Array<DictionaryPackManifest & { storagePath: string; filesReady: boolean }> = [];
		for (const folder of listing.folders) {
			try {
				const manifest = JSON.parse(await this.app.vault.adapter.read(`${folder}/manifest.json`)) as DictionaryPackManifest;
				if (manifest.format !== 'mynary-pack-v1' || typeof manifest.id !== 'string' || typeof manifest.language !== 'string') continue;
				const indexFile = typeof manifest.indexFile === 'string' ? manifest.indexFile : 'index.json';
				const entriesFile = typeof manifest.entriesFile === 'string' ? manifest.entriesFile : 'entries.jsonl';
				const safeAssets = isPackAssetFilename(indexFile) && isPackAssetFilename(entriesFile);
				const filesReady = safeAssets && await this.app.vault.adapter.exists(`${folder}/${indexFile}`) && await this.app.vault.adapter.exists(`${folder}/${entriesFile}`);
				packs.push({ ...manifest, indexFile, entriesFile, storagePath: folder, filesReady });
			} catch {
				// Ignore incomplete or manually removed packs.
			}
		}
		return packs.sort((left, right) => `${left.language}-${left.targetLanguage ?? ''}-${left.id}`.localeCompare(`${right.language}-${right.targetLanguage ?? ''}-${right.id}`)
			|| right.version.localeCompare(left.version));
	}

	isOfflineOnly(): boolean {
		if (this.settings.offlineDictionarySessionOnly && this.sessionOfflineOnly !== undefined) {
			return this.sessionOfflineOnly;
		}
		return this.settings.offlineDictionaryEnabled !== false && this.settings.offlineDictionaryFallback === 'offline-only';
	}

	async setOfflineOnly(value: boolean) {
		if (this.settings.offlineDictionarySessionOnly) {
			this.sessionOfflineOnly = value;
		} else {
			this.settings.offlineDictionaryFallback = value ? 'offline-only' : 'online';
			if (value && this.settings.offlineDictionaryEnabled === false) {
				this.settings.offlineDictionaryEnabled = true;
				this.rebuildProvider();
			}
			await this.saveSettings();
		}
		this.notifyLookupListeners();
	}

	async updateOfflinePackPreferences() {
		this.rebuildProvider();
		await this.saveSettings();
		this.notifyLookupListeners();
	}

	async hasInstalledOfflinePack(language = this.activeLanguage) {
		if (this.settings.offlineDictionaryEnabled === false) return false;
		const installed = await this.getInstalledDictionaryPacks();
		return selectOfflinePacks(installed, {
			activeLanguage: language,
			mode: this.settings.offlineDictionaryPackMode ?? 'auto',
			selectedPackIds: this.settings.offlineDictionarySelectedPacks ?? [],
			sourceLanguage: this.settings.offlineDictionarySourceLanguage ?? '',
			priority: this.settings.offlineDictionaryPriority ?? 'bilingual-first',
		}).length > 0;
	}

	async lookupFromOfflinePack(word: string, pack: DictionaryPackManifest & { storagePath: string }) {
		const query = normalizeSelection(word);
		if (!query) return;
		const requestId = ++this.lookupSequence;
		this.lastEntry = undefined;
		this.lastEntries = [];
		this.currentQuery = query;
		this.lookupStatus = 'loading';
		this.lookupError = '';
		this.lastLookupWasCached = false;
		this.notifyLookupListeners();
		try {
			const provider = new OfflineDictionaryProvider(this.app.vault.adapter, pack.storagePath);
			const entry = await provider.lookup(query);
			if (requestId !== this.lookupSequence) return;
			if (!entry) throw new Error(`“${query}” is not available in ${pack.name}.`);
			this.lastEntries = [entry];
			await this.setEntry(entry, query);
		} catch (error) {
			if (requestId !== this.lookupSequence) return;
			this.lookupStatus = 'error';
			this.lookupError = error instanceof Error ? error.message : 'Offline pack lookup failed.';
			this.notifyLookupListeners();
		}
	}

	async removeDictionaryPack(packId: string, storagePath?: string) {
		if (!/^[a-z0-9][a-z0-9._-]*$/u.test(packId)) return;
		const path = storagePath ?? `.mynary/dictionaries/${packId}`;
		if (await this.app.vault.adapter.exists(path)) await this.app.vault.adapter.rmdir(path, true);
		this.rebuildProvider();
		await this.cache.clear();
		new Notice(`Removed offline ${packId} dictionary pack.`);
	}

	async updateDictionaryPack(installed: DictionaryPackManifest) {
		try {
			const { packs } = await this.getDictionaryPackCatalog();
			const latest = packs.find((pack) => pack.id === installed.id);
			if (!latest?.manifestUrl) { new Notice(`${installed.name} is no longer listed in the current catalog. You can keep using or remove the installed copy.`); return; }
			if (!isPackUpdateAvailable(installed, latest)) { new Notice(`${installed.name} is up to date.`); return; }
			await this.installDictionaryPack(latest.manifestUrl);
		} catch (error) {
			new Notice(error instanceof Error ? error.message : 'Could not check for dictionary updates.');
		}
	}

	async testTranslationConnection() {
		try {
			const result = await this.translate('Hello', 'vi', 'auto');
			new Notice(`${translationProviderName(this.settings.translationProvider, this.settings.openAiCompatibleProtocol)} connected. Test result: ${result}`, 8000);
		} catch (error) {
			new Notice(error instanceof Error ? error.message : 'Could not connect to the translation provider.', 8000);
		}
	}

	openDictionaryPackManager() {
		new DictionaryPackManagerModal(this.app, this).open();
	}

	async saveTtsAudioToVault(word: string, language: string, source: AudioSource): Promise<string | undefined> {
		if (!source.url.startsWith('blob:')) {
			new Notice('Only generated server TTS audio can be saved to the vault.');
			return undefined;
		}
		const folder = normalizePath((this.settings.ttsAudioFolder ?? 'Vocabulary/Audio').trim() || 'Vocabulary/Audio');
		const parts = folder.split('/').filter(Boolean);
		let current = '';
		for (const part of parts) {
			current = current ? `${current}/${part}` : part;
			if (!this.app.vault.getAbstractFileByPath(current)) await this.app.vault.createFolder(current);
		}
		const ext = source.mimeType?.includes('mpeg') || source.mimeType?.includes('mp3')
			? 'mp3'
			: source.mimeType?.includes('ogg')
				? 'ogg'
				: source.mimeType?.includes('webm')
					? 'webm'
					: 'wav';
		const cleanName = (value: string) => value.replace(/[\\/:*?"<>|]+/gu, '-').trim() || 'audio';
		const filePath = normalizePath(`${folder}/${cleanName(word || 'word')}-${cleanName(language || 'en')}.${ext}`);
		const buffer = await readBlobUrl(source.url);


		const existing = this.app.vault.getAbstractFileByPath(filePath);
		if (existing instanceof TFile) {
			await this.app.vault.modifyBinary(existing, buffer);
		} else {
			await this.app.vault.createBinary(filePath, buffer);
		}
		new Notice(`Saved TTS audio to ${filePath}`);
		return filePath;
	}

	async generateTts(pronunciationIndex: number, word: string, language: string) {
		if (!this.provider.ttsAvailable) { new Notice('Enable offline speech in Mynary settings first.'); return; }
		const useFallback = !this.provider.ttsCreatesAudio && !this.provider.ttsAvailableFor(language);
		const fallbackProvider = useFallback ? createFallbackTtsProvider(this.settings, requestSupertonic, requestTtsBinary) : undefined;
		if (!this.provider.ttsAvailableFor(language) && !fallbackProvider) {
			new Notice(`No offline system voice is installed for ${language.toUpperCase()}.`);
			return;
		}
		try {
			if (!this.provider.ttsCreatesAudio && !fallbackProvider) {
				await this.provider.speakTts(word, language);
				return;
			}
			new Notice(fallbackProvider ? 'No local voice found; generating fallback TTS audio…' : 'Preparing TTS audio…');
			const source = fallbackProvider
				? await fallbackProvider.synthesize(word, language)
				: await this.provider.synthesizeTts(word, language);
			if (this.settings.ttsSaveToVault) {
				await this.saveTtsAudioToVault(word, language, source);
			}
			if (!this.lastEntry || this.lastEntry.word !== word || this.lastEntry.language !== language) return;
			const phonetics = this.lastEntry.phonetics.length
				? this.lastEntry.phonetics.map((pronunciation, index) => index === pronunciationIndex
					? { ...pronunciation, audio: [...(pronunciation.audio ?? []).filter((audio) => audio.provider !== 'tts'), source] }
					: pronunciation)
				: [{ text: '', audio: [source] }];
			this.lastEntry = { ...this.lastEntry, phonetics };
			this.notifyLookupListeners();
		} catch (error) {
			new Notice(error instanceof Error ? error.message : 'Could not generate TTS audio.');
		}
	}

	async readSelected(editor: Editor) {
		const text = editor.getSelection().trim();
		if (!text) { new Notice('Select text first.'); return; }
		await this.readText(text);
	}

	async readCurrentSelection() {
		const activeView = this.app.workspace.getActiveViewOfType(MarkdownView);
		if (activeView?.editor.getSelection().trim()) { await this.readSelected(activeView.editor); return; }
		for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
			if (!(leaf.view instanceof MarkdownView)) continue;
			if (leaf.view.editor.getSelection().trim()) { await this.readSelected(leaf.view.editor); return; }
		}
		new Notice('Select text first.');
	}

	private async readText(text: string) {
		if (!this.provider.ttsAvailable) { new Notice('Enable offline speech in Mynary settings first.'); return; }
		if (!this.provider.ttsAvailableFor(this.activeLanguage)) { new Notice(`No offline system voice is installed for ${this.activeLanguage.toUpperCase()}.`); return; }
		const normalizedText = text.replace(/\s+/g, ' ').trim();
		if (!normalizedText) { new Notice('Select some text first.'); return; }
		if (!this.provider.ttsCreatesAudio) {
			try {
				this.activeReader?.pause();
				this.activeReader = undefined;
				await this.provider.speakTts(normalizedText, this.activeLanguage);
			} catch (error) {
				new Notice(error instanceof Error ? error.message : 'Could not read the selected text.');
			}
			return;
		}
		const cacheKey = `${this.activeLanguage}:${normalizedText}`;
		try {
			let source = this.readAudioCache.get(cacheKey);
			if (!source) {
				new Notice('Generating speech…');
				let pending = this.readAudioInFlight.get(cacheKey);
				if (!pending) {
					pending = this.provider.synthesizeTts(normalizedText, this.activeLanguage).then((result) => ({ url: result.url, mimeType: result.mimeType }));
					this.readAudioInFlight.set(cacheKey, pending);
					void pending.finally(() => this.readAudioInFlight.delete(cacheKey));
				}
				source = await pending;
				this.readAudioCache.set(cacheKey, source);
			}
			this.activeReader?.pause();
			const player = new Audio();
			player.preload = 'auto';
			player.volume = 1;
			player.src = source.url;
			this.activeReader = player;
			await waitForAudioReady(player);
			await player.play();
		} catch (error) {
			new Notice(error instanceof Error ? error.message : 'Could not read the selected text.');
		}
	}

	private clearReadAudioCache() {
		this.activeReader?.pause();
		this.activeReader = undefined;
		window.speechSynthesis?.cancel();
		for (const source of this.readAudioCache.values()) URL.revokeObjectURL(source.url);
		this.readAudioCache.clear();
		this.readAudioInFlight.clear();
	}
	get activeLanguage() { return this.settings.defaultLanguage; }
	getHistory() { return this.history; }
	getVocabulary() { return this.vocabulary; }
	getReviewLog() { return this.reviewLog; }
	getSchedulingOptions(): VocabularySchedulingOptions {
		const steps = (this.settings.vocabularyLearningSteps ?? '1, 10')
			.split(/[\s,;]+/u)
			.map((part) => Number(part))
			.filter((n) => Number.isFinite(n) && n >= 1);
		return {
			algorithm: this.settings.vocabularyScheduler ?? 'sm2',
			retentionTarget: this.settings.vocabularyRetentionTarget ?? 0.9,
			learningStepsMinutes: steps.length ? steps : [1, 10],
		};
	}
	getVocabularyDecks() { return [...new Set([...(this.settings.vocabularyDecks ?? []), ...this.vocabulary.map((card) => card.deck), 'General'])].sort((a, b) => a.localeCompare(b)); }
	getNewCardsPerDay() { return this.settings.newCardsPerDay ?? 20; }

	async addVocabulary(entry: DictionaryEntry, status: VocabularyStatus = 'learning', requestedDeck?: string) {
		const choice = requestedDeck ? { deck: requestedDeck } : await this.chooseVocabularyDeck();
		if (!choice) return;
		const deck = choice.deck;
		this.settings.vocabularyDecks ??= ['General'];
		if (!this.settings.vocabularyDecks.includes(deck)) this.settings.vocabularyDecks.push(deck);
		const before = new Set(this.vocabulary.map((card) => card.id));
		this.vocabulary = addVocabularyCardsByMeaning(this.vocabulary, entry, status, Date.now(), deck);
		const created = this.vocabulary.filter((card) => !before.has(card.id));
		for (const card of created) card.filePath = await this.createVocabularyCardNote(card, choice.templateId);
		for (const card of this.vocabulary.filter((item) => before.has(item.id) && item.entry.word.toLocaleLowerCase() === entry.word.toLocaleLowerCase() && item.entry.language === entry.language)) {
			if (!card.filePath) card.filePath = await this.createVocabularyCardNote(card, choice.templateId);
		}
		await this.saveSettings();
		await this.persistVocabulary();
		new Notice(`Added ${created.length || 1} ${created.length === 1 ? 'flashcard' : 'flashcards'} for “${entry.word}” to ${deck}.`);
	}

	async createVocabularyDeck() {
		const choice = await this.chooseVocabularyDeck(true);
		if (!choice) return;
		const deck = choice.deck;
		this.settings.vocabularyDecks ??= ['General'];
		if (!this.settings.vocabularyDecks.includes(deck)) this.settings.vocabularyDecks.push(deck);
		await this.ensureVaultFolder(`${this.settings.vocabularyFolder ?? 'Vocabulary'}/${deck}`);
		await this.saveSettings();
		this.refreshVocabularyView();
	}

	private chooseVocabularyDeck(createOnly = false): Promise<{ deck: string; templateId?: string } | undefined> {
		const templates = this.settings.templates.filter((template) => template.type === 'flashcard');
		return new Promise((resolve) => new VocabularyDeckModal(this.app, this.getVocabularyDecks(), this.settings.defaultVocabularyDeck ?? 'General', templates, this.settings.defaultVocabularyTemplateId ?? templates[0]?.id ?? '', resolve, createOnly).open());
	}

	async setVocabularyCardStatus(card: VocabularyCard, status: VocabularyStatus) {
		this.vocabulary = this.vocabulary.map((item) => item.id === card.id ? setVocabularyStatus(item, status) : item);
		const updated = this.vocabulary.find((item) => item.id === card.id);
		if (updated) await this.syncVocabularyCardToNote(updated);
		await this.persistVocabulary();
		this.refreshVocabularyView();
	}

	async moveVocabularyCard(card: VocabularyCard, deck: string) {
		const updated = { ...card, deck };
		if (card.filePath) {
			const source = this.app.vault.getAbstractFileByPath(card.filePath);
			if (source && 'extension' in source) {
				const folder = `${this.settings.vocabularyFolder ?? 'Vocabulary'}/${deck}`;
				await this.ensureVaultFolder(folder);
				let destination = `${folder}/${card.entry.word.replace(/[\\/:*?"<>|]/gu, '-')}.md`;
				let suffix = 2;
				while (await this.app.vault.adapter.exists(destination) && destination !== card.filePath) destination = `${folder}/${card.entry.word.replace(/[\\/:*?"<>|]/gu, '-')}-${suffix++}.md`;
				await this.app.fileManager.renameFile(source, destination);
				updated.filePath = destination;
			}
		}
		this.vocabulary = this.vocabulary.map((item) => item.id === card.id ? updated : item);
		await this.syncVocabularyCardToNote(updated);
		this.settings.vocabularyDecks ??= ['General'];
		if (!this.settings.vocabularyDecks.includes(deck)) this.settings.vocabularyDecks.push(deck);
		await this.saveSettings();
		await this.persistVocabulary();
		this.refreshVocabularyView();
	}

	async rateVocabularyCard(card: VocabularyCard, rating: ReviewRating) {
		const now = Date.now();
		const scheduling = this.getSchedulingOptions();
		this.vocabulary = this.vocabulary.map((item) => item.id === card.id ? reviewVocabularyCard(item, rating, now, scheduling) : item);
		this.reviewLog = [...this.reviewLog, { timestamp: now, deck: card.deck, rating }].slice(-5000);
		const updated = this.vocabulary.find((item) => item.id === card.id);
		if (updated) await this.syncVocabularyCardToNote(updated);
		await this.persistVocabulary();
		this.refreshVocabularyView();
	}

	async buryVocabularyCard(card: VocabularyCard) {
		const now = Date.now();
		this.vocabulary = this.vocabulary.map((item) => item.id === card.id ? buryVocabularyCard(item, now) : item);
		const updated = this.vocabulary.find((item) => item.id === card.id);
		if (updated) await this.syncVocabularyCardToNote(updated);
		await this.persistVocabulary();
		this.refreshVocabularyView();
	}

	async suspendVocabularyCard(card: VocabularyCard) {
		this.vocabulary = this.vocabulary.map((item) => item.id === card.id ? suspendVocabularyCard(item) : item);
		const updated = this.vocabulary.find((item) => item.id === card.id);
		if (updated) await this.syncVocabularyCardToNote(updated);
		await this.persistVocabulary();
		this.refreshVocabularyView();
	}

	async speakWord(word: string, language: string): Promise<void> {
		if (!this.provider.ttsAvailable) { new Notice('Enable offline speech in Mynary settings first.'); return; }
		const useFallback = !this.provider.ttsCreatesAudio && !this.provider.ttsAvailableFor(language);
		const fallbackProvider = useFallback ? createFallbackTtsProvider(this.settings, requestSupertonic, requestTtsBinary) : undefined;
		try {
			if (!this.provider.ttsCreatesAudio && !fallbackProvider) {
				await this.provider.speakTts(word, language);
				return;
			}
			const source = fallbackProvider
				? await fallbackProvider.synthesize(word, language)
				: await this.provider.synthesizeTts(word, language);
			this.activeReader?.pause();
			const player = new Audio();
			player.preload = 'auto';
			player.volume = 1;
			player.src = source.url;
			this.activeReader = player;
			await waitForAudioReady(player);
			await player.play();
		} catch (error) {
			new Notice(error instanceof Error ? error.message : 'Could not play pronunciation.');
		}
	}

	async createClozeCard(card: VocabularyCard): Promise<void> {
		const example = card.entry.meanings.flatMap((m) => m.definitions.flatMap((d) => d.examples)).find((ex) => ex.trim().length > 0)
			?? (this.lastLookupContext?.sentence && this.lastLookupContext.sentence.toLocaleLowerCase().includes(card.entry.word.toLocaleLowerCase()) ? this.lastLookupContext.sentence : '');
		if (!example) {
			new Notice(`No example sentence available for “${card.entry.word}” to create a cloze card.`);
			return;
		}
		const clozeText = buildClozeSentence(example, card.entry.word);
		const folder = `${this.settings.vocabularyFolder ?? 'Vocabulary'}/${card.deck}`;
		await this.ensureVaultFolder(folder);
		const base = `${card.entry.word.replace(/[\\/:*?"<>|]/gu, '-').trim() || 'Vocabulary'} [${card.entry.language.toUpperCase()}] cloze`;
		const path = await this.uniqueVaultPath(`${folder}/${base}.md`);
		const back = card.entry.meanings.flatMap((m) => m.definitions.map((d) => d.text)).filter(Boolean).join('\n\n') || card.entry.word;
		const content = `---\nmynary-language: ${card.entry.language}\nmynary-deck: ${JSON.stringify(card.deck)}\nmynary-status: "learning"\n---\n\n# ${card.entry.word} (Cloze)\n\n<!-- mynary:front:start -->\n${clozeText}\n<!-- mynary:front:end -->\n\n## Answer\n\n<!-- mynary:back:start -->\n**${card.entry.word}**\n\n${back}\n<!-- mynary:back:end -->\n\n## Notes\n`;
		await this.app.vault.create(path, content);
		await this.queueVocabularyImport(path);
		new Notice(`Created cloze flashcard: ${path}`);
	}

	openBatchImport() {
		new BatchImportModal(this.app, this).open();
	}

	async readVocabularyNoteEditable(card: VocabularyCard): Promise<InlineCardContent> {
		const file = card.filePath ? this.app.vault.getAbstractFileByPath(card.filePath) : null;
		if (!(file instanceof TFile)) {
			return {
				front: card.entry.word,
				back: card.entry.meanings.flatMap((m) => m.definitions.map((d) => d.text)).filter(Boolean).join('\n\n'),
				notes: '',
			};
		}
		const text = await this.app.vault.cachedRead(file);
		return {
			front: extractFlashcardSide(text, 'front') ?? card.entry.word,
			back: extractFlashcardSide(text, 'back') ?? '',
			notes: extractLegacyNotes(text),
		};
	}

	async saveVocabularyNoteEditable(card: VocabularyCard, content: InlineCardContent): Promise<void> {
		const file = card.filePath ? this.app.vault.getAbstractFileByPath(card.filePath) : null;
		if (file instanceof TFile) {
			let markdown = await this.app.vault.cachedRead(file);
			const withFront = replaceFlashcardSide(markdown, 'front', content.front);
			if (withFront !== undefined) markdown = withFront;
			const withBack = replaceFlashcardSide(markdown, 'back', content.back);
			if (withBack !== undefined) markdown = withBack;
			markdown = replaceNotesSection(markdown, content.notes);
			await this.app.vault.modify(file, markdown);
		}
		this.vocabulary = this.vocabulary.map((item) => {
			if (item.id !== card.id) return item;
			const updatedMeanings = content.back.trim()
				? [{ definitions: [{ text: content.back.trim(), examples: [] }] }]
				: item.entry.meanings;
			return { ...item, entry: { ...item.entry, meanings: updatedMeanings } };
		});
		await this.persistVocabulary();
		new Notice(`Updated flashcard “${card.entry.word}”.`);
		this.refreshVocabularyView();
	}

	async removeVocabularyCard(card: VocabularyCard) {
		this.vocabulary = this.vocabulary.filter((item) => item.id !== card.id);
		await this.persistVocabulary();
		this.refreshVocabularyView();
	}

	async openVocabularyNote(card: VocabularyCard) {
		const file = card.filePath ? this.app.vault.getAbstractFileByPath(card.filePath) : null;
		if (file && 'extension' in file) await this.app.workspace.getLeaf(false).openFile(file as import('obsidian').TFile);
		else new Notice('Card note is missing. Add this word again to create a note.');
	}

	async readVocabularyNote(card: VocabularyCard, side: 'front' | 'back' = 'back') {
		const file = card.filePath ? this.app.vault.getAbstractFileByPath(card.filePath) : null;
		if (!file || !('extension' in file)) return undefined;
		const text = await this.app.vault.cachedRead(file as import('obsidian').TFile);
		const extracted = extractFlashcardSide(text, side);
		// Older generated notes accidentally nested the complete card body inside the back markers.
		if (side === 'back' && extracted && hasFlashcardSide(extracted, 'front')) return undefined;
		return extracted;
	}

	private async createVocabularyCardNote(card: VocabularyCard, templateId?: string) {
		const folder = `${this.settings.vocabularyFolder ?? 'Vocabulary'}/${card.deck}`;
		await this.ensureVaultFolder(folder);
		const base = `${card.entry.word.replace(/[\\/:*?"<>|]/gu, '-').trim() || 'Vocabulary'} [${card.entry.language.toUpperCase()}]${card.senseCount && card.senseCount > 1 ? `-${card.senseIndex}` : ''}`;
		let path = `${folder}/${base}.md`;
		let suffix = 2;
		while (await this.app.vault.adapter.exists(path)) path = `${folder}/${base}-${suffix++}.md`;
		const template = this.settings.templates.find((item) => item.id === templateId && item.type === 'flashcard') ?? this.settings.templates.find((item) => item.type === 'flashcard');
		const targetLanguage = this.settings.vocabularyAnswerLanguage ?? '';
		let content = prepareFlashcardNote(card.entry, template?.content ?? '', targetLanguage).content;
		content = addVocabularyFrontmatter(content, card);
		await this.app.vault.create(path, content);
		return path;
	}

	async openLegacyFlashcardMigration(filePath?: string) {
		const root = (this.settings.vocabularyFolder ?? 'Vocabulary').replace(/\/+$/u, '');
		const folder = this.app.vault.getAbstractFileByPath(root);
		if (!filePath && !(folder instanceof TFolder)) { new Notice(`No flashcard notes found in ${root}.`); return; }
		const candidates: LegacyFlashcardCandidate[] = [];
		const activeFile = filePath ? this.app.vault.getAbstractFileByPath(filePath) : undefined;
		const files = filePath ? activeFile instanceof TFile ? [activeFile] : [] : folder instanceof TFolder ? markdownFilesIn(folder) : [];
		for (const file of files) {
			const markdown = await this.app.vault.cachedRead(file);
			const refreshable = isLegacyFlashcardNote(markdown);
			const needsLanguageLabel = !hasLanguageLabelInFilename(file.path);
			if (!refreshable && (!needsLanguageLabel || !isMynaryFlashcardNote(markdown))) continue;
			const word = getLegacyFlashcardWord(markdown);
			if (!word) continue;
			const language = getLegacyFlashcardLanguage(markdown, file.path, this.settings.languages.map((item) => item.code), this.activeLanguage);
			candidates.push({ file, word, language, markdown, refreshable, needsLanguageLabel });
		}
		if (!candidates.length) { new Notice(filePath ? 'The active note is not a recognized legacy Mynary flashcard.' : 'No older Mynary flashcards were detected in the vocabulary folder.'); return; }
		const templates = this.settings.templates.filter((item) => item.type === 'flashcard');
		new LegacyFlashcardMigrationModal(this.app, candidates, templates, this.settings.defaultVocabularyTemplateId ?? '', (selected, templateId, mode) => this.migrateLegacyFlashcards(selected, templateId, mode)).open();
	}

	private async migrateLegacyFlashcards(candidates: LegacyFlashcardCandidate[], templateId: string, mode: LegacyFlashcardUpgradeMode) {
		if (mode === 'refresh' && candidates.length > MAX_LEGACY_FLASHCARD_REFRESHES) {
			new Notice(`Refresh up to ${MAX_LEGACY_FLASHCARD_REFRESHES} notes at a time to limit Wiktionary requests.`);
			return;
		}
		const template = mode === 'refresh' ? this.settings.templates.find((item) => item.id === templateId && item.type === 'flashcard') : undefined;
		if (mode === 'refresh' && !template) { new Notice('Select a valid flashcard template.'); return; }
		let upgraded = 0;
		let addedCards = 0;
		const failed: string[] = [];
		for (const candidate of candidates) {
			try {
				const oldContent = candidate.markdown ?? await this.app.vault.cachedRead(candidate.file);
				if (mode === 'tag') {
					if (!candidate.needsLanguageLabel) continue;
					const oldPath = candidate.file.path;
					const newPath = await this.uniqueVaultPath(languageLabeledNotePath(oldPath, candidate.word, candidate.language), oldPath);
					if (newPath !== oldPath) {
						await this.app.vault.rename(candidate.file, newPath);
						this.vocabulary = this.vocabulary.map((card) => card.filePath === oldPath ? { ...card, filePath: newPath } : card);
					}
					upgraded++;
					continue;
				}
				if (!candidate.refreshable) throw new Error('This card is already in the current format and can only receive a language label.');
				const entry = mergeLegacyFlashcardData(await this.provider.lookup(candidate.word, candidate.language, true), oldContent);
				const deckRoot = `${(this.settings.vocabularyFolder ?? 'Vocabulary').replace(/\/+$/u, '')}/`;
				const relative = candidate.file.path.startsWith(deckRoot) ? candidate.file.path.slice(deckRoot.length) : '';
				const deck = relative.includes('/') ? relative.slice(0, relative.lastIndexOf('/')) || 'General' : 'General';
				const generatedCards = addVocabularyCardsByMeaning([], entry, 'learning', Date.now(), deck)
					.sort((a, b) => (a.senseIndex ?? 1) - (b.senseIndex ?? 1));
				const conflicts = generatedCards.filter((item) => {
					const existing = this.vocabulary.find((stored) => stored.id === item.id);
					return existing?.filePath && existing.filePath !== candidate.file.path;
				});
				if (conflicts.length) throw new Error('A modern Mynary card for this word already exists in another note. Resolve that duplicate first.');
				const oldCard = this.vocabulary.find((item) => item.filePath === candidate.file.path);
				const migratedCards: VocabularyCard[] = [];
				for (let index = 0; index < generatedCards.length; index++) {
					const generated = generatedCards[index]!;
					const existing = this.vocabulary.find((item) => item.id === generated.id);
					const card: VocabularyCard = existing
						? { ...generated, ...existing, entry: generated.entry, senseIndex: generated.senseIndex, senseCount: generated.senseCount }
						: { ...generated };
					if (index === 0) {
						card.filePath = candidate.file.path;
						let content = prepareFlashcardNote(card.entry, template!.content, this.settings.vocabularyAnswerLanguage ?? '').content;
						const personalNotes = extractLegacyNotes(oldContent);
						if (personalNotes) content = `${content.trimEnd()}\n\n${personalNotes}\n`;
						await this.app.vault.modify(candidate.file, addVocabularyFrontmatter(content, card));
						const oldPath = candidate.file.path;
						const labeledPath = await this.uniqueVaultPath(languageLabeledNotePath(oldPath, candidate.word, candidate.language, card.senseIndex, card.senseCount), oldPath);
						if (labeledPath !== oldPath) {
							await this.app.vault.rename(candidate.file, labeledPath);
							card.filePath = labeledPath;
						}
					} else if (!card.filePath) {
						card.filePath = await this.createVocabularyCardNote(card, templateId);
						addedCards++;
					}
					migratedCards.push(card);
				}
				this.vocabulary = [...this.vocabulary.filter((item) => !migratedCards.some((card) => card.id === item.id) && item.id !== oldCard?.id), ...migratedCards].slice(0, 1000);
				upgraded++;
			} catch (error) {
				failed.push(`${candidate.word} (${candidate.language}): ${error instanceof Error ? error.message : 'lookup failed'}`);
			}
		}
		if (upgraded && mode === 'refresh') { await this.persistVocabulary(); await this.rescanVocabularyNotes(); }
		if (upgraded && mode === 'tag') await this.persistVocabulary();
		new Notice(mode === 'tag'
			? `Added language labels to ${upgraded} card${upgraded === 1 ? '' : 's'}${failed.length ? `. ${failed.join('; ')}` : '.'}`
			: `Refreshed ${upgraded} old card${upgraded === 1 ? '' : 's'} and created ${addedCards} additional card${addedCards === 1 ? '' : 's'}${failed.length ? `. ${failed.join('; ')}` : '.'}`, 8000);
	}

	private async ensureVaultFolder(path: string) {
		let current = '';
		for (const part of path.split('/').filter(Boolean)) {
			current = current ? `${current}/${part}` : part;
			if (!(await this.app.vault.adapter.exists(current))) await this.app.vault.createFolder(current);
		}
	}

	private async uniqueVaultPath(path: string, currentPath?: string) {
		if (path === currentPath || !(await this.app.vault.adapter.exists(path))) return path;
		const extension = path.slice(path.lastIndexOf('.'));
		const stem = path.slice(0, -extension.length);
		let suffix = 2;
		while (await this.app.vault.adapter.exists(`${stem}-${suffix}${extension}`)) suffix++;
		return `${stem}-${suffix}${extension}`;
	}

	async exportVocabularyFile(format: 'json' | 'csv' | 'anki') {
		if (!this.vocabulary.length) { new Notice('Your vocabulary list is empty.'); return; }
		const extension = format === 'anki' ? 'txt' : format;
		const base = `Mynary-vocabulary-${new Date().toISOString().slice(0, 10)}.${extension}`;
		let path = base;
		let suffix = 2;
		while (await this.app.vault.adapter.exists(path)) path = base.replace(`.${extension}`, `-${suffix++}.${extension}`);
		const audioByCardId: Record<string, string> = {};
		if (format === 'anki' && this.settings.ankiExportIncludeAudio !== false) {
			const audioFolder = normalizePath((this.settings.ttsAudioFolder ?? 'Vocabulary/Audio').trim() || 'Vocabulary/Audio');
			const folder = this.app.vault.getAbstractFileByPath(audioFolder);
			if (folder instanceof TFolder) {
				const files = folder.children.filter((child): child is TFile => child instanceof TFile);
				for (const card of this.vocabulary) {
					const cleanWord = card.entry.word.replace(/[\\/:*?"<>|]+/gu, '-').trim();
					const cleanLang = card.entry.language.replace(/[\\/:*?"<>|]+/gu, '-').trim();
					const match = files.find((f) => f.basename.toLowerCase() === `${cleanWord}-${cleanLang}`.toLowerCase());
					if (match) audioByCardId[card.id] = match.name;
				}
			}
		}
		const content = exportVocabulary(this.vocabulary, format, format === 'anki' ? {
			richHtml: this.settings.ankiExportRichHtml !== false,
			audioByCardId,
			includeAnkiTts: this.settings.ankiExportIncludeTts !== false,
		} : undefined);
		await this.app.vault.create(path, content);
		if (format === 'anki') {
			const mediaFiles = [...new Set(Object.values(audioByCardId))];
			if (mediaFiles.length) {
				const checklistPath = path.replace(/\.txt$/u, '-media-checklist.txt');
				const checklist = [
					'Mynary Anki media import checklist',
					'',
					'1. Import the matching Mynary vocabulary .txt file into Anki.',
					'2. Copy these audio files from the configured Mynary audio folder into Anki’s collection.media folder.',
					'3. Keep each filename unchanged so the [sound:...] fields resolve.',
					'',
					...mediaFiles.sort((a, b) => a.localeCompare(b)),
					'',
				].join('\n');
				await this.app.vault.create(checklistPath, checklist);
				new Notice(`Exported Anki file and media checklist to ${path} and ${checklistPath}.`);
				return;
			}
		}
		new Notice(`Exported vocabulary to ${path}.`);
	}

	async createVocabularyNotes(cards: VocabularyCard[]) {
		let created = 0;
		const failed: string[] = [];
		for (const card of cards) {
			try {
				const templateId = this.settings.languageTemplateIds?.[card.entry.language] ?? this.settings.defaultTemplateId;
				const noteSettings = { ...this.settings, noteFolder: `${this.settings.vocabularyFolder ?? 'Vocabulary'}/${card.deck}` };
				await createVocabularyNote(this.app, card.entry, noteSettings, templateId, { targetLanguage: this.settings.mtranTargetLanguages[card.entry.language] ?? this.settings.mtranTargetLanguage });
				created++;
			} catch (error) {
				failed.push(`${card.entry.word}: ${error instanceof Error ? error.message : 'failed'}`);
			}
		}
		new Notice(`Created ${created} vocabulary note${created === 1 ? '' : 's'}${failed.length ? `. ${failed.length} skipped or failed: ${failed.join('; ')}` : '.'}`, 8000);
	}

	async activateVocabularyView(dueOnly = false) {
		let leaf = this.app.workspace.getLeavesOfType(VIEW_TYPE_VOCABULARY)[0];
		if (!leaf) {
			const rightLeaf = this.app.workspace.getRightLeaf(false);
			if (rightLeaf) { leaf = rightLeaf; await leaf.setViewState({ type: VIEW_TYPE_VOCABULARY, active: true }); }
		}
		if (leaf) {
			(leaf.view as VocabularyView).setDueOnly(dueOnly);
			await this.app.workspace.revealLeaf(leaf);
		}
	}

	private async persistVocabulary() {
		const raw = await this.loadData() as unknown;
		await this.saveData({ ...(isRecord(raw) ? raw : {}), vocabulary: this.vocabulary, reviewLog: this.reviewLog });
	}

	async rescanVocabularyNotes() {
		await this.queueVocabularyImport();
		this.refreshVocabularyView();
		new Notice(`Scanned the ${this.settings.vocabularyFolder ?? 'Vocabulary'} folder. ${this.vocabulary.length} vocabulary cards are available.`);
	}

	private scheduleVocabularyImport(file: TFile) {
		const root = `${(this.settings.vocabularyFolder ?? 'Vocabulary').replace(/\/+$/u, '')}/`;
		if (!file.path.startsWith(root)) return;
		const oldTimer = this.vocabularySyncTimers.get(file.path);
		if (oldTimer !== undefined) window.clearTimeout(oldTimer);
		const timer = window.setTimeout(() => {
			this.vocabularySyncTimers.delete(file.path);
			void this.queueVocabularyImport(file.path);
		}, 350);
		this.vocabularySyncTimers.set(file.path, timer);
	}

	private queueVocabularyImport(onlyPath?: string): Promise<void> {
		this.vocabularyImportQueue = this.vocabularyImportQueue
			.then(() => this.importSyncedVocabularyNotes(onlyPath))
			.catch((error: unknown) => console.warn('Mynary could not scan synced vocabulary notes.', error));
		return this.vocabularyImportQueue;
	}

	private async importSyncedVocabularyNotes(onlyPath?: string) {
		const result = await importSyncedVocabularyNotes(this.app, this.vocabulary, this.settings.vocabularyFolder ?? 'Vocabulary', onlyPath);
		if (result.changed) {
			this.vocabulary = result.cards;
			await this.persistVocabulary();
			this.refreshVocabularyView();
		}
	}

	private async syncVocabularyCardToNote(card: VocabularyCard) {
		if (!card.filePath) return;
		const file = this.app.vault.getAbstractFileByPath(card.filePath);
		if (!(file instanceof TFile)) return;
		await this.app.fileManager.processFrontMatter(file, (frontmatter) => {
			Object.assign(frontmatter, vocabularyCardFrontmatter(card));
		});
	}

	private refreshVocabularyView() {
		this.app.workspace.getLeavesOfType(VIEW_TYPE_VOCABULARY).forEach((leaf) => (leaf.view as VocabularyView).render());
	}

	async removeHistoryItem(word: string) {
		this.history = this.history.filter((item) => item !== word);
		await this.persistHistory();
		this.notifyLookupListeners();
	}

	private commandWithEntry(checking: boolean, action: () => Promise<void>) {
		if (!this.lastEntry) return false;
		if (!checking) void action();
		return true;
	}

	async lookupSelected(editor: Editor) {
		const selection = analyzeSelection(editor.getSelection());
		if (!selection.text) { new Notice('Select a word first.'); return; }
		const from = editor.posToOffset(editor.getCursor('from'));
		const to = editor.posToOffset(editor.getCursor('to'));
		const sentence = extractSurroundingSentence(editor.getValue(), from, to);
		const activeFile = this.app.workspace.getActiveFile();
		this.lastLookupContext = sentence || activeFile ? { sentence, sourceNotePath: activeFile?.path ?? '', sourceNoteLink: activeFile ? `[[${activeFile.basename}]]` : '' } : undefined;
		new LookupModal(this.app, this, selection.text, selection.tooLong).open();
	}

	async lookupCurrentSelection() {
		const activeView = this.app.workspace.getActiveViewOfType(MarkdownView);
		if (activeView?.editor.getSelection().trim()) {
			await this.lookupSelected(activeView.editor);
			return;
		}
		for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
			if (!(leaf.view instanceof MarkdownView)) continue;
			if (leaf.view.editor.getSelection().trim()) {
				await this.lookupSelected(leaf.view.editor);
				return;
			}
		}
		new Notice('Select a word in a note first.');
	}

	async translateSelected(editor: Editor) {
		const text = editor.getSelection().trim();
		if (!text) { new Notice('Select text first.'); return; }
		if (!this.settings.translationEnabled) { new Notice('Enable translation in Mynary settings first.'); return; }
		new TranslationModal(this.app, this, text).open();
	}

	async translateCurrentSelection() {
		const activeView = this.app.workspace.getActiveViewOfType(MarkdownView);
		if (activeView?.editor.getSelection().trim()) { this.openTranslation(activeView.editor.getSelection()); return; }
		for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
			if (!(leaf.view instanceof MarkdownView)) continue;
			const selection = leaf.view.editor.getSelection().trim();
			if (selection) { this.openTranslation(selection); return; }
		}
		new Notice('Select text in a note first.');
	}

	openTranslation(text: string) {
		const normalized = text.trim();
		if (!normalized) { new Notice('Select text first.'); return; }
		if (!this.settings.translationEnabled) { new Notice('Enable translation in Mynary settings first.'); return; }
		new TranslationModal(this.app, this, normalized).open();
	}

	async translate(text: string, targetLanguage = this.settings.mtranTargetLanguage, sourceLanguageSetting: 'current' | 'auto' = this.settings.mtranSourceLanguage) {
		const sourceLanguage = sourceLanguageSetting === 'auto' ? 'auto' : this.activeLanguage;
		if (this.settings.translationProvider === 'libretranslate') {
			return new LibreTranslateProvider(requestTranslation, this.settings.libreTranslateEndpoint, this.settings.libreTranslateApiKey, this.settings.mtranServerTimeoutMs).translate(text, sourceLanguage, targetLanguage);
		}
		if (this.settings.translationProvider === 'openai-compatible') {
			return new OpenAiCompatibleTranslationProvider(
				requestTranslation,
				this.settings.openAiCompatibleEndpoint,
				this.settings.openAiCompatibleModel,
				this.settings.openAiCompatibleApiKey,
				this.settings.openAiCompatibleProtocol,
				this.settings.mtranServerTimeoutMs,
			).translate(text, sourceLanguage, targetLanguage);
		}
		return new MTranServerProvider(requestMTranServer, this.settings.mtranServerEndpoint, this.settings.mtranServerToken, this.settings.mtranServerTimeoutMs).translate(text, sourceLanguage, targetLanguage);
	}

	async suggestOfflineWords(prefix: string, limit = 8): Promise<string[]> {
		if (this.settings.offlineDictionaryEnabled === false || this.settings.offlineSearchAutocomplete === false) return [];
		return this.provider.suggestOffline(prefix, this.activeLanguage, limit);
	}

	async lookup(word: string, language = this.activeLanguage, forceRefresh = false, offlineOnly = false, forceOnline = false): Promise<DictionaryEntry | undefined> {
		const normalized = normalizeSelection(word);
		if (!normalized) return undefined;
		const requestId = ++this.lookupSequence;
		this.lastEntry = undefined;
		this.lastEntries = [];
		this.currentQuery = normalized;
		this.lookupStatus = 'loading';
		this.lookupError = '';
		this.lastLookupWasCached = false;
		this.notifyLookupListeners();
		const forceOffline = !forceOnline && (offlineOnly || this.isOfflineOnly());
		const key = `${CACHE_FORMAT_VERSION}:${language}:${normalized.toLowerCase()}`;
		try {
			if (!forceOnline && this.settings.offlineDictionaryEnabled !== false) {
				const offlineEntries = await this.provider.lookupOfflineEntries(normalized, language, this.settings.offlineFuzzySearch !== false);
				if (requestId !== this.lookupSequence) return undefined;
				if (offlineEntries.length > 0) {
					this.lastEntries = offlineEntries;
					await this.setEntry(offlineEntries[0]!, normalized);
					return offlineEntries[0];
				}
				if (forceOffline) {
					throw new Error(`No offline entry found for “${normalized}”. Adjust pack selection or disable Packs only to search online.`);
				}
			} else if (forceOffline) {
				throw new Error('Offline dictionary packs are disabled in Settings.');
			}
			const cached = await this.cache.get(key);
			if (requestId !== this.lookupSequence) return undefined;
			if (cached && !forceRefresh) {
				this.lastLookupWasCached = true;
				this.lastEntries = [cached];
				await this.setEntry(cached, normalized);
				return cached;
			}
			const entry = await this.provider.lookup(normalized, language, true);
			if (requestId !== this.lookupSequence) return undefined;
			this.lastEntries = [entry];
			await this.cache.set(key, entry);
			if (requestId !== this.lookupSequence) return undefined;
			await this.setEntry(entry, normalized);
			return entry;
		} catch (error) {
			if (requestId !== this.lookupSequence) return undefined;
			this.lookupStatus = 'error';
			this.lookupError = error instanceof Error ? error.message : 'Dictionary lookup failed.';
			this.notifyLookupListeners();
			return undefined;
		}
	}

	async refreshLookup() {
		if (!this.currentQuery) return;
		await this.lookup(this.currentQuery, this.lastEntry?.language ?? this.activeLanguage, true);
	}

	private async setEntry(entry: DictionaryEntry, historyWord: string) {
		this.lastEntry = entry;
		this.lookupStatus = 'success';
		this.lookupError = '';
		this.history = [historyWord, ...this.history.filter((item) => item !== historyWord)].slice(0, 20);
		await this.persistHistory();
		this.notifyLookupListeners();
	}

	private async persistHistory() {
		this.historySave = this.historySave.then(async () => {
			const raw = await this.loadData() as unknown;
			const existing = isRecord(raw) ? raw : {};
			await this.saveData({ ...existing, history: this.history });
		});
		await this.historySave;
	}

	subscribeLookup(listener: LookupListener) {
		this.lookupListeners.add(listener);
		return () => this.lookupListeners.delete(listener);
	}

	private notifyLookupListeners() {
		this.lookupListeners.forEach((listener) => listener(this.lookupStatus));
		this.app.workspace.getLeavesOfType(VIEW_TYPE_DICTIONARY).forEach((leaf) => (leaf.view as DictionaryView).render());
	}

	async activateView() {
		let leaf = this.app.workspace.getLeavesOfType(VIEW_TYPE_DICTIONARY)[0];
		if (!leaf) {
			const rightLeaf = this.app.workspace.getRightLeaf(false);
			if (rightLeaf) {
				leaf = rightLeaf;
				await leaf.setViewState({ type: VIEW_TYPE_DICTIONARY, active: true });
			}
		}
		if (leaf) await this.app.workspace.revealLeaf(leaf);
	}

	async insertResult() {
		if (this.lastEntry) { openTemplatePicker(this.app, this, this.lastEntry, 'insert'); return; }
	}

	async applyTemplateAction(action: TemplateAction, templateId: string, entry: DictionaryEntry) {
		const selectedTemplateId = action === 'note' ? this.settings.languageTemplateIds?.[entry.language] ?? templateId : templateId;
		const template = this.settings.templates.find((item) => item.id === selectedTemplateId);
		if (!template) { new Notice('Template not found.'); return; }
		try {
			const templateContext = { targetLanguage: this.settings.mtranTargetLanguages[entry.language] ?? this.settings.mtranTargetLanguage, contextSentence: this.lastLookupContext?.sentence, sourceNote: this.lastLookupContext?.sourceNoteLink };
			const content = renderTemplate(entry, template.content, templateContext);
			if (action === 'insert') {
				const editor = this.app.workspace.getActiveViewOfType(MarkdownView)?.editor;
				if (!editor) { new Notice('Open a Markdown note before inserting.'); return; }
				editor.replaceSelection(content);
				new Notice(`Inserted using “${template.name}”.`);
				return;
			}
			const file = await createVocabularyNote(this.app, entry, this.settings, template.id, templateContext);
			new Notice(`Created ${file.path} using “${template.name}”.`);
		} catch (error) {
			new Notice(error instanceof Error ? error.message : 'Template action failed.');
		}
	}

	async createNote() {
		if (this.lastEntry) openTemplatePicker(this.app, this, this.lastEntry, 'note');
	}

	openTemplateManager() {
		new TemplateManagerModal(this.app, this).open();
	}

	openTemplatePickerForEntry(entry: DictionaryEntry, action: TemplateAction) {
		openTemplatePicker(this.app, this, entry, action);
	}

	renderLookupActions(container: HTMLElement, entry: DictionaryEntry) {
		const actions = container.createDiv('mynary-actions');
		const save = actions.createEl('details', { cls: 'mynary-action-menu' });
		const summary = save.createEl('summary', { attr: { title: 'Insert or create a note', 'aria-label': 'Save lookup result' } });
		setIcon(summary, 'save'); summary.createSpan({ text: ' Save' });
		for (const [action, icon, label] of [['insert', 'text-cursor-input', 'Insert'], ['note', 'file-plus-2', 'Create note']] as const) {
			const option = save.createEl('button', { cls: 'mynary-action-menu-item' });
			setIcon(option, icon); option.createSpan({ text: label });
			option.addEventListener('click', () => { save.open = false; this.openTemplatePickerForEntry(entry, action); });
		}
		const iconButton = (icon: string, label: string, handler: (button: HTMLButtonElement) => void) => {
			const button = actions.createEl('button', { cls: 'mynary-icon-action', attr: { title: label, 'aria-label': label } });
			setIcon(button, icon); button.addEventListener('click', () => handler(button)); return button;
		};
		iconButton('refresh-cw', 'Refresh lookup', () => void this.refreshLookup());
		iconButton('languages', 'Translate this word or phrase', () => this.openTranslation(entry.word));
		iconButton('bookmark-plus', 'Add to vocabulary', () => void this.addVocabulary(entry));
		const offline = iconButton('hard-drive-download', 'Choose an installed offline pack', (button) => {
			void this.getInstalledDictionaryPacks().then((packs) => {
				const matching = packs.filter((pack) => pack.filesReady);
				if (!matching.length) { button.disabled = true; return; }
				const menu = new Menu();
				matching.forEach((pack) => menu.addItem((item) => item.setTitle(`${pack.name} (${pack.language.toUpperCase()}${pack.targetLanguage ? ` → ${pack.targetLanguage.toUpperCase()}` : ' · Core'})`).onClick(() => void this.lookupFromOfflinePack(entry.word, pack))));
				const bounds = button.getBoundingClientRect();
				menu.showAtPosition({ x: bounds.left, y: bounds.bottom, width: bounds.width });
			});
		});
		offline.disabled = true;
		void this.getInstalledDictionaryPacks().then((packs) => { offline.disabled = !packs.some((pack) => pack.filesReady); });
	}
}

function normalizeHistory(raw: unknown): string[] {
	if (!isRecord(raw) || !Array.isArray(raw.history)) return [];
	const history: string[] = [];
	for (const value of raw.history) {
		if (typeof value !== 'string') continue;
		const word = value.trim();
		if (word && !history.includes(word)) history.push(word);
	}
	return history.slice(0, 20);
}

function readBlobUrl(url: string): Promise<ArrayBuffer> {
	return new Promise((resolve, reject) => {
		const xhr = new XMLHttpRequest();
		xhr.open('GET', url);
		xhr.responseType = 'arraybuffer';
		xhr.onload = () => {
			if (xhr.response instanceof ArrayBuffer) resolve(xhr.response);
			else reject(new Error('Could not read generated TTS audio.'));
		};
		xhr.onerror = () => reject(new Error('Could not read generated TTS audio.'));
		xhr.send();
	});
}

function markdownFilesIn(folder: TFolder): TFile[] {
	return folder.children.flatMap((child) => child instanceof TFolder
		? markdownFilesIn(child)
		: child instanceof TFile && child.extension === 'md' ? [child] : []);
}
