import { ItemView, MarkdownRenderer, Menu, setIcon, WorkspaceLeaf } from 'obsidian';
import type { DictionaryEntry } from '../types';
import type { ReviewLogEntry, ReviewRating, VocabularyCard, VocabularySchedulingOptions, VocabularyStatus } from '../services/vocabulary';
import { compactVocabularyAnswer, computeVocabularyStats, dueVocabularyCards, formatVocabularyInterval, vocabularyQueueCounts, vocabularyRatingInterval } from '../services/vocabulary';
import { hasClozeMarkup, renderClozeSide } from '../utils/context';
import { compareDictation } from '../utils/dictation';

export const VIEW_TYPE_VOCABULARY = 'mynary-vocabulary-view';

export interface InlineCardContent {
	front: string;
	back: string;
	notes: string;
}

export { compareDictation };

export interface VocabularyController {
	getVocabulary(): VocabularyCard[];
	getReviewLog(): ReviewLogEntry[];
	getSchedulingOptions(): VocabularySchedulingOptions;
	getVocabularyDecks(): string[];
	getNewCardsPerDay(): number;
	createVocabularyDeck(): Promise<void>;
	moveVocabularyCard(card: VocabularyCard, deck: string): Promise<void>;
	addVocabulary(entry: DictionaryEntry, status?: VocabularyStatus): Promise<void>;
	setVocabularyCardStatus(card: VocabularyCard, status: VocabularyStatus): Promise<void>;
	rateVocabularyCard(card: VocabularyCard, rating: ReviewRating): Promise<void>;
	buryVocabularyCard(card: VocabularyCard): Promise<void>;
	suspendVocabularyCard(card: VocabularyCard): Promise<void>;
	removeVocabularyCard(card: VocabularyCard): Promise<void>;
	exportVocabularyFile(format: 'json' | 'csv' | 'anki'): Promise<void>;
	createVocabularyNotes(cards: VocabularyCard[]): Promise<void>;
	openLegacyFlashcardMigration(): Promise<void>;
	openVocabularyNote(card: VocabularyCard): Promise<void>;
	readVocabularyNote(card: VocabularyCard, side?: 'front' | 'back'): Promise<string | undefined>;
	readVocabularyNoteEditable(card: VocabularyCard): Promise<InlineCardContent>;
	saveVocabularyNoteEditable(card: VocabularyCard, content: InlineCardContent): Promise<void>;
	speakWord(word: string, language: string): Promise<void>;
	createClozeCard(card: VocabularyCard): Promise<void>;
	openBatchImport(): void;
}

const STATUS_LABELS: Record<VocabularyStatus, string> = {
	learning: 'Learning',
	review: 'Needs review',
	known: 'Known',
	suspended: 'Suspended',
};

export class VocabularyView extends ItemView {
	private dueOnly = false;
	private studyMode = false;
	private revealed = false;
	private studyIndex = 0;
	private selected = new Set<string>();
	private selectedDeck = '';
	private noteAnswer?: { id: string; text: string };
	private noteFront?: { id: string; text: string };
	private frontReads = new Set<string>();
	private editingCardId?: string;
	private statsOpen = false;
	private dictationMode = false;
	private dictationInput = '';
	private dictationResult?: 'correct' | 'wrong';
	private lastSpokenCardId?: string;

	constructor(leaf: WorkspaceLeaf, private controller: VocabularyController) { super(leaf); }
	getViewType() { return VIEW_TYPE_VOCABULARY; }
	getDisplayText() { return 'Vocabulary study'; }
	getIcon() { return 'library'; }
	onOpen() { this.render(); return Promise.resolve(); }
	onClose() { this.contentEl.empty(); return Promise.resolve(); }
	setDueOnly(value: boolean) {
		this.dueOnly = value;
		this.studyMode = value;
		this.studyIndex = 0;
		this.revealed = false;
		this.editingCardId = undefined;
		this.render();
	}

	private createIconButton(
		parent: HTMLElement,
		icon: string,
		label: string,
		onClick: (event: MouseEvent, button: HTMLButtonElement) => void,
		extraCls = '',
	): HTMLButtonElement {
		const button = parent.createEl('button', {
			cls: `mynary-vocab-icon-btn${extraCls ? ` ${extraCls}` : ''}`,
			attr: { 'aria-label': label, title: label },
		});
		setIcon(button, icon);
		button.addEventListener('click', (event) => onClick(event, button));
		return button;
	}

