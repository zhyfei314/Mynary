import { App, Modal, Notice } from 'obsidian';
import type { DictionarySettings } from '../settings';

export class VocabularyDeckModal extends Modal {
	private completed = false;
	private select?: HTMLSelectElement;
	private newDeck?: HTMLInputElement;
	private templateSelect?: HTMLSelectElement;

	constructor(
		app: App,
		private decks: string[],
		private defaultDeck: string,
		private templates: DictionarySettings['templates'],
		private defaultTemplateId: string,
		private resolveDeck: (choice?: { deck: string; templateId?: string }) => void,
		private createOnly = false,
	) {
		super(app);
	}

	onOpen() {
		this.modalEl.addClass('mynary-vocabulary-modal');
		this.titleEl.setText(this.createOnly ? 'Create vocabulary deck' : 'Add to vocabulary');
		this.contentEl.createEl('p', { text: 'Choose a deck or create a nested deck using /, for example english/verbs.' });
		if (!this.createOnly) {
			const deckGroup = this.contentEl.createDiv('mynary-modal-field');
			deckGroup.createEl('label', { text: 'Deck' });
			this.select = deckGroup.createEl('select');
			this.decks.forEach((deck) => this.select!.createEl('option', { value: deck, text: deck }));
			this.select.value = this.decks.includes(this.defaultDeck) ? this.defaultDeck : this.decks[0] ?? 'General';
		}
		const deckInput = this.contentEl.createDiv('mynary-modal-field');
		deckInput.createEl('label', { text: this.createOnly ? 'Deck name' : 'Or create a deck' });
		this.newDeck = deckInput.createEl('input', { type: 'text', placeholder: 'New deck or subdeck (optional)' });
		if (!this.createOnly && this.templates.length) {
			const templateField = this.contentEl.createDiv('mynary-modal-field');
			templateField.createEl('label', { text: 'Flashcard template' });
			this.templateSelect = templateField.createEl('select');
			this.templates.forEach((template) => this.templateSelect!.createEl('option', { value: template.id, text: template.name }));
			this.templateSelect.value = this.templates.some((template) => template.id === this.defaultTemplateId) ? this.defaultTemplateId : this.templates[0]!.id;
		}
		const actions = this.contentEl.createDiv('mynary-modal-actions');
		actions.createEl('button', { text: 'Cancel' }).addEventListener('click', () => this.close());
		actions.createEl('button', { text: this.createOnly ? 'Create deck' : 'Add word', cls: 'mod-cta' }).addEventListener('click', () => this.submit());
	}

	onClose() { if (!this.completed) this.resolveDeck(); this.contentEl.empty(); }

	private submit() {
		const requested = this.newDeck?.value.trim() || this.select?.value || '';
		const deck = requested.split('/').map((part) => part.trim()).filter(Boolean).join('/');
		if (!deck || deck.split('/').some((part) => part === '.' || part === '..' || /[\\:*?"<>|]/u.test(part))) {
			new Notice('Enter a valid deck name.');
			return;
		}
		this.completed = true;
		this.resolveDeck({ deck, ...(this.templateSelect?.value ? { templateId: this.templateSelect.value } : {}) });
		this.close();
	}
}
