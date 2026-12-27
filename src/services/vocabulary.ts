import type { DictionaryEntry } from '../types';
import { fsrsRatingInterval, reviewWithFsrs } from './fsrs-scheduler';

export type VocabularyStatus = 'known' | 'learning' | 'review' | 'suspended';
export type ReviewRating = 'again' | 'hard' | 'good' | 'easy';

export interface ReviewLogEntry {
	timestamp: number;
	deck: string;
	rating: ReviewRating;
}

export interface VocabularySchedulingOptions {
	/** Use FSRS-5 instead of the default SM-2 scheduler. */
	algorithm?: 'sm2' | 'fsrs-5';
	/** Desired retention between 0.70 and 0.98 (default 0.90). */
	retentionTarget?: number;
	/** Learning step delays in minutes for new/lapsed cards (default [1, 10]). */
	learningStepsMinutes?: number[];
}

export interface AnkiExportOptions {
	/** Generate styled HTML cards for Anki instead of plain text breaks. */
	richHtml?: boolean;
	/** Optional map of card ID -> audio filename stored in vault (emits [sound:...]). */
	audioByCardId?: Record<string, string>;
	/** Emit Anki native {{tts <locale>:Word}} tags when no vault audio file exists. */
	includeAnkiTts?: boolean;
}

const ANKI_TTS_LOCALES: Readonly<Record<string, string>> = {
	en: 'en_US', vi: 'vi_VN', ja: 'ja_JP', ko: 'ko_KR', zh: 'zh_CN',
	fr: 'fr_FR', de: 'de_DE', es: 'es_ES', it: 'it_IT', pt: 'pt_BR',
	ru: 'ru_RU', nl: 'nl_NL', pl: 'pl_PL', sv: 'sv_SE', tr: 'tr_TR',
	ar: 'ar_SA', hi: 'hi_IN', th: 'th_TH', id: 'id_ID', uk: 'uk_UA',
};

export function ankiTtsLocale(language: string): string {
	const code = language.trim().toLowerCase();
	return ANKI_TTS_LOCALES[code] ?? `${code}_${code.toUpperCase()}`;
}

export interface DeckRetentionStats {
	deck: string;
	totalReviews: number;
	passedReviews: number;
	retentionRate: number;
}

export interface VocabularyStudyStats {
	reviewedToday: number;
	streakDays: number;
	dueForecast: Array<{ label: string; count: number }>;
	deckRetention: DeckRetentionStats[];
	suspendedCount: number;
	buriedCount: number;
}

export interface VocabularyCard {
	id: string;
	entry: DictionaryEntry;
	status: VocabularyStatus;
	deck: string;
	addedAt: number;
	dueAt: number;
	lastReviewedAt?: number;
	firstReviewedAt?: number;
	buriedUntil?: number;
	intervalDays: number;
	ease: number;
	repetitions: number;
	learningStep?: number;
	fsrsStability?: number;
	fsrsDifficulty?: number;
	fsrsState?: 'New' | 'Learning' | 'Review' | 'Relearning';
	fsrsElapsedDays?: number;
	fsrsScheduledDays?: number;
	fsrsLapses?: number;
	filePath?: string;
	senseIndex?: number;
	senseCount?: number;
}

export function vocabularyId(entry: Pick<DictionaryEntry, 'word' | 'language'>, senseIndex?: number) {
	const base = `${entry.language.toLocaleLowerCase()}:${entry.word.trim().toLocaleLowerCase()}`;
	return senseIndex && senseIndex > 0 ? `${base}:sense:${senseIndex}` : base;
}

