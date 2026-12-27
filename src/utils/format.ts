import { AudioSource, DictionaryEntry } from '../types';
import { renderTemplate } from '../templates/renderer';
import { resolveSpeechLanguage } from './language-detect';
import type MynaryPlugin from '../main';

export function entryToMarkdown(entry: DictionaryEntry) { return renderTemplate(entry, '{{definitionsMarkdown}}\n\n{{examplesMarkdown}}'); }
export function renderEntry(container: HTMLElement, entry: DictionaryEntry, plugin: MynaryPlugin) {
	const title = container.createDiv('mynary-entry-title'); title.createEl('h2', { text: entry.word });
	const metadata = container.createDiv('mynary-entry-metadata');
	metadata.createSpan({ text: plugin.lastLookupWasCached ? 'Cached result' : 'Fresh result' });
	metadata.createSpan({ text: ` · ${entry.language.toUpperCase()}` });
	renderPronunciations(container, entry.phonetics, plugin, entry.word, entry.language);
	const definitions = container.createDiv('mynary-definitions');
	const totalDefinitions = entry.meanings.reduce((total, meaning) => total + meaning.definitions.length, 0);
	const renderDefinitions = (limit: number) => {
		definitions.empty();
		let remaining = limit;
		entry.meanings.forEach((meaning) => {
			if (remaining <= 0) return;
			const visible = meaning.definitions.slice(0, remaining);
			if (!visible.length) return;
			const section = definitions.createDiv('mynary-meaning');
			if (meaning.partOfSpeech) section.createEl('h3', { text: [meaning.partOfSpeech, ...(meaning.labels ?? [])].join(' · ') });
			if (meaning.etymology) section.createDiv({ text: meaning.etymology, cls: 'mynary-meaning-context' });
			const list = section.createEl('ol');
				visible.forEach((definition) => {
					const li = list.createEl('li');
					renderLinkedText(li, definition.text, definition.links ?? [], entry.language, plugin);
					if (definition.subDefinitions?.length) {
						const nested = li.createEl('ul', { cls: 'mynary-sub-definitions' });
						definition.subDefinitions.forEach((text) => nested.createEl('li', { text }));
					}
					definition.examples.forEach((example) => li.createEl('blockquote', { text: example }));
			});
			remaining -= visible.length;
		});
	};
	if (!totalDefinitions) definitions.createDiv({ text: 'No definitions are available for this entry.', cls: 'mynary-empty' });
	const initialLimit = 5;
	renderDefinitions(Math.min(initialLimit, totalDefinitions));
	if (totalDefinitions > initialLimit) {
		const expand = container.createDiv('mynary-expand-actions');
		const showMore = expand.createEl('button', { text: `Show all definitions (${totalDefinitions})` });
		showMore.addEventListener('click', () => { renderDefinitions(totalDefinitions); expand.empty(); });
	}
	if (entry.translations.length) renderTranslations(container, entry.translations);
	if (entry.synonyms.length) renderCollapsible(container, 'Synonyms', entry.synonyms);
	if (entry.antonyms.length) renderCollapsible(container, 'Antonyms', entry.antonyms);
	if (entry.etymology) renderEtymology(container, entry.etymology);
	plugin.renderLookupActions(container, entry);
	const sourceUrl = safeExternalUrl(entry.source.url);
	if (sourceUrl) {
		const source = container.createEl('a', { text: `Source: ${entry.source.name}`, href: sourceUrl, cls: 'mynary-source' });
		source.target = '_blank';
		source.rel = 'noopener noreferrer';
	}
}

function renderEtymology(container: HTMLElement, etymology: string) {
	const details = container.createEl('details', { cls: 'mynary-collapsible mynary-etymology' });
	details.createEl('summary', { text: 'Etymology' });
	const body = details.createDiv('mynary-etymology-content');
	etymology.split(/\n\s*\n/u).map((part) => part.trim()).filter(Boolean).forEach((part) => body.createEl('p', { text: part }));
}

function renderLookupLink(container: HTMLElement, word: string, language: string, plugin: MynaryPlugin, label = word) {
	const link = container.createEl('a', { text: label, href: '#', cls: 'mynary-word-link' });
	link.setAttribute('aria-label', `Look up ${word}`);
	link.addEventListener('click', (event) => {
		event.preventDefault();
		void plugin.lookup(word, language);
	});
}

function renderLinkedText(container: HTMLElement, text: string, links: NonNullable<DictionaryEntry['meanings'][number]['definitions'][number]['links']>, language: string, plugin: MynaryPlugin) {
	let cursor = 0;
	for (const link of links) {
		const index = text.indexOf(link.text, cursor);
		if (index < cursor) continue;
		if (index > cursor) container.appendText(text.slice(cursor, index));
		renderLookupLink(container, link.target, language, plugin, link.text);
		cursor = index + link.text.length;
	}
	if (cursor < text.length) container.appendText(text.slice(cursor));
}