	render() {
		const el = this.contentEl;
		el.empty();
		el.addClass('mynary-vocabulary-view');
		const cards = this.controller.getVocabulary();
		const matchingCards = this.filterByDeck(cards);
		const due = dueVocabularyCards(matchingCards, Date.now(), this.controller.getNewCardsPerDay());

		// Compact icon-first header
		const header = el.createDiv('mynary-vocabulary-header');
		const titleRow = header.createDiv('mynary-vocabulary-title-row');
		if (this.selectedDeck || this.studyMode) {
			const backBtn = titleRow.createEl('button', {
				cls: 'mynary-vocab-back-btn',
				attr: { 'aria-label': 'All decks', title: 'All decks' },
			});
			setIcon(backBtn, 'arrow-left');
			backBtn.createSpan({ text: 'All decks' });
			backBtn.addEventListener('click', () => {
				if (this.studyMode) {
					this.studyMode = false;
					this.dueOnly = false;
				} else {
					this.selectedDeck = '';
				}
				this.editingCardId = undefined;
				this.render();
			});
		} else {
			titleRow.createEl('h2', { text: 'Vocabulary study' });
		}

		const actions = titleRow.createDiv('mynary-vocabulary-header-actions');
		if (!this.studyMode) {
			const studyBtn = this.createIconButton(actions, 'play', `Study due (${due.length})`, () => {
				this.studyMode = true;
				this.dueOnly = true;
				this.studyIndex = 0;
				this.revealed = false;
				this.editingCardId = undefined;
				this.render();
			}, due.length ? 'mod-cta mynary-study-trigger' : 'mynary-study-trigger');
			studyBtn.createSpan({ cls: 'mynary-study-badge', text: String(due.length) });
		} else {
			this.createIconButton(actions, 'list', 'Vocabulary list', () => {
				this.studyMode = false;
				this.dueOnly = false;
				this.editingCardId = undefined;
				this.render();
			});
		}

		this.createIconButton(actions, 'folder-plus', 'New deck', () => {
			void this.controller.createVocabularyDeck();
		});
		this.createIconButton(actions, 'list-plus', 'Batch import words', () => {
			this.controller.openBatchImport();
		});
		this.createIconButton(actions, 'sparkles', 'Upgrade old cards', () => {
			void this.controller.openLegacyFlashcardMigration();
		});
		this.createIconButton(actions, 'download', 'Export vocabulary', (event) => {
			const menu = new Menu();
			menu.addItem((item) => item.setTitle('Export Anki (.txt)').setIcon('layers').onClick(() => void this.controller.exportVocabularyFile('anki')));
			menu.addItem((item) => item.setTitle('Export CSV').setIcon('sheet').onClick(() => void this.controller.exportVocabularyFile('csv')));
			menu.addItem((item) => item.setTitle('Export JSON').setIcon('file-json').onClick(() => void this.controller.exportVocabularyFile('json')));
			menu.showAtMouseEvent(event);
		});

		if (this.selectedDeck && !this.studyMode) {
			const queue = vocabularyQueueCounts(matchingCards, Date.now(), this.controller.getNewCardsPerDay());
			const overview = el.createDiv('mynary-vocabulary-queue-overview');
			overview.createEl('strong', { text: this.selectedDeck, cls: 'mynary-current-deck-title' });
			const countsWrap = overview.createDiv('mynary-vocabulary-deck-counts');
			for (const [kind, label, count] of [['new', 'New', queue.newCards], ['learning', 'Learning', queue.learningCards], ['review', 'Review', queue.reviewCards]] as const) {
				const badge = countsWrap.createSpan({ cls: `mynary-queue-count mynary-queue-${kind}`, attr: { title: label } });
				badge.createEl('strong', { text: String(count) });
				badge.createSpan({ text: label });
			}
		}

		if (this.studyMode) { this.renderFlashcard(el, due); return; }
		if (!this.selectedDeck) {
			this.renderStatsPanel(el, cards);
			const decks = el.createDiv('mynary-vocabulary-decks');
			for (const deck of this.controller.getVocabularyDecks()) {
				const deckCards = cards.filter((card) => card.deck === deck || card.deck.startsWith(`${deck}/`));
				const queue = vocabularyQueueCounts(deckCards, Date.now(), this.controller.getNewCardsPerDay());
				const item = decks.createEl('button', { cls: 'mynary-vocabulary-deck' });
				const top = item.createDiv('mynary-vocabulary-deck-top');
				top.createEl('strong', { text: deck });
				top.createSpan({ cls: 'mynary-vocabulary-deck-total', text: String(deckCards.length), attr: { title: `${deckCards.length} cards` } });
				const counts = item.createDiv('mynary-vocabulary-deck-counts');
				for (const [kind, label, count] of [['new', 'New', queue.newCards], ['learning', 'Learning', queue.learningCards], ['review', 'Review', queue.reviewCards]] as const) {
					const badge = counts.createSpan({ cls: `mynary-queue-count mynary-queue-${kind}`, attr: { title: label } });
					badge.createEl('strong', { text: String(count) });
					badge.createSpan({ text: label });
				}
				item.addEventListener('click', () => { this.selectedDeck = deck; this.render(); });
			}
			if (!this.controller.getVocabularyDecks().length) decks.createDiv({ text: 'Create a deck, then add words from a dictionary lookup.', cls: 'mynary-empty' });
			return;
		}

		const toolbar = el.createDiv('mynary-vocab-list-toolbar');
		const search = toolbar.createEl('input', { type: 'search', placeholder: 'Filter vocabulary…', cls: 'mynary-vocabulary-search' });
		const makeNotes = this.createIconButton(toolbar, 'external-link', 'Open notes for selected', () => {
			cards.filter((card) => this.selected.has(card.id)).forEach((card) => void this.controller.openVocabularyNote(card));
		});
		makeNotes.disabled = this.selected.size === 0;

		const listEl = el.createDiv('mynary-vocabulary-list');
		const draw = () => {
			listEl.empty();
			const term = search.value.trim().toLocaleLowerCase();
			const shown = matchingCards.filter((card) => (!this.dueOnly || card.status !== 'known' && card.status !== 'suspended' && card.dueAt <= Date.now()) && (!term || `${card.entry.word} ${card.entry.language} ${card.entry.translations.map((item) => item.word).join(' ')}`.toLocaleLowerCase().includes(term)));
			if (!shown.length) {
				listEl.createDiv({ text: cards.length ? 'No matching vocabulary.' : 'Add words from dictionary lookups to start learning.', cls: 'mynary-empty' });
				return;
			}
			for (const card of shown) {
				const row = listEl.createDiv('mynary-vocabulary-row');
				const check = row.createEl('input', { type: 'checkbox' });
				check.checked = this.selected.has(card.id);
				check.setAttribute('aria-label', `Select ${card.entry.word}`);
				check.addEventListener('change', () => {
					if (check.checked) this.selected.add(card.id);
					else this.selected.delete(card.id);
					makeNotes.disabled = this.selected.size === 0;
				});

				const info = row.createDiv('mynary-vocabulary-info');
				const head = info.createDiv('mynary-vocabulary-row-head');
				head.createEl('strong', { text: card.entry.word });
				head.createSpan({ cls: 'mynary-vocab-lang-tag', text: card.entry.language.toUpperCase() });
				head.createSpan({ cls: `mynary-vocab-status-dot is-${card.status}`, attr: { title: STATUS_LABELS[card.status], 'aria-label': STATUS_LABELS[card.status] } });
				const preview = card.entry.meanings[0]?.definitions[0]?.text ?? card.entry.translations[0]?.word ?? '';
				if (preview) info.createDiv({ cls: 'mynary-vocabulary-preview', text: preview });

				const rowActions = row.createDiv('mynary-vocabulary-row-actions');
				this.createIconButton(
					rowActions,
					this.editingCardId === card.id ? 'x' : 'pencil',
					this.editingCardId === card.id ? 'Close quick edit' : `Quick edit ${card.entry.word}`,
					() => {
						this.editingCardId = this.editingCardId === card.id ? undefined : card.id;
						draw();
					},
				);
				this.createIconButton(
					rowActions,
					'more-vertical',
					`More actions for ${card.entry.word}`,
					(event) => this.openCardMenu(event, card),
				);

				if (this.editingCardId === card.id) {
					const editorWrap = listEl.createDiv('mynary-inline-editor-wrap');
					this.renderInlineEditor(editorWrap, card, () => {
						this.editingCardId = undefined;
						this.render();
					});
				}
			}
		};
		search.addEventListener('input', draw);
		draw();
	}