export function normalizeVocabulary(value: unknown): VocabularyCard[] {
	if (!Array.isArray(value)) return [];
	const cards: VocabularyCard[] = [];
	const seen = new Set<string>();
	for (const item of value) {
		if (!item || typeof item !== 'object') continue;
		const card = item as Partial<VocabularyCard>;
		if (!card.entry || typeof card.entry.word !== 'string' || typeof card.entry.language !== 'string') continue;
		const senseIndex = Number.isInteger(card.senseIndex) && (card.senseIndex ?? 0) > 0 ? card.senseIndex : undefined;
		const id = vocabularyId(card.entry, senseIndex);
		if (seen.has(id)) continue;
		seen.add(id);
		cards.push({
			id,
			entry: card.entry,
			status: card.status === 'known' || card.status === 'review' || card.status === 'suspended' ? card.status : 'learning',
			deck: normalizeDeck(card.deck),
			addedAt: finiteNumber(card.addedAt, Date.now()),
			dueAt: finiteNumber(card.dueAt, Date.now()),
			...(typeof card.lastReviewedAt === 'number' ? { lastReviewedAt: card.lastReviewedAt } : {}),
			...(typeof card.firstReviewedAt === 'number' ? { firstReviewedAt: card.firstReviewedAt } : {}),
			...(typeof card.buriedUntil === 'number' && Number.isFinite(card.buriedUntil) ? { buriedUntil: card.buriedUntil } : {}),
			...(typeof card.filePath === 'string' ? { filePath: card.filePath } : {}),
			...(senseIndex ? { senseIndex } : {}),
			...(Number.isInteger(card.senseCount) && (card.senseCount ?? 0) > 1 ? { senseCount: card.senseCount } : {}),
			intervalDays: Math.max(0, finiteNumber(card.intervalDays, 0)),
			ease: Math.max(1.3, finiteNumber(card.ease, 2.5)),
			repetitions: Math.max(0, Math.floor(finiteNumber(card.repetitions, 0))),
			...(typeof card.learningStep === 'number' && Number.isInteger(card.learningStep) && card.learningStep >= 0
				? { learningStep: card.learningStep }
				: card.repetitions === 0 ? { learningStep: 0 } : {}),
			...(typeof card.fsrsStability === 'number' && Number.isFinite(card.fsrsStability) && card.fsrsStability > 0 ? { fsrsStability: card.fsrsStability } : {}),
			...(typeof card.fsrsDifficulty === 'number' && Number.isFinite(card.fsrsDifficulty) && card.fsrsDifficulty > 0 ? { fsrsDifficulty: card.fsrsDifficulty } : {}),
			...(card.fsrsState === 'New' || card.fsrsState === 'Learning' || card.fsrsState === 'Review' || card.fsrsState === 'Relearning' ? { fsrsState: card.fsrsState } : {}),
			...(typeof card.fsrsElapsedDays === 'number' && Number.isFinite(card.fsrsElapsedDays) ? { fsrsElapsedDays: Math.max(0, card.fsrsElapsedDays) } : {}),
			...(typeof card.fsrsScheduledDays === 'number' && Number.isFinite(card.fsrsScheduledDays) ? { fsrsScheduledDays: Math.max(0, card.fsrsScheduledDays) } : {}),
			...(typeof card.fsrsLapses === 'number' && Number.isInteger(card.fsrsLapses) ? { fsrsLapses: Math.max(0, card.fsrsLapses) } : {}),
		});
	}
	return cards;
}

