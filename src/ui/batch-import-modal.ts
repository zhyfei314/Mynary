import { App, MarkdownView, Modal, Notice } from 'obsidian';
import type MynaryPlugin from '../main';
import type { VocabularyCard } from '../services/vocabulary';
import { extractUnknownWords, parseWordList } from '../utils/batch-words';

export { extractUnknownWords, parseWordList };

export interface BatchImportOptions {
	words: string[];
	deck: string;
	offlineOnly: boolean;
	createNotes: boolean;
	onlineLimit: number;
	delayMs: number;
}

export class BatchImportModal extends Modal {
	private cancelled = false;
	private running = false;

	constructor(app: App, private plugin: MynaryPlugin) {
		super(app);
	}

	onOpen() {
		this.modalEl.addClass('mynary-pack-modal');
		this.titleEl.setText('Batch word import');
		const el = this.contentEl;
		el.empty();

		el.createEl('p', {
			text: 'Paste words (one per line or comma-separated), or scan the active note for unknown words. Offline-only imports have no limit; online Wiktionary lookups are rate-limited to avoid overloading the server.',
		});

		const textarea = el.createEl('textarea', {
			cls: 'mynary-inline-textarea',
			attr: { placeholder: 'One word per line…', rows: '6' },
		});

		const scanBtn = el.createEl('button', { text: 'Scan active note for unknown words' });
		scanBtn.addEventListener('click', () => {
			const view = this.app.workspace.getActiveViewOfType(MarkdownView);
			if (!view) { new Notice('Open a Markdown note first.'); return; }
			const known = new Set(this.plugin.getVocabulary().map((c) => c.entry.word.trim().toLocaleLowerCase()));
			const unknown = extractUnknownWords(view.editor.getValue(), known);
			textarea.value = unknown.join('\n');
			new Notice(`Found ${unknown.length} unknown words in the active note.`);
		});

		const deckField = el.createDiv('mynary-modal-field');
		deckField.createEl('label', { text: 'Target deck' });
		const deckSelect = deckField.createEl('select');
		for (const deck of this.plugin.getVocabularyDecks()) deckSelect.createEl('option', { value: deck, text: deck });
		deckSelect.value = this.plugin.settings.defaultVocabularyDeck ?? 'General';
		const notesLabel = el.createEl('label', { cls: 'mynary-combined-pack-check' });
		const notesCheck = notesLabel.createEl('input', { type: 'checkbox' });
		notesLabel.createSpan({ text: 'Also create vocabulary notes' });

		const modeWrap = el.createDiv('mynary-modal-field');
		const offlineLabel = modeWrap.createEl('label', { cls: 'mynary-combined-pack-check' });
		const offlineCheck = offlineLabel.createEl('input', { type: 'checkbox' });
		offlineCheck.checked = this.plugin.settings.offlineDictionaryEnabled !== false;
		offlineLabel.createSpan({ text: 'Offline packs only (unlimited batch size)' });

		const onlineLimit = this.plugin.settings.batchOnlineLimit ?? 15;
		const delayMs = this.plugin.settings.batchOnlineDelayMs ?? 600;
		const limitNote = modeWrap.createDiv({
			cls: 'mynary-pack-catalog-status',
			text: offlineCheck.checked
				? 'No word limit when using offline packs only.'
				: `Online rate limit: max ${onlineLimit} words per run, ${delayMs}ms delay between Wiktionary requests.`,
		});
		offlineCheck.addEventListener('change', () => {
			limitNote.setText(
				offlineCheck.checked
					? 'No word limit when using offline packs only.'
					: `Online rate limit: max ${onlineLimit} words per run, ${delayMs}ms delay between Wiktionary requests.`,
			);
		});

		const statusEl = el.createDiv({ cls: 'mynary-pack-catalog-status' });
		const actions = el.createDiv('mynary-modal-actions');
		const cancelBtn = actions.createEl('button', { text: 'Close' });
		const startBtn = actions.createEl('button', { text: 'Import words', cls: 'mod-cta' });

		cancelBtn.addEventListener('click', () => {
			if (this.running) {
				this.cancelled = true;
				cancelBtn.setText('Stopping…');
			} else {
				this.close();
			}
		});

		startBtn.addEventListener('click', () => {
			const words = parseWordList(textarea.value);
			if (!words.length) { new Notice('Enter at least one word.'); return; }
			const offlineOnly = offlineCheck.checked;
			const targetWords = offlineOnly ? words : words.slice(0, onlineLimit);
			if (!offlineOnly && words.length > onlineLimit) {
				new Notice(`Online import capped at ${onlineLimit} words per run. Run again for the remaining ${words.length - onlineLimit} words.`);
			}
			this.running = true;
			this.cancelled = false;
			startBtn.disabled = true;
			cancelBtn.setText('Stop');
			void this.runImport(targetWords, deckSelect.value, offlineOnly, delayMs, notesCheck.checked, statusEl).finally(() => {
				this.running = false;
				startBtn.disabled = false;
				cancelBtn.setText('Close');
			});
		});
	}

	onClose() {
		this.cancelled = true;
		this.contentEl.empty();
	}

	private async runImport(words: string[], deck: string, offlineOnly: boolean, delayMs: number, createNotes: boolean, statusEl: HTMLElement) {
		let added = 0;
		const missed: string[] = [];
		const noteCards: VocabularyCard[] = [];
		for (let i = 0; i < words.length; i++) {
			if (this.cancelled) {
				statusEl.setText(`Stopped at ${i}/${words.length}. Added ${added}.`);
				return;
			}
			const word = words[i]!;
			statusEl.setText(`Importing ${i + 1}/${words.length}: “${word}”…`);
			const entry = await this.plugin.lookup(word, this.plugin.activeLanguage, false, offlineOnly, false);
			if (entry) {
				const previousIds = new Set(this.plugin.getVocabulary().map((card) => card.id));
				await this.plugin.addVocabulary(entry, 'learning', deck);
				if (createNotes) noteCards.push(...this.plugin.getVocabulary().filter((card) => !previousIds.has(card.id) && card.entry.word.toLocaleLowerCase() === entry.word.toLocaleLowerCase() && card.entry.language === entry.language));
				added++;
			} else {
				missed.push(word);
			}
			if (!offlineOnly && i + 1 < words.length && delayMs > 0) {
				await new Promise((resolve) => window.setTimeout(resolve, delayMs));
			}
		}
		if (createNotes && noteCards.length) await this.plugin.createVocabularyNotes(noteCards);
		const summary = `Done: added ${added}/${words.length} words to ${deck}${missed.length ? `. Missed: ${missed.slice(0, 8).join(', ')}${missed.length > 8 ? '…' : ''}` : '.'}`;
		statusEl.setText(summary);
		new Notice(summary, 8000);
	}
}
