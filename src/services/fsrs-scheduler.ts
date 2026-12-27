import { createEmptyCard, fsrs, Rating, State, type Card, type Grade } from 'ts-fsrs';
import type { VocabularyCard } from './vocabulary';

export type FsrsRating = 'again' | 'hard' | 'good' | 'easy';

const RATING: Record<FsrsRating, Grade> = {
	again: Rating.Again,
	hard: Rating.Hard,
	good: Rating.Good,
	easy: Rating.Easy,
};

export function reviewWithFsrs(card: VocabularyCard, rating: FsrsRating, now: number, desiredRetention = 0.9): VocabularyCard {
	const scheduler = fsrs({ request_retention: clampRetention(desiredRetention), enable_fuzz: false, enable_short_term: true });
	const result = scheduler.next(toFsrsCard(card, now), new Date(now), RATING[rating]).card;
	const next: VocabularyCard = {
		...card,
		status: result.state === State.Review ? 'review' : 'learning',
		dueAt: result.due.getTime(),
		intervalDays: Math.max(0, result.scheduled_days),
		repetitions: result.reps,
		fsrsStability: result.stability,
		fsrsDifficulty: result.difficulty,
		fsrsState: State[result.state] as VocabularyCard['fsrsState'],
		fsrsElapsedDays: result.elapsed_days,
		fsrsScheduledDays: result.scheduled_days,
		fsrsLapses: result.lapses,
		lastReviewedAt: now,
		...(card.firstReviewedAt === undefined ? { firstReviewedAt: now } : {}),
	};
	delete next.learningStep;
	delete next.buriedUntil;
	return next;
}

export function fsrsRatingInterval(card: VocabularyCard, rating: FsrsRating, now: number, desiredRetention = 0.9): number {
	return Math.max(0, reviewWithFsrs(card, rating, now, desiredRetention).dueAt - now);
}

function toFsrsCard(card: VocabularyCard, now: number): Card {
	if (!card.fsrsState || card.fsrsStability === undefined || card.fsrsDifficulty === undefined) {
		return createEmptyCard(new Date(now));
	}
	const state = card.fsrsState === 'Learning' ? State.Learning
		: card.fsrsState === 'Review' ? State.Review
			: card.fsrsState === 'Relearning' ? State.Relearning : State.New;
	return {
		due: new Date(card.dueAt),
		stability: card.fsrsStability,
		difficulty: card.fsrsDifficulty,
		elapsed_days: card.fsrsElapsedDays ?? 0,
		scheduled_days: card.fsrsScheduledDays ?? 0,
		reps: card.repetitions,
		lapses: card.fsrsLapses ?? 0,
		state,
		...(card.lastReviewedAt === undefined ? {} : { last_review: new Date(card.lastReviewedAt) }),
	};
}

function clampRetention(value: number): number {
	return Math.min(0.98, Math.max(0.7, Number.isFinite(value) ? value : 0.9));
}