/** Merge a synced Markdown card into local scheduling data without losing review history. */
export function mergeSyncedVocabularyCard(cards: VocabularyCard[], incoming: VocabularyCard, hasSyncedState = false): { cards: VocabularyCard[]; changed: boolean } {
	const index = cards.findIndex((card) => card.filePath === incoming.filePath && Boolean(incoming.filePath));
	const idIndex = cards.findIndex((card) => card.id === incoming.id);
	if (index < 0 && idIndex >= 0 && cards[idIndex]?.filePath && incoming.filePath && cards[idIndex]?.filePath !== incoming.filePath) return { cards, changed: false };
	const matchIndex = index >= 0 ? index : idIndex;
	if (matchIndex < 0) return { cards: [incoming, ...cards].slice(0, 1000), changed: true };
	const current = cards[matchIndex]!;
	const merged: VocabularyCard = {
		...current,
		...incoming,
		entry: {
			...current.entry,
			...incoming.entry,
			phonetics: incoming.entry.phonetics.length ? incoming.entry.phonetics : current.entry.phonetics,
			translations: incoming.entry.translations.length ? incoming.entry.translations : current.entry.translations,
			synonyms: incoming.entry.synonyms.length ? incoming.entry.synonyms : current.entry.synonyms,
			antonyms: incoming.entry.antonyms.length ? incoming.entry.antonyms : current.entry.antonyms,
			source: incoming.entry.source.id === 'synced-vocabulary-note' ? current.entry.source : incoming.entry.source,
		},
		status: hasSyncedState ? incoming.status : current.status,
		dueAt: hasSyncedState ? incoming.dueAt : current.dueAt,
		lastReviewedAt: hasSyncedState ? incoming.lastReviewedAt : current.lastReviewedAt,
		firstReviewedAt: hasSyncedState ? incoming.firstReviewedAt : current.firstReviewedAt,
		intervalDays: hasSyncedState ? incoming.intervalDays : current.intervalDays,
		ease: hasSyncedState ? incoming.ease : current.ease,
		repetitions: hasSyncedState ? incoming.repetitions : current.repetitions,
		learningStep: hasSyncedState ? incoming.learningStep : current.learningStep,
	};
	if (JSON.stringify(current) === JSON.stringify(merged)) return { cards, changed: false };
	const next = [...cards];
	next[matchIndex] = merged;
	return { cards: next, changed: true };
}

export function addVocabularyCard(cards: VocabularyCard[], entry: DictionaryEntry, status: VocabularyStatus = 'learning', now = Date.now(), deck = 'General'): VocabularyCard[] {
	const id = vocabularyId(entry);
	const existing = cards.find((card) => card.id === id);
	if (existing) return cards.map((card) => card.id === id ? { ...card, entry, status, deck: normalizeDeck(deck), ...(status === 'known' ? { dueAt: 0 } : {}) } : card);
	return [{ id, entry, status, deck: normalizeDeck(deck), addedAt: now, dueAt: status === 'known' ? 0 : now, intervalDays: 0, ease: 2.5, repetitions: 0 }, ...cards].slice(0, 1000);
}

export function addVocabularyCardsByMeaning(cards: VocabularyCard[], entry: DictionaryEntry, status: VocabularyStatus = 'learning', now = Date.now(), deck = 'General'): VocabularyCard[] {
	const senses = entry.meanings.flatMap((meaning) => meaning.definitions.map((definition) => ({ partOfSpeech: meaning.partOfSpeech, labels: meaning.labels, definition })));
	if (senses.length < 2) return addVocabularyCard(cards, { ...entry, translations: [] }, status, now, deck);
	const count = senses.length;
	let next = [...cards];
	senses.forEach((sense, index) => {
		const senseIndex = index + 1;
		const childEntry: DictionaryEntry = { ...entry, translations: [], meanings: [{ ...(sense.partOfSpeech ? { partOfSpeech: sense.partOfSpeech } : {}), ...(sense.labels ? { labels: sense.labels } : {}), definitions: [sense.definition] }] };
		const id = vocabularyId(entry, senseIndex);
		const existing = next.find((card) => card.id === id);
		if (existing) {
			next = next.map((card) => card.id === id ? { ...card, entry: childEntry, deck: normalizeDeck(deck), senseCount: count } : card);
		} else {
			next.unshift({ id, entry: childEntry, status, deck: normalizeDeck(deck), addedAt: now, dueAt: status === 'known' ? 0 : now, intervalDays: 0, ease: 2.5, repetitions: 0, senseIndex, senseCount: count });
		}
	});
	return next.slice(0, 1000);
}

export function setVocabularyStatus(card: VocabularyCard, status: VocabularyStatus): VocabularyCard {
	const next: VocabularyCard = { ...card, status, dueAt: status === 'known' ? 0 : Math.min(card.dueAt || Date.now(), Date.now()) };
	if (status !== 'suspended') delete next.buriedUntil;
	return next;
}

