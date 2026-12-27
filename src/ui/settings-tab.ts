import { App, Notice, Platform, PluginSettingTab, Setting } from 'obsidian';
import type MynaryPlugin from '../main';
import { DictionarySettings, LANGUAGES, MTRAN_LANGUAGE_OPTIONS } from '../settings';
import type { OfflinePackPriority } from '../providers/offline-pack-selection';
import { hasSpeechSynthesis, systemSpeechSetupInstructions } from '../providers/system-speech';
import type { DeclarativeSettingDefinition } from '../settings-definitions';
import { formatBytes } from '../services/pack-helpers';
import { formatPackUpdateDiff, isPackUpdateAvailable, type DictionaryPackCatalog } from './pack-modals';

export class DictionarySettingTab extends PluginSettingTab {
	constructor(app: App, private plugin: MynaryPlugin) { super(app, plugin); }

	/** Obsidian 1.13+ uses this for native settings rendering and Settings Search. */
	getSettingDefinitions(): DeclarativeSettingDefinition[] {
		return [];
	}

	display() {
		const el = this.containerEl;
		el.empty();
		const createGroup = (title: string, description: string, open = false) => {
			const group = el.createEl('details', { cls: 'mynary-settings-group' });
			group.open = open;
			const summary = group.createEl('summary');
			summary.createEl('strong', { text: title });
			group.createEl('p', { cls: 'mynary-settings-group-description', text: description });
			return group;
		};

		const dictionary = createGroup('Dictionary', 'Choose the language used for dictionary lookup.', true);
		new Setting(dictionary).setName('Default language').setDesc('Wiktionary language section to search.').addDropdown((dropdown) => {
			this.plugin.settings.languages.forEach((item) => { dropdown.addOption(item.code, item.name); });
			dropdown.setValue(this.plugin.settings.defaultLanguage).onChange((value) => {
				this.plugin.settings.defaultLanguage = value;
				void this.plugin.saveSettings();
			});
		});

		const interaction = createGroup('Interaction', 'Choose how text selection triggers a lookup.');
		new Setting(interaction).setName('Look up on double-click').setDesc('Automatically open a dictionary lookup when you double-click a word in a note.').addToggle((toggle) => toggle.setValue(this.plugin.settings.doubleClickLookup === true).onChange((value) => {
			this.plugin.settings.doubleClickLookup = value;
			void this.plugin.saveSettings();
		}));

		const offline = createGroup('Offline dictionary', 'Install, verify, and manage local dictionary packs.');
		new Setting(offline).setName('Use installed packs').setDesc('Installed packs are checked before Wiktionary. Core packs provide definitions; bilingual packs add translations.').addToggle((toggle) => toggle.setValue(this.plugin.settings.offlineDictionaryEnabled !== false).onChange((value) => {
			this.plugin.settings.offlineDictionaryEnabled = value;
			this.plugin.rebuildProvider();
			void this.plugin.saveSettings();
			this.display();
		}));
		new Setting(offline).setName('When an offline pack has no entry').setDesc('Choose whether a missing word may be requested from Wiktionary.').addDropdown((dropdown) => dropdown.addOption('online', 'Search Wiktionary online').addOption('offline-only', 'Stay offline and show a miss').setValue(this.plugin.settings.offlineDictionaryFallback ?? 'online').setDisabled(this.plugin.settings.offlineDictionaryEnabled === false).onChange((value) => { void this.plugin.setOfflineOnly(value === 'offline-only'); }));
		new Setting(offline).setName('Keep "packs only" for current session only').setDesc('When enabled, toggling packs only in the popup or sidebar will not overwrite your saved setting above.').addToggle((toggle) => toggle.setValue(this.plugin.settings.offlineDictionarySessionOnly === true).setDisabled(this.plugin.settings.offlineDictionaryEnabled === false).onChange((value) => { this.plugin.settings.offlineDictionarySessionOnly = value; void this.plugin.saveSettings(); }));
		new Setting(offline).setName('Fuzzy lemma search in offline packs').setDesc('Match inflected forms (for example running → run) when an exact headword is missing.').addToggle((toggle) => toggle.setValue(this.plugin.settings.offlineFuzzySearch !== false).setDisabled(this.plugin.settings.offlineDictionaryEnabled === false).onChange((value) => { this.plugin.settings.offlineFuzzySearch = value; void this.plugin.saveSettings(); }));
		new Setting(offline).setName('Sidebar autocomplete from offline packs').setDesc('Show prefix suggestions from installed packs while typing in the dictionary sidebar.').addToggle((toggle) => toggle.setValue(this.plugin.settings.offlineSearchAutocomplete !== false).setDisabled(this.plugin.settings.offlineDictionaryEnabled === false).onChange((value) => { this.plugin.settings.offlineSearchAutocomplete = value; void this.plugin.saveSettings(); }));
		new Setting(offline).setName('Pack selection mode').setDesc('Auto matches bilingual packs by target language and allows all core packs. Custom searches only the packs you check below.').addDropdown((dropdown) => dropdown
			.addOption('auto', 'Auto (target language + core)')
			.addOption('custom', 'Custom (only selected packs)')
			.setValue(this.plugin.settings.offlineDictionaryPackMode ?? 'auto')
			.setDisabled(this.plugin.settings.offlineDictionaryEnabled === false)
			.onChange((value) => {
				this.plugin.settings.offlineDictionaryPackMode = value === 'custom' ? 'custom' : 'auto';
				void this.plugin.updateOfflinePackPreferences().then(() => this.display());
			}));
		new Setting(offline).setName('Filter by source language').setDesc('Optional: restrict offline lookups to packs of a specific source language.').addDropdown((dropdown) => {
			dropdown.addOption('', 'All source languages');
			for (const item of this.plugin.settings.languages) dropdown.addOption(item.code, `${item.name} (${item.code.toUpperCase()})`);
			dropdown.setValue(this.plugin.settings.offlineDictionarySourceLanguage ?? '')
				.setDisabled(this.plugin.settings.offlineDictionaryEnabled === false)
				.onChange((value) => {
					this.plugin.settings.offlineDictionarySourceLanguage = value;
					void this.plugin.updateOfflinePackPreferences().then(() => this.display());
				});
		});
		new Setting(offline).setName('Pack priority order').setDesc('Choose the order in which matching offline packs are searched and displayed.').addDropdown((dropdown) => dropdown
			.addOption('bilingual-first', 'Bilingual matching target first')
			.addOption('input-language', 'Input language first')
			.addOption('alphabetical', 'Alphabetical')
			.setValue(this.plugin.settings.offlineDictionaryPriority ?? 'bilingual-first')
			.setDisabled(this.plugin.settings.offlineDictionaryEnabled === false)
			.onChange((value) => {
				this.plugin.settings.offlineDictionaryPriority = value as OfflinePackPriority;
				void this.plugin.updateOfflinePackPreferences().then(() => this.display());
			}));
		const offlineActions = offline.createDiv('mynary-offline-actions');
		offlineActions.createEl('button', { text: 'Choose language' }).addEventListener('click', () => void this.plugin.installDictionaryPackFromCatalog(() => this.display()));
		offlineActions.createEl('button', { text: 'Install from URL' }).addEventListener('click', () => void this.plugin.installDictionaryPackFromUrl(() => this.display()));
		offlineActions.createEl('button', { text: 'Check all for updates' }).addEventListener('click', () => {
			void this.renderInstalledPacks(packPanel, true);
		});
		const packPanel = offline.createDiv('mynary-pack-manager');
		new Setting(packPanel).setName('Installed dictionaries').setHeading();
		packPanel.createEl('p', { text: 'How to install: select choose language to load the catalog, pick a language, and select install. Use install from URL only for a custom manifest. Packs are verified with SHA-256. If a word is missing, Mynary falls back to Wiktionary when online.' });
		packPanel.createDiv({ cls: 'mynary-state mynary-loading', text: 'Checking installed packs…' });
		void this.renderInstalledPacks(packPanel, false);

		const translate = createGroup('Translate', 'Translate selected text with MTranServer, LibreTranslate, or an OpenAI-compatible server.');
		new Setting(translate).setName('Enable translation').setDesc('Translation sends selected text to the provider you configure, only when you request it.').addToggle((toggle) => toggle.setValue(this.plugin.settings.translationEnabled).onChange((value) => { this.plugin.settings.translationEnabled = value; void this.plugin.saveSettings(); this.display(); }));
		new Setting(translate).setName('Translation provider').setDesc('Choose which configured server receives translation requests.').addDropdown((dropdown) => dropdown
			.addOption('mtranserver', 'MTranServer')
			.addOption('libretranslate', 'Libretranslate')
			.addOption('openai-compatible', 'Openai-compatible server')
			.setValue(this.plugin.settings.translationProvider)
			.onChange((value) => { this.plugin.settings.translationProvider = value === 'libretranslate' || value === 'openai-compatible' ? value : 'mtranserver'; void this.plugin.saveSettings(); this.display(); }));
		if (this.plugin.settings.translationProvider === 'mtranserver') {
			new Setting(translate).setName('MTranServer endpoint').setDesc('Base URL for the local server.').addText((text) => text.setValue(this.plugin.settings.mtranServerEndpoint).onChange((value) => { this.plugin.settings.mtranServerEndpoint = value.trim().replace(/\/+$/u, '') || 'http://127.0.0.1:8989'; void this.plugin.saveSettings(); }));
			new Setting(translate).setName('MTranServer token').setDesc('Optional bearer token configured on the server.').addText((text) => { text.inputEl.type = 'password'; text.inputEl.autocomplete = 'off'; text.setPlaceholder('Optional token').setValue(this.plugin.settings.mtranServerToken).onChange((value) => { this.plugin.settings.mtranServerToken = value; void this.plugin.saveSettings(); }); });
		} else if (this.plugin.settings.translationProvider === 'libretranslate') {
			new Setting(translate).setName('Libretranslate endpoint').setDesc('Base URL for your libretranslate instance.').addText((text) => text.setValue(this.plugin.settings.libreTranslateEndpoint).onChange((value) => { this.plugin.settings.libreTranslateEndpoint = value.trim().replace(/\/+$/u, '') || 'http://127.0.0.1:5000'; void this.plugin.saveSettings(); }));
			new Setting(translate).setName('Libretranslate api key').setDesc('Optional key for instances that require authentication.').addText((text) => { text.inputEl.type = 'password'; text.inputEl.autocomplete = 'off'; text.setPlaceholder('Optional api key').setValue(this.plugin.settings.libreTranslateApiKey).onChange((value) => { this.plugin.settings.libreTranslateApiKey = value; void this.plugin.saveSettings(); }); });
		} else {
			new Setting(translate).setName('Server base URL').setDesc('Openai-compatible api base URL, usually ending in /v1.').addText((text) => text.setValue(this.plugin.settings.openAiCompatibleEndpoint).onChange((value) => { this.plugin.settings.openAiCompatibleEndpoint = value.trim().replace(/\/+$/u, '') || 'http://127.0.0.1:8000/v1'; void this.plugin.saveSettings(); }));
			new Setting(translate).setName('Model name').setDesc('Model id accepted by the server.').addText((text) => text.setPlaceholder('For example, plamo-3-translate').setValue(this.plugin.settings.openAiCompatibleModel).onChange((value) => { this.plugin.settings.openAiCompatibleModel = value.trim(); void this.plugin.saveSettings(); }));
			new Setting(translate).setName('Api key').setDesc('Optional bearer token for the configured server.').addText((text) => { text.inputEl.type = 'password'; text.inputEl.autocomplete = 'off'; text.setPlaceholder('Optional api key').setValue(this.plugin.settings.openAiCompatibleApiKey).onChange((value) => { this.plugin.settings.openAiCompatibleApiKey = value; void this.plugin.saveSettings(); }); });
			new Setting(translate).setName('Request format').setDesc('Select PLaMo 3 for its PFML3 translation prompt, vLLM or llama.cpp Completions API.').addDropdown((dropdown) => dropdown
				.addOption('chat-completions', 'Chat completions')
				.addOption('plamo-3-completions', 'Plamo 3 completions')
				.setValue(this.plugin.settings.openAiCompatibleProtocol)
				.onChange((value) => { this.plugin.settings.openAiCompatibleProtocol = value === 'plamo-3-completions' ? 'plamo-3-completions' : 'chat-completions'; void this.plugin.saveSettings(); }));
		}
		new Setting(translate).setName('Test connection').setDesc('Send a short phrase to the selected provider.').addButton((button) => button.setButtonText('Test connection').onClick(() => void this.plugin.testTranslationConnection()));
		new Setting(translate).setName('Translation source language').setDesc('Use the current dictionary language or let the provider detect the source language.').addDropdown((dropdown) => dropdown.addOption('current', 'Current dictionary language').addOption('auto', 'Auto detect').setValue(this.plugin.settings.mtranSourceLanguage).onChange((value) => { this.plugin.settings.mtranSourceLanguage = value === 'auto' ? 'auto' : 'current'; void this.plugin.saveSettings(); }));
		const translationSourceLanguage = this.plugin.settings.defaultLanguage;
		new Setting(translate).setName(`Default target for ${translationSourceLanguage.toUpperCase()}`).setDesc('Saved separately by source dictionary language; the translation panel can override it per request.').addDropdown((dropdown) => {
			for (const language of LANGUAGES) dropdown.addOption(language.code, `${language.name} (${language.code})`);
			dropdown.setValue(this.plugin.settings.mtranTargetLanguages[translationSourceLanguage] ?? this.plugin.settings.mtranTargetLanguage);
			dropdown.onChange((value) => {
				this.plugin.settings.mtranTargetLanguage = value;
				this.plugin.settings.mtranTargetLanguages[translationSourceLanguage] = value;
				void this.plugin.saveSettings();
			});
		});
		new Setting(translate).setName('Translation request timeout').setDesc('Maximum wait time in seconds for the selected server.').addText((text) => text.setValue(String(this.plugin.settings.mtranServerTimeoutMs / 1000)).onChange((value: string) => { const seconds = Math.min(120, Math.max(1, Number(value) || 15)); this.plugin.settings.mtranServerTimeoutMs = Math.round(seconds * 1000); void this.plugin.saveSettings(); }));

		const tts = createGroup('TTS', 'Read using voices installed on this device, Supertonic, or an OpenAI-compatible TTS server.', false);
		new Setting(tts).setName('Enable offline speech').setDesc('Uses offline voices exposed through this app’s web speech api. Mynary does not download voices; some android webviews do not expose android system voices.').addToggle((toggle) => toggle.setValue(this.plugin.settings.ttsEnabled).onChange((value) => { this.plugin.settings.ttsEnabled = value; this.plugin.rebuildProvider(); void this.plugin.saveSettings(); this.display(); }));
		new Setting(tts).setName('Speech runtime').setDesc('System voices need no extra setup. Server runtimes can generate reusable audio files.').addDropdown((dropdown) => dropdown
			.addOption('system', 'Offline system voices')
			.addOption('server', 'Local Supertonic server')
			.addOption('openai-compatible', 'Openai-compatible TTS server')
			.setValue(this.plugin.settings.ttsRuntime)
			.onChange((value) => {
				this.plugin.settings.ttsRuntime = value === 'server' || value === 'openai-compatible' ? value : 'system';
				this.plugin.rebuildProvider();
				void this.plugin.saveSettings();
				this.display();
			}));
		new Setting(tts).setName('Auto-generate TTS audio').setDesc('Creates and attaches audio during lookup. Available with a server TTS runtime.').addToggle((toggle) => { toggle.setValue(this.plugin.settings.ttsAutoGenerate).setDisabled(this.plugin.settings.ttsRuntime === 'system').onChange((value) => { this.plugin.settings.ttsAutoGenerate = value; this.plugin.rebuildProvider(); void this.plugin.saveSettings(); }); });
		new Setting(tts).setName('Save server TTS audio to vault').setDesc('Automatically save generated audio from Supertonic or openai-compatible TTS into the vault. System voices cannot be exported to audio files.').addToggle((toggle) => { toggle.setValue(Boolean(this.plugin.settings.ttsSaveToVault)).onChange((value) => { this.plugin.settings.ttsSaveToVault = value; void this.plugin.saveSettings(); }); });
		new Setting(tts).setName('TTS audio folder').setDesc('Vault folder used when saving server TTS audio files.').addText((text) => text.setPlaceholder('Vocabulary/audio').setValue(this.plugin.settings.ttsAudioFolder ?? 'Vocabulary/Audio').onChange((value) => { this.plugin.settings.ttsAudioFolder = value.trim() || 'Vocabulary/Audio'; void this.plugin.saveSettings(); }));
		if (this.plugin.settings.ttsRuntime === 'system') {
			new Setting(tts).setName('System voices on this device').setDesc(systemSpeechSetupInstructions(Platform)).addButton((button) => button.setButtonText('Refresh voices').onClick(() => {
				if (!hasSpeechSynthesis()) { new Notice('This Obsidian app does not expose system speech synthesis. Update Obsidian or use a server runtime.'); return; }
				const voices = this.plugin.provider.refreshLocalTtsVoices();
				const summary = voices.length ? voices.map((voice) => `${voice.name} (${voice.lang})`).join(', ') : 'No local voices are currently exposed to Obsidian.';
				new Notice(summary, 8000);
			})).addButton((button) => button.setButtonText('Preview').onClick(() => {
				void this.plugin.generateTts(0, 'Hello', this.plugin.activeLanguage);
			}));
			new Setting(tts).setName('Fallback when system voice is missing').setDesc('Use a configured server TTS runtime if no local voice is installed for the lookup language.').addDropdown((dropdown) => dropdown
				.addOption('none', 'None')
				.addOption('server', 'Local Supertonic server')
				.addOption('openai-compatible', 'Openai-compatible TTS server')
				.setValue(this.plugin.settings.ttsFallbackRuntime ?? 'none')
				.onChange((value) => {
					this.plugin.settings.ttsFallbackRuntime = value === 'server' || value === 'openai-compatible' ? value : 'none';
					void this.plugin.saveSettings();
				}));
		}
		if (this.plugin.settings.ttsRuntime === 'server') {
			new Setting(tts).setName('Supertonic endpoint').setDesc('Used only by the local Supertonic server runtime.').addText((text) => text.setValue(this.plugin.settings.supertonicEndpoint).onChange((value) => { this.plugin.settings.supertonicEndpoint = value.trim() || 'http://127.0.0.1:7788/v1/tts'; this.plugin.rebuildProvider(); void this.plugin.saveSettings(); }));
			new Setting(tts).setName('Supertonic voice').addText((text) => text.setValue(this.plugin.settings.supertonicVoice).onChange((value) => { this.plugin.settings.supertonicVoice = value.trim() || 'M1'; this.plugin.rebuildProvider(); void this.plugin.saveSettings(); }));
			new Setting(tts).setName('Supertonic steps').addText((text) => text.setValue(String(this.plugin.settings.supertonicSteps)).onChange((value) => { this.plugin.settings.supertonicSteps = Math.min(16, Math.max(4, Math.floor(Number(value) || 8))); this.plugin.rebuildProvider(); void this.plugin.saveSettings(); }));
			new Setting(tts).setName('Supertonic speed').addText((text) => text.setValue(String(this.plugin.settings.supertonicSpeed)).onChange((value) => { this.plugin.settings.supertonicSpeed = Math.min(2, Math.max(0.7, Number(value) || 1.05)); this.plugin.rebuildProvider(); void this.plugin.saveSettings(); }));
		}
		if (this.plugin.settings.ttsRuntime === 'openai-compatible') {
			new Setting(tts).setName('TTS server endpoint').setDesc('Base URL (for example HTTP://127.0.0.1:8000/v1) or full /v1/audio/speech URL.').addText((text) => text.setValue(this.plugin.settings.openAiTtsEndpoint ?? 'http://127.0.0.1:8000/v1').onChange((value) => { this.plugin.settings.openAiTtsEndpoint = value.trim() || 'http://127.0.0.1:8000/v1'; this.plugin.rebuildProvider(); void this.plugin.saveSettings(); }));
			new Setting(tts).setName('TTS server api key').setDesc('Optional bearer token if your server requires authentication.').addText((text) => { text.inputEl.type = 'password'; text.inputEl.autocomplete = 'off'; text.setPlaceholder('Optional token').setValue(this.plugin.settings.openAiTtsApiKey ?? '').onChange((value) => { this.plugin.settings.openAiTtsApiKey = value; this.plugin.rebuildProvider(); void this.plugin.saveSettings(); }); });
			new Setting(tts).setName('TTS model').setDesc('Model name sent in the speech request (for example TTS-1 or kokoro).').addText((text) => text.setValue(this.plugin.settings.openAiTtsModel ?? 'tts-1').onChange((value) => { this.plugin.settings.openAiTtsModel = value.trim() || 'tts-1'; this.plugin.rebuildProvider(); void this.plugin.saveSettings(); }));
			new Setting(tts).setName('TTS voice').setDesc('Voice id sent in the speech request (for example alloy or af_heart).').addText((text) => text.setValue(this.plugin.settings.openAiTtsVoice ?? 'alloy').onChange((value) => { this.plugin.settings.openAiTtsVoice = value.trim() || 'alloy'; this.plugin.rebuildProvider(); void this.plugin.saveSettings(); }));
			new Setting(tts).setName('TTS speed').setDesc('Playback speed multiplier (0.25 to 4.0).').addText((text) => text.setValue(String(this.plugin.settings.openAiTtsSpeed ?? 1)).onChange((value) => { this.plugin.settings.openAiTtsSpeed = Math.min(4, Math.max(0.25, Number(value) || 1)); this.plugin.rebuildProvider(); void this.plugin.saveSettings(); }));
		}

		const vocabulary = createGroup('Vocabulary study', 'Add looked-up words to nested decks, review flashcards, and export them for Anki or spreadsheets.', false);
		new Setting(vocabulary).setName('Review scheduler').setDesc('SM-2 keeps the current schedule. FSRS-5 stores stability and difficulty on each card and starts using FSRS the next time you review it.').addDropdown((dropdown) => dropdown
			.addOption('sm2', 'SM-2')
			.addOption('fsrs-5', 'FSRS-5')
			.setValue(this.plugin.settings.vocabularyScheduler ?? 'sm2')
			.onChange((value) => {
				this.plugin.settings.vocabularyScheduler = value === 'fsrs-5' ? 'fsrs-5' : 'sm2';
				void this.plugin.saveSettings();
			}));
		new Setting(vocabulary).setName('Import into Anki').setDesc('Select Create Anki import file, then in Anki desktop select File → Import and choose the .txt file from your vault.').addButton((button) => button.setButtonText('Create Anki import file').onClick(() => void this.plugin.exportVocabularyFile('anki')));
		new Setting(vocabulary).setName('Use styled HTML in Anki export').setDesc('Include formatted HTML for word, IPA, part of speech, definitions, and examples.').addToggle((toggle) => toggle.setValue(this.plugin.settings.ankiExportRichHtml !== false).onChange((value) => { this.plugin.settings.ankiExportRichHtml = value; void this.plugin.saveSettings(); }));
		new Setting(vocabulary).setName('Include saved vault audio in Anki export').setDesc('Emit [sound:filename] tags when matching TTS audio files exist in your audio folder.').addToggle((toggle) => toggle.setValue(this.plugin.settings.ankiExportIncludeAudio !== false).onChange((value) => { this.plugin.settings.ankiExportIncludeAudio = value; void this.plugin.saveSettings(); }));
		new Setting(vocabulary).setName('Include Anki TTS tag fallback').setDesc('Emit {{tts locale:Word}} when no vault audio file exists so Anki speaks words without saving files.').addToggle((toggle) => toggle.setValue(this.plugin.settings.ankiExportIncludeTts !== false).onChange((value) => { this.plugin.settings.ankiExportIncludeTts = value; void this.plugin.saveSettings(); }));
		new Setting(vocabulary).setName('Highlight known words in reading mode').setDesc('Subtly color-code vocabulary words in reading view by status (learning, review, known).').addToggle((toggle) => toggle.setValue(this.plugin.settings.highlightKnownWords === true).onChange((value) => { this.plugin.settings.highlightKnownWords = value; void this.plugin.saveSettings(); }));
		new Setting(vocabulary).setName('Batch import online limit').setDesc('Maximum words per online Wiktionary batch run (offline packs have no limit).').addText((text) => text.setValue(String(this.plugin.settings.batchOnlineLimit ?? 15)).onChange((value) => { this.plugin.settings.batchOnlineLimit = Math.min(100, Math.max(1, Math.floor(Number(value) || 15))); void this.plugin.saveSettings(); }));
		new Setting(vocabulary).setName('Batch import online delay (ms)').setDesc('Pause between online Wiktionary requests during batch import.').addText((text) => text.setValue(String(this.plugin.settings.batchOnlineDelayMs ?? 600)).onChange((value) => { this.plugin.settings.batchOnlineDelayMs = Math.min(5000, Math.max(100, Math.floor(Number(value) || 600))); void this.plugin.saveSettings(); }));
		new Setting(vocabulary).setName('Vocabulary notes folder').setDesc('Bulk-created vocabulary notes are organized under this folder and its deck subfolders.').addText((text) => text.setValue(this.plugin.settings.vocabularyFolder ?? 'Vocabulary').onChange((value) => { this.plugin.settings.vocabularyFolder = value.trim() || 'Vocabulary'; void this.plugin.saveSettings(); }));
		new Setting(vocabulary).setName('Sync vocabulary notes').setDesc('Scan existing and changed Markdown flashcards in the vocabulary folder. Notes and review progress sync through your vault sync service.').addButton((button) => button.setButtonText('Rescan now').onClick(() => void this.plugin.rescanVocabularyNotes()));
		new Setting(vocabulary).setName('Upgrade old flashcards').setDesc('Find legacy cards, choose which ones to refresh from Wiktionary, and select the new flashcard template.').addButton((button) => button.setButtonText('Review old cards').onClick(() => void this.plugin.openLegacyFlashcardMigration()));
		new Setting(vocabulary).setName('Optional translation language').setDesc('Flashcard answers default to the dictionary definition. Add a translation in this language when the lookup provides one; otherwise the definition remains the answer.').addDropdown((dropdown) => {
			dropdown.addOption('', 'Definition only');
			for (const language of MTRAN_LANGUAGE_OPTIONS) dropdown.addOption(language.code, `${language.name} (${language.code})`);
			dropdown.setValue(this.plugin.settings.vocabularyAnswerLanguage ?? '').onChange((value) => { this.plugin.settings.vocabularyAnswerLanguage = value; void this.plugin.saveSettings(); });
		});
		new Setting(vocabulary).setName('Default flashcard deck').setDesc('Suggested destination when adding a lookup. Use / for nested decks, for example english/verbs.').addText((text) => text.setValue(this.plugin.settings.defaultVocabularyDeck ?? 'General').onChange((value) => { this.plugin.settings.defaultVocabularyDeck = value.trim() || 'General'; void this.plugin.saveSettings(); }));
		new Setting(vocabulary).setName('New flashcards per day').setDesc('Maximum new cards introduced in a study session; due reviews are not limited.').addText((text) => text.setValue(String(this.plugin.settings.newCardsPerDay ?? 20)).onChange((value) => { this.plugin.settings.newCardsPerDay = Math.min(200, Math.max(1, Math.floor(Number(value) || 20))); void this.plugin.saveSettings(); }));
		new Setting(vocabulary).setName('Retention target').setDesc('Target recall rate (0.70–0.98). Higher values schedule shorter intervals; 0.90 is default SM-2 spacing.').addText((text) => text.setValue(String(this.plugin.settings.vocabularyRetentionTarget ?? 0.9)).onChange((value) => { const n = Number(value); this.plugin.settings.vocabularyRetentionTarget = Number.isFinite(n) ? Math.min(0.98, Math.max(0.7, n)) : 0.9; void this.plugin.saveSettings(); }));
		new Setting(vocabulary).setName('Learning steps (minutes)').setDesc('Comma-separated minute delays for new or lapsed cards, for example: 1, 10.').addText((text) => text.setValue(this.plugin.settings.vocabularyLearningSteps ?? '1, 10').onChange((value) => { this.plugin.settings.vocabularyLearningSteps = value.trim() || '1, 10'; void this.plugin.saveSettings(); }));

		const notes = createGroup('Notes, templates, and cache', 'Manage generated notes and local lookup storage.', false);
		new Setting(notes).setName('Note folder').setDesc('Folder for vocabulary notes. Leave empty for the vault root.').addText((text) => text.setValue(this.plugin.settings.noteFolder).onChange((value) => { this.plugin.settings.noteFolder = value.trim(); void this.plugin.saveSettings(); }));
		new Setting(notes).setName('Filename template').setDesc('Supports {{word}} and {{language}}.').addText((text) => text.setValue(this.plugin.settings.filenameTemplate).onChange((value) => { this.plugin.settings.filenameTemplate = value || '{{word}}'; void this.plugin.saveSettings(); }));
		new Setting(notes).setName('Default template').addDropdown((dropdown) => { this.plugin.settings.templates.forEach((template) => { dropdown.addOption(template.id, template.name); }); dropdown.setValue(this.plugin.settings.defaultTemplateId).onChange((value) => { this.plugin.settings.defaultTemplateId = value; void this.plugin.saveSettings(); }); });
		new Setting(notes).setName(`Template for ${this.plugin.activeLanguage.toUpperCase()} notes`).setDesc('Overrides the global default for notes in the current dictionary language.').addDropdown((dropdown) => {
			dropdown.addOption('', 'Use global default');
			this.plugin.settings.templates.forEach((template) => { dropdown.addOption(template.id, template.name); });
			dropdown.setValue(this.plugin.settings.languageTemplateIds?.[this.plugin.activeLanguage] ?? '').onChange((value) => {
				this.plugin.settings.languageTemplateIds ??= {};
				if (value) this.plugin.settings.languageTemplateIds[this.plugin.activeLanguage] = value;
				else delete this.plugin.settings.languageTemplateIds[this.plugin.activeLanguage];
				void this.plugin.saveSettings();
			});
		});
		new Setting(notes).setName('Existing note behavior').setDesc('Update section preserves content outside Mynary markers and replaces only the generated section.').addDropdown((dropdown) => dropdown.addOption('ask', 'Ask before replacing').addOption('overwrite', 'Replace automatically').addOption('update-section', 'Update section').setValue(this.plugin.settings.existingNoteBehavior).onChange((value) => { this.plugin.settings.existingNoteBehavior = value as DictionarySettings['existingNoteBehavior']; void this.plugin.saveSettings(); }));
		new Setting(notes).setName('Create bilingual notes').setDesc('Append the available translations as a managed translation section when creating or updating notes.').addToggle((toggle) => toggle.setValue(this.plugin.settings.bilingualNotes === true).onChange((value) => { this.plugin.settings.bilingualNotes = value; void this.plugin.saveSettings(); }));
		new Setting(notes).setName('Templates').setDesc('Choose a template separately each time you copy, insert or create a note.').addButton((button) => button.setButtonText('Manage templates').onClick(() => this.plugin.openTemplateManager()));
		new Setting(notes).setName('Cache TTL (days)').addText((text) => text.setValue(String(this.plugin.settings.cacheTtlDays)).onChange((value) => { const n = Math.max(1, Number(value) || 7); this.plugin.settings.cacheTtlDays = n; void this.plugin.saveSettings(); }));
		new Setting(notes).setName('Maximum cached entries').addText((text) => text.setValue(String(this.plugin.settings.maxCacheEntries)).onChange((value) => { const n = Math.max(1, Number(value) || 100); this.plugin.settings.maxCacheEntries = n; void this.plugin.saveSettings(); }));

		const cachePanel = notes.createDiv('mynary-cache-diagnostics');
		cachePanel.createDiv({ cls: 'mynary-loading', text: 'Calculating cache diagnostics…' });
		void this.renderCacheDiagnostics(cachePanel);
	}