	private openCardMenu(event: MouseEvent, card: VocabularyCard) {
		const menu = new Menu();
		menu.addItem((item) => item.setTitle('Open note').setIcon('external-link').onClick(() => void this.controller.openVocabularyNote(card)));
		menu.addItem((item) => item.setTitle('Create cloze card').setIcon('braces').onClick(() => void this.controller.createClozeCard(card)));
		menu.addSeparator();
		for (const status of ['learning', 'review', 'known', 'suspended'] as const) {
			menu.addItem((item) => item
				.setTitle(`Status: ${STATUS_LABELS[status]}`)
				.setChecked(card.status === status)
				.onClick(() => void this.controller.setVocabularyCardStatus(card, status)));
		}
		menu.addSeparator();
		const decks = this.controller.getVocabularyDecks();
		for (const deck of decks) {
			menu.addItem((item) => item
				.setTitle(`Move to: ${deck}`)
				.setChecked(card.deck === deck)
				.onClick(() => void this.controller.moveVocabularyCard(card, deck)));
		}
		menu.addSeparator();
		menu.addItem((item) => item
			.setTitle('Remove card (keep note)')
			.setIcon('trash-2')
			.onClick(() => {
				this.selected.delete(card.id);
				void this.controller.removeVocabularyCard(card);
			}));
		menu.showAtMouseEvent(event);
	}