export function buryVocabularyCard(card: VocabularyCard, now = Date.now()): VocabularyCard {
	const tomorrow = new Date(now);
	tomorrow.setHours(24, 0, 0, 0);
	return { ...card, buriedUntil: tomorrow.getTime() };
}

export function suspendVocabularyCard(card: VocabularyCard): VocabularyCard {
	return { ...card, status: 'suspended' };
}

export function isCardBuried(card: VocabularyCard, now = Date.now()): boolean {
	return typeof card.buriedUntil === 'number' && card.buriedUntil > now;
}

function retentionIntervalModifier(retentionTarget = 0.9): number {
	const clamped = Math.min(0.98, Math.max(0.7, Number.isFinite(retentionTarget) ? retentionTarget : 0.9));
	// Classic SM-2 / Anki interval modifier: ln(target) / ln(0.9)
	return Math.max(0.35, Math.min(3.5, Math.log(clamped) / Math.log(0.9)));
}

function normalizeLearningSteps(steps?: number[]): number[] {
	const valid = (steps ?? []).filter((n) => typeof n === 'number' && Number.isFinite(n) && n >= 1).map((n) => Math.round(n));
	return valid.length ? valid : [1, 10];
}

export function reviewVocabularyCard(card: VocabularyCard, rating: ReviewRating, now = Date.now(), options?: VocabularySchedulingOptions): VocabularyCard {
	if (options?.algorithm === 'fsrs-5') return reviewWithFsrs(card, rating, now, options.retentionTarget);
	card = clearFsrsState(card);
	const firstReviewedAt = card.firstReviewedAt ?? (card.lastReviewedAt === undefined ? now : undefined);
	const steps = normalizeLearningSteps(options?.learningStepsMinutes);
	const modifier = retentionIntervalModifier(options?.retentionTarget);
	const inLearningSteps = card.repetitions === 0 && card.intervalDays === 0;
	const currentStep = card.learningStep ?? 0;
	const firstStepMinutes = steps[0] ?? 1;
	if (rating === 'again') {
		return { ...card, status: 'learning', dueAt: now + firstStepMinutes * 60_000, intervalDays: 0, repetitions: 0, learningStep: 0, lastReviewedAt: now, ...(firstReviewedAt === undefined ? {} : { firstReviewedAt }), ease: Math.max(1.3, card.ease - 0.2) };
	}
	if (inLearningSteps && rating === 'hard') {
		const hardMinutes = steps.length > 1 ? Math.round((steps[0]! + steps[1]!) / 2) : Math.round(firstStepMinutes * 1.5);
		return { ...card, status: 'learning', dueAt: now + Math.max(1, hardMinutes) * 60_000, intervalDays: 0, learningStep: currentStep, lastReviewedAt: now, ...(firstReviewedAt === undefined ? {} : { firstReviewedAt }), ease: Math.max(1.3, card.ease - 0.15) };
	}
	if (inLearningSteps && rating === 'good' && currentStep + 1 < steps.length) {
		const nextStep = currentStep + 1;
		return { ...card, status: 'learning', dueAt: now + steps[nextStep]! * 60_000, intervalDays: 0, learningStep: nextStep, lastReviewedAt: now, ...(firstReviewedAt === undefined ? {} : { firstReviewedAt }) };
	}
	const easeDelta = rating === 'easy' ? 0.15 : rating === 'hard' ? -0.15 : 0;
	const ease = Math.max(1.3, card.ease + easeDelta);
	const baseDays = card.repetitions === 0 ? (rating === 'easy' ? 4 : 1) : card.repetitions === 1 ? (rating === 'easy' ? 4 : 3) : card.intervalDays * ease * (rating === 'hard' ? 0.7 : rating === 'easy' ? 1.3 : 1);
	const intervalDays = Math.max(1, Math.round(baseDays * modifier));
	const reviewCard = { ...card };
	delete reviewCard.learningStep;
	delete reviewCard.buriedUntil;
	return { ...reviewCard, status: 'review', ease, intervalDays, repetitions: card.repetitions + 1, lastReviewedAt: now, ...(firstReviewedAt === undefined ? {} : { firstReviewedAt }), dueAt: now + intervalDays * 86_400_000 };
}