	private async renderCacheDiagnostics(panel: HTMLElement) {
		const stats = await this.plugin.cache.getStats();
		if (!panel.isConnected) return;
		panel.empty();
		const langs = Object.entries(stats.byLanguage).sort((a, b) => b[1] - a[1]);
		const langSummary = langs.length ? langs.map(([lang, count]) => `${lang.toUpperCase()}: ${count}`).join(' · ') : 'none';
		new Setting(panel)
			.setName('Cache diagnostics')
			.setDesc(`${stats.count} entries (${formatBytes(stats.totalBytes)}) · ${stats.expiredCount} expired · Languages: ${langSummary}`)
			.addButton((button) => button.setButtonText('Prune expired').onClick(() => {
				void this.plugin.cache.pruneExpired().then((removed) => {
					new Notice(`Removed ${removed} expired cache ${removed === 1 ? 'entry' : 'entries'}.`);
					void this.renderCacheDiagnostics(panel);
				});
			}))
			.addButton((button) => button.setButtonText('Clear older than 7d').onClick(() => {
				void this.plugin.cache.clearOlderThan(7).then((removed) => {
					new Notice(`Removed ${removed} cache ${removed === 1 ? 'entry' : 'entries'} older than 7 days.`);
					void this.renderCacheDiagnostics(panel);
				});
			}))
			.addButton((button) => button.setButtonText('Clear all').setWarning().onClick(() => {
				void this.plugin.cache.clear().then(() => {
					new Notice('Dictionary cache cleared.');
					void this.renderCacheDiagnostics(panel);
				});
			}));

		if (langs.length) {
			let selectedLang = langs[0]![0];
			new Setting(panel)
				.setName('Clear cache by language')
				.addDropdown((dropdown) => {
					for (const [lang, count] of langs) dropdown.addOption(lang, `${lang.toUpperCase()} (${count})`);
					dropdown.setValue(selectedLang).onChange((value) => { selectedLang = value; });
				})
				.addButton((button) => button.setButtonText('Clear language').onClick(() => {
					void this.plugin.cache.clearByLanguage(selectedLang).then((removed) => {
						new Notice(`Removed ${removed} cached ${selectedLang.toUpperCase()} ${removed === 1 ? 'entry' : 'entries'}.`);
						void this.renderCacheDiagnostics(panel);
					});
				}));
		}
	}

