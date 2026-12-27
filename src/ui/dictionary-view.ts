import { App, ItemView, Modal, setIcon, WorkspaceLeaf } from 'obsidian';
import type MynaryPlugin from '../main';
import { renderLookupEntries, renderOfflineToolbar } from './offline-controls';

export const VIEW_TYPE_DICTIONARY = 'mynary-dictionary-view';

export class LookupModal extends Modal {
	private unsubscribe?: () => void;
	private selectionChoice: boolean;

	constructor(app: App, private plugin: MynaryPlugin, private word: string, selectionTooLong = false) {
		super(app);
		this.selectionChoice = selectionTooLong;
	}

	onOpen() {
		this.modalEl.addClass('mynary-lookup-modal');
		this.unsubscribe = this.plugin.subscribeLookup(() => this.render());
		if (!this.selectionChoice) {
			void this.plugin.lookup(this.word);
			return;
		}
		this.render();
	}

	onClose() {
		this.unsubscribe?.();
		this.contentEl.empty();
	}

	private render() {
		const el = this.contentEl;
		el.empty();
		el.createEl('h2', { text: `Lookup: ${this.word}` });
		renderOfflineToolbar(el, this.plugin, {
			onRelookup: () => void this.plugin.lookup(this.word),
			onOnlineLookup: () => void this.plugin.lookup(this.word, this.plugin.activeLanguage, true, false, true),
		});
		if (this.selectionChoice) {
			el.createDiv({ cls: 'mynary-state', text: 'The selected text is longer than 80 characters or 8 words.' });
			el.createDiv({ cls: 'mynary-selection-preview', text: this.word });
			const actions = el.createDiv('mynary-selection-actions');
			actions.createEl('button', { text: 'Look up exact selection' }).addEventListener('click', () => this.startLookup(this.word));
			actions.createEl('button', { text: 'Look up first word' }).addEventListener('click', () => this.startLookup(this.word.split(' ')[0] ?? this.word));
			actions.createEl('button', { text: 'Cancel' }).addEventListener('click', () => this.close());
			return;
		}
		if (this.plugin.lookupStatus === 'loading') {
			el.createDiv({ cls: 'mynary-state mynary-loading', text: 'Looking up…' });
			return;
		}
		if (this.plugin.lookupStatus === 'error') {
			el.createDiv({ cls: 'mynary-state mynary-error', text: this.plugin.lookupError });
			el.createEl('button', { text: 'Try again' }).addEventListener('click', () => void this.plugin.lookup(this.word));
			return;
		}
		const entries = this.plugin.lastEntries.length ? this.plugin.lastEntries : (this.plugin.lastEntry ? [this.plugin.lastEntry] : []);
		if (entries.length) {
			renderLookupEntries(el, entries, this.plugin);
			el.createEl('button', { text: 'Open in sidebar', cls: 'mynary-secondary-action' }).addEventListener('click', () => {
				this.close();
				void this.plugin.activateView();
			});
		} else {
			el.createDiv({ cls: 'mynary-state mynary-empty', text: 'No result yet.' });
		}
	}

	private startLookup(word: string) {
		this.word = word;
		this.selectionChoice = false;
		void this.plugin.lookup(word);
	}
}

export class DictionaryView extends ItemView {
	private suggestTimer?: number;
	private suggestSeq = 0;

	constructor(leaf: WorkspaceLeaf, private plugin: MynaryPlugin) { super(leaf); }
	getViewType() { return VIEW_TYPE_DICTIONARY; }
	getDisplayText() { return 'Dictionary'; }
	getIcon() { return 'book-open'; }

	onOpen() { this.render(); return Promise.resolve(); }
	onClose() {
		if (this.suggestTimer !== undefined) window.clearTimeout(this.suggestTimer);
		this.contentEl.empty();
		return Promise.resolve();
	}