function clearFsrsState(card: VocabularyCard): VocabularyCard {
	if (card.fsrsState === undefined && card.fsrsStability === undefined && card.fsrsDifficulty === undefined) return card;
	const next = { ...card };
	delete next.fsrsStability;
	delete next.fsrsDifficulty;
	delete next.fsrsState;
	delete next.fsrsElapsedDays;
	delete next.fsrsScheduledDays;
	delete next.fsrsLapses;
	return next;
}

export function dueVocabularyCards(cards: VocabularyCard[], now = Date.now(), newCardLimit = 20) {
	const active = (card: VocabularyCard) => card.status !== 'known' && card.status !== 'suspended' && !isCardBuried(card, now);
	const due = cards.filter((card) => active(card) && card.dueAt <= now).sort((a, b) => a.dueAt - b.dueAt);
	const reviews = due.filter((card) => card.repetitions > 0 || Boolean(card.lastReviewedAt));
	const dayStart = new Date(now).setHours(0, 0, 0, 0);
	const introducedToday = cards.filter((card) => card.firstReviewedAt !== undefined && card.firstReviewedAt >= dayStart).length;
	const remainingNew = Math.max(0, newCardLimit - introducedToday);
	const newCards = due.filter((card) => card.repetitions === 0 && !card.lastReviewedAt).slice(0, remainingNew);
	return [...reviews, ...newCards];
}

export interface VocabularyQueueCounts { newCards: number; learningCards: number; reviewCards: number; }

export function vocabularyQueueCounts(cards: VocabularyCard[], now = Date.now(), newCardLimit = 20): VocabularyQueueCounts {
	const dayStart = new Date(now).setHours(0, 0, 0, 0);
	const tomorrow = dayStart + 86_400_000;
	const introducedToday = cards.filter((card) => card.firstReviewedAt !== undefined && card.firstReviewedAt >= dayStart).length;
	const remainingNewLimit = Math.max(0, newCardLimit - introducedToday);
	const active = (card: VocabularyCard) => card.status !== 'known' && card.status !== 'suspended' && !isCardBuried(card, now);
	const unintroduced = cards.filter((card) => active(card) && card.repetitions === 0 && card.lastReviewedAt === undefined && card.dueAt < tomorrow);
	const newCards = Math.min(unintroduced.length, remainingNewLimit);
	const learningCards = cards.filter((card) => active(card) && card.status === 'learning' && (card.firstReviewedAt !== undefined || card.lastReviewedAt !== undefined) && card.dueAt < tomorrow).length;
	const reviewCards = cards.filter((card) => active(card) && card.status === 'review' && card.dueAt < tomorrow).length;
	return { newCards, learningCards, reviewCards };
}

export function vocabularyRatingInterval(card: VocabularyCard, rating: ReviewRating, now = Date.now(), options?: VocabularySchedulingOptions) {
	if (options?.algorithm === 'fsrs-5') return fsrsRatingInterval(card, rating, now, options.retentionTarget);
	return Math.max(0, reviewVocabularyCard(card, rating, now, options).dueAt - now);
}

export function normalizeReviewLog(value: unknown): ReviewLogEntry[] {
	if (!Array.isArray(value)) return [];
	const cutoff = Date.now() - 90 * 86_400_000;
	return value
		.filter((item): item is ReviewLogEntry => Boolean(item) && typeof item === 'object'
			&& typeof (item as ReviewLogEntry).timestamp === 'number'
			&& Number.isFinite((item as ReviewLogEntry).timestamp)
			&& (item as ReviewLogEntry).timestamp >= cutoff
			&& typeof (item as ReviewLogEntry).deck === 'string'
			&& ['again', 'hard', 'good', 'easy'].includes((item as ReviewLogEntry).rating))
		.slice(-5000);
}