	private renderStatsPanel(container: HTMLElement, cards: VocabularyCard[]) {
		const stats = computeVocabularyStats(cards, this.controller.getReviewLog());
		const details = container.createEl('details', { cls: 'mynary-stats-panel' });
		details.open = this.statsOpen;
		details.addEventListener('toggle', () => { this.statsOpen = details.open; });
		details.createEl('summary', {
			cls: 'mynary-stats-summary',
			text: `Statistics · ${stats.reviewedToday} today · ${stats.streakDays}d streak`,
		});
		const body = details.createDiv('mynary-stats-body');
		const kpis = body.createDiv('mynary-stats-kpis');
		const addKpi = (label: string, value: string) => {
			const kpi = kpis.createDiv('mynary-stats-kpi');
			kpi.createEl('strong', { text: value });
			kpi.createSpan({ text: label });
		};
		addKpi('Reviewed', String(stats.reviewedToday));
		addKpi('Streak', `${stats.streakDays}d`);
		addKpi('Buried', String(stats.buriedCount));
		addKpi('Suspended', String(stats.suspendedCount));

		const forecastWrap = body.createDiv('mynary-stats-section');
		forecastWrap.createEl('h4', { text: 'Due forecast (7 days)' });
		const chart = forecastWrap.createDiv('mynary-stats-forecast');
		const maxCount = Math.max(1, ...stats.dueForecast.map((item) => item.count));
		for (const day of stats.dueForecast) {
			const barWrap = chart.createDiv('mynary-stats-bar-wrap');
			barWrap.createSpan({ cls: 'mynary-stats-bar-count', text: String(day.count) });
			const track = barWrap.createDiv('mynary-stats-bar-track');
			const fill = track.createDiv('mynary-stats-bar-fill');
			fill.style.height = `${Math.max(day.count ? 8 : 0, Math.round((day.count / maxCount) * 100))}%`;
			barWrap.createSpan({ cls: 'mynary-stats-bar-label', text: day.label });
		}

		if (stats.deckRetention.length) {
			const retentionWrap = body.createDiv('mynary-stats-section');
			retentionWrap.createEl('h4', { text: 'Deck retention (90 days)' });
			for (const row of stats.deckRetention) {
				const item = retentionWrap.createDiv('mynary-stats-retention-row');
				item.createSpan({ text: row.deck });
				item.createSpan({ text: `${row.retentionRate}% (${row.passedReviews}/${row.totalReviews})` });
			}
		}
	}