	private async renderInstalledPacks(panel: HTMLElement, checkCatalog: boolean) {
		const packs = await this.plugin.getInstalledDictionaryPacks();
		let catalog: DictionaryPackCatalog | undefined;
		if (checkCatalog) {
			try {
				catalog = await this.plugin.getDictionaryPackCatalog();
			} catch {
				new Notice('Could not reach the dictionary catalog to check for updates.');
			}
		}
		if (!panel.isConnected) return;
		panel.empty();
		new Setting(panel).setName('Installed dictionaries').setHeading();
		if (!packs.length) {
			panel.createDiv({ cls: 'mynary-empty', text: 'No offline dictionary packs installed.' });
			return;
		}
		const selectedIds = new Set(this.plugin.settings.offlineDictionarySelectedPacks ?? []);
		const mode = this.plugin.settings.offlineDictionaryPackMode ?? 'auto';
		let updatesFound = 0;
		for (const pack of packs) {
			const row = panel.createDiv('mynary-pack-row');
			const checkWrap = row.createEl('label', { cls: 'mynary-pack-select-check' });
			const checkbox = checkWrap.createEl('input', { type: 'checkbox' });
			checkbox.checked = selectedIds.has(pack.id);
			checkbox.setAttribute('aria-label', `Select ${pack.name || pack.id} for custom offline lookup`);
			checkbox.addEventListener('change', () => {
				const next = new Set(this.plugin.settings.offlineDictionarySelectedPacks ?? []);
				if (checkbox.checked) next.add(pack.id);
				else next.delete(pack.id);
				this.plugin.settings.offlineDictionarySelectedPacks = [...next];
				if (this.plugin.settings.offlineDictionaryPackMode !== 'custom') {
					this.plugin.settings.offlineDictionaryPackMode = 'custom';
				}
				void this.plugin.updateOfflinePackPreferences().then(() => this.display());
			});
			const details = row.createDiv('mynary-pack-details');
			details.createEl('strong', { text: pack.name || pack.id });
			const active = this.plugin.settings.offlineDictionaryEnabled !== false && (
				mode === 'custom'
					? selectedIds.has(pack.id)
					: pack.kind === 'core' || pack.targetLanguage === this.plugin.settings.defaultLanguage
			);
			const latest = catalog?.packs.find((candidate) => candidate.id === pack.id);
			const hasUpdate = Boolean(latest && isPackUpdateAvailable(pack, latest));
			if (hasUpdate) updatesFound++;
			const state = !pack.filesReady ? 'Files missing; reinstall this pack'
				: catalog ? (!latest ? 'No longer published' : hasUpdate && latest ? formatPackUpdateDiff(pack, latest) : 'Up to date')
					: 'Files available';
			details.createDiv({ text: `${pack.language.toUpperCase()}${pack.targetLanguage ? ` → ${pack.targetLanguage.toUpperCase()}` : ' · core'} · ${pack.entryCount.toLocaleString()} entries · ${pack.version}${active ? ' · Active' : ''} · ${state}` });
			const actions = row.createDiv('mynary-pack-actions');
			actions.createEl('button', { text: hasUpdate ? 'Update' : 'Check for updates' }).addEventListener('click', () => void this.plugin.updateDictionaryPack(pack));
			actions.createEl('button', { text: 'Remove' }).addEventListener('click', () => {
				void this.plugin.removeDictionaryPack(pack.id, pack.storagePath).then(() => this.display());
			});
		}
		if (checkCatalog && catalog) {
			new Notice(updatesFound ? `${updatesFound} dictionary pack ${updatesFound === 1 ? 'update' : 'updates'} available.` : 'All installed dictionary packs are up to date.');
		}
	}
}