function localDayKey(timestamp: number): string {
	const d = new Date(timestamp);
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function computeVocabularyStats(cards: VocabularyCard[], reviewLog: ReviewLogEntry[] = [], now = Date.now()): VocabularyStudyStats {
	const todayKey = localDayKey(now);
	const reviewedDays = new Set(reviewLog.map((entry) => localDayKey(entry.timestamp)));
	const reviewedToday = reviewLog.filter((entry) => localDayKey(entry.timestamp) === todayKey).length;

	let streakDays = 0;
	const cursor = new Date(now);
	cursor.setHours(12, 0, 0, 0);
	if (!reviewedDays.has(todayKey)) cursor.setDate(cursor.getDate() - 1);
	while (reviewedDays.has(localDayKey(cursor.getTime()))) {
		streakDays++;
		cursor.setDate(cursor.getDate() - 1);
	}

	const dayStart = new Date(now).setHours(0, 0, 0, 0);
	const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
	const dueForecast: Array<{ label: string; count: number }> = [];
	for (let offset = 0; offset < 7; offset++) {
		const start = dayStart + offset * 86_400_000;
		const end = start + 86_400_000;
		const count = cards.filter((card) => card.status !== 'known' && card.status !== 'suspended' && (
			offset === 0 ? card.dueAt < end : card.dueAt >= start && card.dueAt < end
		)).length;
		const label = offset === 0 ? 'Today' : offset === 1 ? 'Tmrw' : dayNames[new Date(start).getDay()]!;
		dueForecast.push({ label, count });
	}

	const byDeck = new Map<string, { total: number; passed: number }>();
	for (const entry of reviewLog) {
		const deck = normalizeDeck(entry.deck);
		const current = byDeck.get(deck) ?? { total: 0, passed: 0 };
		current.total++;
		if (entry.rating !== 'again') current.passed++;
		byDeck.set(deck, current);
	}
	const deckRetention: DeckRetentionStats[] = [...byDeck.entries()]
		.map(([deck, stats]) => ({ deck, totalReviews: stats.total, passedReviews: stats.passed, retentionRate: stats.total ? Math.round((stats.passed / stats.total) * 100) : 0 }))
		.sort((a, b) => a.deck.localeCompare(b.deck));

	return {
		reviewedToday,
		streakDays,
		dueForecast,
		deckRetention,
		suspendedCount: cards.filter((card) => card.status === 'suspended').length,
		buriedCount: cards.filter((card) => isCardBuried(card, now)).length,
	};
}

export function compactVocabularyAnswer(card: VocabularyCard) {
	const definition = card.entry.meanings.flatMap((meaning) => meaning.definitions)[0];
	if (!definition) return '';
	return [definition.text, ...(definition.examples ?? []).map((example) => `**Example:** ${example}`)].filter(Boolean).join('\n\n');
}

export function formatVocabularyInterval(durationMs: number) {
	const minutes = Math.max(1, Math.round(durationMs / 60_000));
	if (minutes < 60) return `${minutes}m`;
	const hours = Math.round(minutes / 60);
	if (hours < 24) return `${hours}h`;
	const days = durationMs / 86_400_000;
	if (days < 30) return `${Math.max(1, Math.round(days))}d`;
	if (days < 365) return `${compactInterval(days / 30)}mo`;
	return `${compactInterval(days / 365)}y`;
}

export function exportVocabulary(cards: VocabularyCard[], format: 'json' | 'csv' | 'anki', options?: AnkiExportOptions) {
	if (format === 'json') return JSON.stringify(cards.map(exportRow), null, 2);
	const rows = cards.map((card) => [card.entry.word, card.entry.language, card.entry.translations.map((translation) => translation.word).join('; '), card.entry.meanings.flatMap((meaning) => meaning.definitions.map((definition) => definition.text)).join('; '), card.status, card.deck]);
	if (format === 'anki') {
		const rich = options?.richHtml === true;
		const audioMap = options?.audioByCardId ?? {};
		const useAnkiTts = options?.includeAnkiTts === true;
		const ankiRows = cards.flatMap((card) => {
			const sense = card.senseCount && card.senseCount > 1 ? ` (${card.senseIndex})` : '';
			const audioFile = audioMap[card.id];
			const soundTag = audioFile
				? ` [sound:${escapeField(audioFile)}]`
				: useAnkiTts
					? ` {{tts ${ankiTtsLocale(card.entry.language)}:Word}}`
					: '';
			if (rich) {
				const ipa = card.entry.phonetics.map((p) => p.text).filter(Boolean)[0];
				const frontHtml = `<div style="font-size:1.35em;font-weight:600">${escapeField(`${card.entry.word}${sense}`)} <span style="font-size:0.65em;opacity:0.65">[${escapeField(card.entry.language.toUpperCase())}]</span></div>${ipa ? `<div style="font-size:0.95em;opacity:0.75;margin-top:4px">${escapeField(ipa)}</div>` : ''}${soundTag}`;
				const backParts: string[] = [];
				for (const meaning of card.entry.meanings) {
					if (meaning.partOfSpeech) backParts.push(`<div style="font-style:italic;color:#4b91d1;margin-top:8px">${escapeField(meaning.partOfSpeech)}</div>`);
					for (const def of meaning.definitions) {
						if (def.text) backParts.push(`<div style="margin:4px 0">${escapeField(def.text)}</div>`);
						for (const ex of def.examples ?? []) {
							backParts.push(`<blockquote style="margin:4px 0 4px 10px;padding-left:8px;border-left:2px solid #888;opacity:0.85">${escapeField(ex)}</blockquote>`);
						}
					}
				}
				if (card.entry.translations.length) {
					backParts.push(`<div style="margin-top:8px;font-size:0.9em;opacity:0.85"><strong>Translations:</strong> ${card.entry.translations.map((t) => escapeField(t.word)).join(', ')}</div>`);
				}
				return [[frontHtml, backParts.join(''), card.deck]];
			}
			const definitions = card.entry.meanings.flatMap((meaning) => meaning.definitions.map((definition) => definition.text)).filter(Boolean);
			const word = `${card.entry.word}${sense} [${card.entry.language.toUpperCase()}]`;
			return [[`${escapeField(word)}${soundTag}`, [...definitions, ...card.entry.meanings.flatMap((meaning) => meaning.definitions.flatMap((definition) => definition.examples ?? []))].filter(Boolean).map(escapeField).join('<br><br>'), card.deck]];
		});
		return ['#separator:Tab', '#html:true', '#columns:Word\tAnswer\tDeck', '#deck column:3', ...ankiRows.map((row) => `${row[0] ?? ''}\t${row[1] ?? ''}\t${escapeField(row[2] ?? '')}`)].join('\n');
	}
	return [['word', 'language', 'translation', 'definition', 'status', 'deck'], ...rows].map((row) => row.map((field) => `"${field.replace(/"/g, '""')}"`).join(',')).join('\r\n');
}

function exportRow(card: VocabularyCard) {
	return { word: card.entry.word, language: card.entry.language, translations: card.entry.translations, definitions: card.entry.meanings.flatMap((meaning) => meaning.definitions.map((definition) => definition.text)), status: card.status, deck: card.deck, addedAt: card.addedAt, dueAt: card.dueAt, intervalDays: card.intervalDays, repetitions: card.repetitions, ...(card.firstReviewedAt === undefined ? {} : { firstReviewedAt: card.firstReviewedAt }) };
}

function escapeField(value: string) { return value.replace(/[\t\r\n]/g, ' ').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
function finiteNumber(value: unknown, fallback: number) { return typeof value === 'number' && Number.isFinite(value) ? value : fallback; }
function compactInterval(value: number) { return Number(value.toFixed(1)).toString(); }
function normalizeDeck(value: unknown) {
	if (typeof value !== 'string' || !value.trim()) return 'General';
	const parts = value.trim().split('/').map((part) => part.trim()).filter((part) => part && part !== '.' && part !== '..' && !/[\\:*?"<>|]/u.test(part));
	return parts.join('/') || 'General';
}