	private renderInlineEditor(container: HTMLElement, card: VocabularyCard, onDone: () => void) {
		const form = container.createDiv('mynary-inline-editor');
		form.createDiv({ cls: 'mynary-loading', text: 'Loading card content…' });
		void this.controller.readVocabularyNoteEditable(card).then((data) => {
			if (!form.isConnected) return;
			form.empty();
			form.createEl('label', { text: 'Front (supports Markdown & embeds)' });
			const frontInput = form.createEl('textarea', { cls: 'mynary-inline-textarea' });
			frontInput.rows = 2;
			frontInput.value = data.front;

			form.createEl('label', { text: 'Back (images, video, audio, code…)' });
			const backInput = form.createEl('textarea', { cls: 'mynary-inline-textarea' });
			backInput.rows = 4;
			backInput.value = data.back;

			form.createEl('label', { text: 'Notes' });
			const notesInput = form.createEl('textarea', { cls: 'mynary-inline-textarea' });
			notesInput.rows = 2;
			notesInput.value = data.notes;

			const actions = form.createDiv('mynary-inline-editor-actions');
			const saveBtn = actions.createEl('button', { text: 'Save', cls: 'mod-cta' });
			saveBtn.addEventListener('click', () => {
				saveBtn.disabled = true;
				void this.controller.saveVocabularyNoteEditable(card, {
					front: frontInput.value,
					back: backInput.value,
					notes: notesInput.value,
				}).then(() => {
					this.frontReads.delete(card.id);
					this.noteFront = { id: card.id, text: frontInput.value.trim() };
					this.noteAnswer = { id: card.id, text: backInput.value.trim() };
					onDone();
				});
			});
			this.createIconButton(actions, 'external-link', 'Open file', () => void this.controller.openVocabularyNote(card));
			this.createIconButton(actions, 'x', 'Cancel', onDone);
		});
	}

	private filterByDeck(cards: VocabularyCard[]) {
		return this.selectedDeck ? cards.filter((card) => card.deck === this.selectedDeck || card.deck.startsWith(`${this.selectedDeck}/`)) : cards;
	}