	render() {
		const el = this.contentEl;
		el.empty();
		el.addClass('mynary-sidebar');
		const searchWrap = el.createDiv('mynary-search-wrap');
		const search = searchWrap.createDiv('mynary-search');
		const input = search.createEl('input', { type: 'text', placeholder: 'Search a word…' });
		input.value = this.plugin.currentQuery;
		input.setAttribute('autocomplete', 'off');
		const submit = search.createEl('button', { cls: 'mynary-search-button' });
		submit.setAttribute('aria-label', 'Search dictionary');
		submit.setAttribute('title', 'Search dictionary');
		setIcon(submit, 'search');

		const suggestionsEl = searchWrap.createDiv('mynary-autocomplete');
		suggestionsEl.hidden = true;
		const hideSuggestions = () => { suggestionsEl.hidden = true; suggestionsEl.empty(); };
		const submitLookup = () => {
			hideSuggestions();
			void this.plugin.lookup(input.value);
		};

		let activeIdx = -1;
		const updateActiveItem = () => {
			const items = [...suggestionsEl.querySelectorAll<HTMLButtonElement>('.mynary-autocomplete-item')];
			items.forEach((btn, i) => btn.toggleClass('is-active', i === activeIdx));
		};

		input.addEventListener('keydown', (event) => {
			const items = [...suggestionsEl.querySelectorAll<HTMLButtonElement>('.mynary-autocomplete-item')];
			if (event.key === 'ArrowDown' && !suggestionsEl.hidden && items.length) {
				event.preventDefault();
				activeIdx = (activeIdx + 1) % items.length;
				updateActiveItem();
				return;
			}
			if (event.key === 'ArrowUp' && !suggestionsEl.hidden && items.length) {
				event.preventDefault();
				activeIdx = activeIdx <= 0 ? items.length - 1 : activeIdx - 1;
				updateActiveItem();
				return;
			}
			if (event.key === 'Escape' && !suggestionsEl.hidden) {
				event.preventDefault();
				hideSuggestions();
				return;
			}
			if (event.key === 'Enter') {
				if (activeIdx >= 0 && !suggestionsEl.hidden && items[activeIdx]) {
					event.preventDefault();
					const chosen = items[activeIdx]!.dataset.word ?? items[activeIdx]!.textContent ?? '';
					input.value = chosen;
					hideSuggestions();
					void this.plugin.lookup(chosen);
					return;
				}
				submitLookup();
			}
		});

		input.addEventListener('input', () => {
			if (this.suggestTimer !== undefined) window.clearTimeout(this.suggestTimer);
			if (this.plugin.settings.offlineSearchAutocomplete === false || this.plugin.settings.offlineDictionaryEnabled === false) {
				hideSuggestions();
				return;
			}
			const prefix = input.value.trim();
			if (prefix.length < 2) {
				hideSuggestions();
				return;
			}
			const seq = ++this.suggestSeq;
			this.suggestTimer = window.setTimeout(() => {
				void this.plugin.suggestOfflineWords(prefix, 8).then((words) => {
					if (seq !== this.suggestSeq || !suggestionsEl.isConnected) return;
					suggestionsEl.empty();
					activeIdx = -1;
					if (!words.length) { suggestionsEl.hidden = true; return; }
					for (const word of words) {
						const btn = suggestionsEl.createEl('button', { cls: 'mynary-autocomplete-item', text: word });
						btn.dataset.word = word;
						btn.addEventListener('mousedown', (event) => {
							event.preventDefault();
							input.value = word;
							hideSuggestions();
							void this.plugin.lookup(word);
						});
					}
					suggestionsEl.hidden = false;
				});
			}, 140);
		});

		input.addEventListener('blur', () => {
			window.setTimeout(hideSuggestions, 120);
		});

		submit.addEventListener('click', submitLookup);
		const selectionLookup = search.createEl('button', { text: 'Lookup selected text', cls: 'mynary-selection-lookup' });
		selectionLookup.empty();
		setIcon(selectionLookup, 'text-search');
		selectionLookup.setAttribute('aria-label', 'Look up selected text');
		selectionLookup.setAttribute('title', 'Look up selected text');
		selectionLookup.addEventListener('click', () => void this.plugin.lookupCurrentSelection());
		const language = search.createEl('select');
		this.plugin.settings.languages.forEach((item) => language.createEl('option', { value: item.code, text: item.code.toUpperCase(), attr: { 'aria-label': item.name, title: item.name } }));
		language.setAttribute('aria-label', 'Dictionary language');
		language.setAttribute('title', this.plugin.settings.languages.find((item) => item.code === this.plugin.activeLanguage)?.name ?? this.plugin.activeLanguage.toUpperCase());
		language.value = this.plugin.activeLanguage;
		language.addEventListener('change', () => {
			this.plugin.settings.defaultLanguage = language.value;
			language.setAttribute('title', this.plugin.settings.languages.find((item) => item.code === language.value)?.name ?? language.value.toUpperCase());
			void this.plugin.saveSettings();
		});
		renderOfflineToolbar(el, this.plugin, {
			onRelookup: () => void this.plugin.lookup(this.plugin.currentQuery || input.value),
			onOnlineLookup: () => void this.plugin.lookup(this.plugin.currentQuery || input.value, this.plugin.activeLanguage, true, false, true),
		});
		const entries = this.plugin.lastEntries.length ? this.plugin.lastEntries : (this.plugin.lastEntry ? [this.plugin.lastEntry] : []);
		if (this.plugin.lookupStatus === 'loading') {
			el.createDiv({ text: `Looking up “${this.plugin.currentQuery}”…`, cls: 'mynary-state mynary-loading' });
		} else if (this.plugin.lookupStatus === 'error') {
			el.createDiv({ text: this.plugin.lookupError, cls: 'mynary-state mynary-error' });
			el.createEl('button', { text: 'Try again' }).addEventListener('click', submitLookup);
		} else if (entries.length) {
			renderLookupEntries(el, entries, this.plugin);
		} else {
			el.createDiv({ text: 'Select a word in a note or search above.', cls: 'mynary-empty' });
		}
		if (this.plugin.getHistory().length) {
			const history = el.createDiv('mynary-history');
			history.createEl('h4', { text: 'Recent lookups' });
			const historySearch = history.createEl('input', { type: 'search', placeholder: 'Search history…' });
			const historyItems = history.createDiv('mynary-history-items');
			const drawHistory = () => {
				historyItems.empty();
				this.plugin.getHistory().filter((word) => word.toLocaleLowerCase().includes(historySearch.value.trim().toLocaleLowerCase())).forEach((word) => {
					const row = historyItems.createDiv('mynary-history-row');
					row.createEl('button', { text: word }).addEventListener('click', () => void this.plugin.lookup(word));
					row.createEl('button', { text: '×', attr: { 'aria-label': `Remove ${word} from history`, title: 'Remove from history' } }).addEventListener('click', () => void this.plugin.removeHistoryItem(word));
				});
			};
			historySearch.addEventListener('input', drawHistory);
			drawHistory();
		}
	}
}