function renderPronunciations(container: HTMLElement, pronunciations: DictionaryEntry['phonetics'], plugin: MynaryPlugin, word: string, language: string) {
	const section = container.createDiv('mynary-phonetics');
	section.createEl('h3', { text: 'Pronunciation', cls: 'mynary-pronunciation-heading' });
	const ipaItems = pronunciations.filter((pronunciation) => {
		const primaryAudio = dedupeAudioSources(pronunciation.audio ?? []).filter((source) => source.provider !== 'tts');
		return Boolean(pronunciation.text.trim()) || primaryAudio.length > 0;
	});
	if (ipaItems.length) {
		const ipaSection = section.createDiv('mynary-ipa-list');
		ipaItems.forEach((pronunciation) => {
			const row = ipaSection.createDiv('mynary-pronunciation');
			if (pronunciation.text.trim()) row.createSpan({ text: pronunciation.text, cls: 'mynary-ipa' });
			const audio = dedupeAudioSources(pronunciation.audio ?? []);
			const primaryAudio = audio.filter((source) => source.provider !== 'tts');
			const audioRow = primaryAudio.length ? row.createDiv('mynary-pronunciation-audio') : undefined;
			if (audioRow) renderAudioPlayer(audioRow, primaryAudio, `Play pronunciation ${pronunciation.text}`);
			const sourceUrl = primaryAudio.find((source) => source.sourceUrl)?.sourceUrl;
			if (sourceUrl && audioRow) {
				const safeSourceUrl = safeExternalUrl(sourceUrl);
				if (safeSourceUrl) {
					const sourceLink = audioRow.createEl('a', { text: 'Source', href: safeSourceUrl, cls: 'mynary-audio-source' });
					sourceLink.target = '_blank';
					sourceLink.rel = 'noopener noreferrer';
				}
			}
		});
	}
	const ttsSection = section.createDiv('mynary-tts-section');
	const createsAudio = plugin.provider.ttsCreatesAudio;
	const speechLang = resolveSpeechLanguage(word, language);
	const effectiveLang = speechLang.language;
	ttsSection.createEl('h4', { text: createsAudio ? 'TTS audio' : 'Offline system speech', cls: 'mynary-tts-heading' });
	if (!plugin.provider.ttsAvailable) {
		ttsSection.createDiv({ text: 'Enable offline speech in settings to read words aloud.', cls: 'mynary-tts-note' });
	} else if (speechLang.detected && plugin.provider.ttsAvailableFor(effectiveLang)) {
		ttsSection.createDiv({ text: `Detected speech language: ${effectiveLang.toUpperCase()} (entry is ${language.toUpperCase()}).`, cls: 'mynary-tts-note' });
	} else if (!plugin.provider.ttsAvailableFor(effectiveLang)) {
		ttsSection.createDiv({ text: `No local ${effectiveLang.toUpperCase()} voice detected; will try your default system voice.`, cls: 'mynary-tts-note' });
	}
	const ttsAudio = dedupeAudioSources(pronunciations.flatMap((pronunciation) => pronunciation.audio ?? []).filter((source) => source.provider === 'tts'));
	const hasFallback = !createsAudio && (plugin.settings.ttsFallbackRuntime ?? 'none') !== 'none';
	const row = ttsSection.createDiv('mynary-tts-row');
	const controls = row.createDiv('mynary-pronunciation-audio');
	if (ttsAudio.length) {
		renderAudioPlayer(controls, ttsAudio, `Play TTS pronunciation for ${word}`, 'Audio');
		const saveSource = ttsAudio.find((source) => source.url.startsWith('blob:'));
		if (saveSource) {
			const saveButton = controls.createEl('button', { text: 'Save audio', cls: 'mynary-audio-save' });
			saveButton.addEventListener('click', () => {
				saveButton.disabled = true;
				void plugin.saveTtsAudioToVault(word, effectiveLang, saveSource).finally(() => { saveButton.disabled = false; });
			});
		}
	}
	const generate = controls.createEl('button', { text: createsAudio ? (ttsAudio.length ? 'Regenerate TTS' : 'Generate TTS') : 'Speak pronunciation', cls: 'mynary-audio-generate' });
	// Never hard-block system speech when TTS is enabled: fallback to detected language or OS default voice.
	const ttsSupported = plugin.provider.ttsAvailable && (createsAudio ? (plugin.provider.ttsAvailableFor(effectiveLang) || hasFallback) : true);
	generate.disabled = !ttsSupported;
	if (!plugin.provider.ttsAvailable) generate.title = 'Enable offline speech in Mynary settings first.';
	else if (speechLang.detected) generate.title = `Speak as ${effectiveLang.toUpperCase()} (detected from word).`;
	generate.addEventListener('click', () => {
		generate.disabled = true;
		void plugin.generateTts(0, word, effectiveLang).finally(() => { generate.disabled = false; });
	});
}