	private renderFlashcard(container: HTMLElement, due: VocabularyCard[]) {
		if (!due.length) {
			container.createDiv({ cls: 'mynary-empty', text: 'Nothing due. Add words or come back later.' });
			return;
		}
		const card = due[Math.min(this.studyIndex, due.length - 1)]!;
		if (!this.frontReads.has(card.id)) {
			this.frontReads.add(card.id);
			void this.controller.readVocabularyNote(card, 'front').then((front) => {
				if (!front) return;
				this.noteFront = { id: card.id, text: front };
				this.render();
			});
		}

		const panel = container.createDiv('mynary-flashcard');
		const topBar = panel.createDiv('mynary-flashcard-topbar');
		topBar.createDiv({ cls: 'mynary-flashcard-progress', text: `${Math.min(this.studyIndex + 1, due.length)} / ${due.length} · ${card.entry.language.toUpperCase()}` });
		const cardActions = topBar.createDiv('mynary-flashcard-actions');
		this.createIconButton(
			cardActions,
			'headphones',
			this.dictationMode ? 'Disable dictation mode' : 'Enable listening / dictation mode',
			() => {
				this.dictationMode = !this.dictationMode;
				this.dictationInput = '';
				this.dictationResult = undefined;
				this.lastSpokenCardId = undefined;
				this.render();
			},
			this.dictationMode ? 'is-active' : '',
		);
		this.createIconButton(cardActions, 'volume-2', 'Listen (play directly)', () => {
			void this.controller.speakWord(card.entry.word, card.entry.language);
		});
		this.createIconButton(cardActions, 'pencil', 'Quick edit', () => {
			this.editingCardId = card.id;
			this.render();
		});
		this.createIconButton(cardActions, 'clock', 'Bury until tomorrow', () => {
			void this.controller.buryVocabularyCard(card).then(() => {
				this.revealed = false;
				this.studyIndex = Math.min(this.studyIndex, Math.max(0, dueVocabularyCards(this.filterByDeck(this.controller.getVocabulary()), Date.now(), this.controller.getNewCardsPerDay()).length - 1));
				this.render();
			});
		});
		this.createIconButton(cardActions, 'pause-circle', 'Suspend card', () => {
			void this.controller.suspendVocabularyCard(card).then(() => {
				this.revealed = false;
				this.studyIndex = Math.min(this.studyIndex, Math.max(0, dueVocabularyCards(this.filterByDeck(this.controller.getVocabulary()), Date.now(), this.controller.getNewCardsPerDay()).length - 1));
				this.render();
			});
		});
		this.createIconButton(cardActions, 'external-link', 'Open card note', () => void this.controller.openVocabularyNote(card));

		// Render full Markdown with native Obsidian embeds (images, video, audio, code, callouts, wikilinks)
		const front = panel.createDiv('mynary-flashcard-front markdown-rendered');
		const rawFront = this.noteFront?.id === card.id ? this.noteFront.text : `# ${card.entry.word}`;
		const isCloze = hasClozeMarkup(rawFront);
		if (this.dictationMode && !this.revealed) {
			if (this.lastSpokenCardId !== card.id) {
				this.lastSpokenCardId = card.id;
				void this.controller.speakWord(card.entry.word, card.entry.language);
			}
			const dictateBox = panel.createDiv('mynary-dictation-box');
			const playBtn = dictateBox.createEl('button', { cls: 'mynary-dictation-play', attr: { 'aria-label': 'Play pronunciation', title: 'Play pronunciation' } });
			setIcon(playBtn, 'volume-2');
			playBtn.createSpan({ text: 'Play audio' });
			playBtn.addEventListener('click', () => void this.controller.speakWord(card.entry.word, card.entry.language));

			const inputRow = dictateBox.createDiv('mynary-dictation-input-row');
			const input = inputRow.createEl('input', { type: 'text', placeholder: 'Type what you hear…', cls: 'mynary-dictation-input' });
			input.value = this.dictationInput;
			const check = () => {
				this.dictationInput = input.value;
				const match = input.value.trim().toLocaleLowerCase() === card.entry.word.trim().toLocaleLowerCase();
				this.dictationResult = match ? 'correct' : 'wrong';
				this.render();
			};
			input.addEventListener('input', () => { this.dictationInput = input.value; });
			input.addEventListener('keydown', (event) => { if (event.key === 'Enter') check(); });
			const checkBtn = inputRow.createEl('button', { text: 'Check', cls: 'mod-cta' });
			checkBtn.addEventListener('click', check);

			if (this.dictationResult === 'correct') {
				dictateBox.createDiv({ cls: 'mynary-dictation-feedback is-correct', text: `Exact match: ${card.entry.word}` });
			} else if (this.dictationResult === 'wrong') {
				const feedback = dictateBox.createDiv({ cls: 'mynary-dictation-feedback is-wrong' });
				feedback.createSpan({ text: 'Not quite. Expected: ' });
				const diff = feedback.createSpan({ cls: 'mynary-dictation-diff' });
				for (const part of compareDictation(this.dictationInput, card.entry.word)) {
					diff.createSpan({ text: part.character, cls: `is-${part.state}` });
				}
			}
		} else {
			const frontSource = isCloze ? renderClozeSide(rawFront, this.revealed ? 'back' : 'front') : rawFront;
			void MarkdownRenderer.render(this.app, frontSource, front, card.filePath ?? '', this);
		}

		if (this.editingCardId === card.id) {
			this.renderInlineEditor(panel, card, () => {
				this.editingCardId = undefined;
				this.render();
			});
			return;
		}

		const scheduling = this.controller.getSchedulingOptions();
		if (this.revealed) {
			const rawAnswer = this.noteAnswer?.id === card.id ? this.noteAnswer.text : '';
			const fallback = compactVocabularyAnswer(card) || 'No definition in this pack yet.';
			const answer = panel.createDiv('mynary-flashcard-answer markdown-rendered');
			// Always prefer the full note back content so embeds (images, video, audio, code) render natively.
			void MarkdownRenderer.render(this.app, rawAnswer || fallback, answer, card.filePath ?? '', this);
			const ratings = panel.createDiv('mynary-flashcard-ratings');
			for (const [rating, label] of [['again', 'Again'], ['hard', 'Hard'], ['good', 'Good'], ['easy', 'Easy']] as const) {
				const interval = vocabularyRatingInterval(card, rating, Date.now(), scheduling);
				const button = ratings.createEl('button', { cls: `mynary-rating-button mynary-rating-${rating}` });
				button.createSpan({ cls: 'mynary-rating-label', text: label });
				button.createSpan({ cls: 'mynary-rating-interval', text: formatVocabularyInterval(interval) });
				button.title = `${label}: next review in ${formatVocabularyInterval(interval)}`;
					button.addEventListener('click', () => {
					void this.controller.rateVocabularyCard(card, rating).then(() => {
						this.studyIndex = Math.min(this.studyIndex, Math.max(0, dueVocabularyCards(this.filterByDeck(this.controller.getVocabulary()), Date.now(), this.controller.getNewCardsPerDay()).length - 1));
						this.revealed = false;
						this.dictationInput = '';
						this.dictationResult = undefined;
						this.lastSpokenCardId = undefined;
						this.render();
					});
				});
			}
		} else {
			const reveal = panel.createEl('button', { text: 'Show answer', cls: 'mod-cta mynary-reveal-btn' });
			reveal.addEventListener('click', () => {
				void this.controller.readVocabularyNote(card).then((answer) => {
					this.noteAnswer = answer ? { id: card.id, text: answer } : undefined;
					this.revealed = true;
					this.render();
				});
			});
		}
	}
}