function renderAudioPlayer(row: HTMLElement, sources: AudioSource[], label: string, title?: string) {
	if (title) row.createSpan({ text: `${title}:`, cls: 'mynary-audio-label' });
	const player = row.createEl('audio', { attr: { controls: 'true', preload: 'none' } });
	player.setAttribute('aria-label', label);
	sources.forEach((source) => {
		const url = safeAudioUrl(source);
		if (url) player.createEl('source', { attr: { src: url, ...(source.mimeType ? { type: source.mimeType } : {}) } });
	});
}

function safeExternalUrl(value: string) {
	try { const url = new URL(value); return url.protocol === 'https:' ? url.toString() : undefined; } catch { return undefined; }
}

function safeAudioUrl(source: AudioSource) {
	if (source.provider === 'tts' && source.url.startsWith('blob:')) return source.url;
	return safeExternalUrl(source.url);
}

export function dedupeAudioSources(sources: AudioSource[]): AudioSource[] {
	const unique = new Map<string, AudioSource>();
	sources.forEach((source) => {
		const current = unique.get(source.url);
		if (!current || (source.confidence ?? 0) > (current.confidence ?? 0)) unique.set(source.url, source);
	});
	return [...unique.values()];
}

function renderCollapsible(container: HTMLElement, title: string, items: string[]) {
	const details = container.createEl('details', { cls: 'mynary-collapsible' });
	details.createEl('summary', { text: title });
	const list = details.createEl('ul');
	items.forEach((item) => list.createEl('li', { text: item }));
}

function renderTranslations(container: HTMLElement, translations: DictionaryEntry['translations']) {
	const details = container.createEl('details', { cls: 'mynary-collapsible' });
	details.createEl('summary', { text: `Translations (${translations.length})` });
	const filters = details.createDiv('mynary-translation-filters');
	const query = filters.createEl('input', { type: 'search', placeholder: 'Filter translations…' });
	query.setAttribute('aria-label', 'Filter translations');
	const languageSelect = filters.createEl('select', { attr: { 'aria-label': 'Filter translation language' } });
	languageSelect.createEl('option', { value: '', text: 'All languages' });
	const languageOptions = new Map<string, string>();
	translations.forEach((translation) => {
		const key = translation.languageCode ?? translation.languageName ?? translation.language ?? 'unknown';
		const label = translation.languageName ?? translation.languageCode ?? translation.language ?? 'Unknown';
		languageOptions.set(key, label);
	});
	[...languageOptions.entries()].sort((a, b) => a[1].localeCompare(b[1])).forEach(([value, label]) => languageSelect.createEl('option', { value, text: label }));
	const results = details.createDiv('mynary-translation-results');
	const render = () => {
		results.empty();
		const needle = query.value.trim().toLocaleLowerCase();
		const language = languageSelect.value;
		const filtered = translations.filter((translation) => {
			const languageKey = translation.languageCode ?? translation.languageName ?? translation.language ?? 'unknown';
			const haystack = `${translation.word} ${translation.languageName ?? ''} ${translation.languageCode ?? ''} ${translation.sense ?? ''}`.toLocaleLowerCase();
			return (!language || languageKey === language) && (!needle || haystack.includes(needle));
		});
		if (!filtered.length) { results.createDiv({ text: 'No translations match this filter.', cls: 'mynary-empty' }); return; }
		const groups = new Map<string, Map<string, DictionaryEntry['translations']>>();
		filtered.forEach((translation) => {
			const key = translation.sense ?? 'General';
			const languageKey = translation.languageCode ?? translation.languageName ?? translation.language ?? 'Unknown';
			const group = groups.get(key) ?? new Map<string, DictionaryEntry['translations']>();
			const languageGroup = group.get(languageKey) ?? [];
			languageGroup.push(translation);
			group.set(languageKey, languageGroup);
			groups.set(key, group);
		});
		groups.forEach((languages, sense) => {
			if (groups.size > 1) results.createEl('h4', { text: sense });
			const list = results.createEl('ul');
			languages.forEach((items) => {
				const item = items[0];
				if (!item) return;
				const label = item.languageName ?? item.languageCode ?? item.language ?? 'Unknown';
				const words = [...new Set(items.map((translation) => translation.word))].join(', ');
				list.createEl('li', { text: `${label}: ${words}` });
			});
		});
	};
	query.addEventListener('input', render);
	languageSelect.addEventListener('change', render);
	render();
}
