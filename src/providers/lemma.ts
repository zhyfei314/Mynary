/**
 * Generates candidate base forms (lemmas) for inflected words so offline
 * dictionary packs can match forms like "running" -> "run" or "studies" -> "study"
 * when an exact headword is not indexed.
 */

const IRREGULAR_LEMMAS: Readonly<Record<string, readonly string[]>> = {
	am: ['be'], are: ['be'], is: ['be'], was: ['be'], were: ['be'], been: ['be'], being: ['be'],
	had: ['have'], has: ['have'], having: ['have'],
	did: ['do'], done: ['do'], does: ['do'], doing: ['do'],
	went: ['go'], gone: ['go'], goes: ['go'], going: ['go'],
	better: ['good', 'well'], best: ['good', 'well'],
	worse: ['bad'], worst: ['bad'],
	mice: ['mouse'], geese: ['goose'], teeth: ['tooth'], feet: ['foot'],
	men: ['man'], women: ['woman'], children: ['child'], people: ['person'],
	said: ['say'], made: ['make'], took: ['take'], taken: ['take'],
	came: ['come'], seen: ['see'], saw: ['see'], gave: ['give'], given: ['give'],
	knew: ['know'], known: ['know'], thought: ['think'], found: ['find'],
	told: ['tell'], felt: ['feel'], left: ['leave'], brought: ['bring'],
	began: ['begin'], begun: ['begin'], kept: ['keep'], held: ['hold'],
	wrote: ['write'], written: ['write'], stood: ['stand'], heard: ['hear'],
	met: ['meet'], ran: ['run'], paid: ['pay'], sat: ['sit'],
	spoke: ['speak'], spoken: ['speak'], grew: ['grow'], grown: ['grow'],
	won: ['win'], taught: ['teach'], bought: ['buy'], caught: ['catch'],
	fought: ['fight'], built: ['build'], spent: ['spend'], sent: ['send'],
	fell: ['fall'], fallen: ['fall'], chose: ['choose'], chosen: ['choose'],
	broke: ['break'], broken: ['break'], drove: ['drive'], driven: ['drive'],
	ate: ['eat'], eaten: ['eat'], drank: ['drink'], drunk: ['drink'],
	sang: ['sing'], sung: ['sing'], swam: ['swim'], swum: ['swim'],
	flew: ['fly'], flown: ['fly'], threw: ['throw'], thrown: ['throw'],
	wore: ['wear'], worn: ['wear'], slept: ['sleep'], read: ['read'],
};

function isConsonant(ch: string | undefined): boolean {
	return Boolean(ch && /^[bcdfghjklmnpqrstvwxyz]$/u.test(ch));
}

function addCandidate(out: string[], seen: Set<string>, word: string, original: string) {
	if (word.length < 2 || word === original || seen.has(word)) return;
	seen.add(word);
	out.push(word);
}

export function generateLemmaCandidates(normalizedWord: string, language = 'en'): string[] {
	const word = normalizedWord.trim().toLowerCase();
	if (word.length < 3 || /\s/u.test(word)) return [];

	const out: string[] = [];
	const seen = new Set<string>();

	if (language === 'en') {
		const irregular = IRREGULAR_LEMMAS[word];
		if (irregular) {
			for (const base of irregular) addCandidate(out, seen, base, word);
		}

		// Plurals / 3rd person singular
		if (word.endsWith('ies') && word.length > 4) {
			addCandidate(out, seen, `${word.slice(0, -3)}y`, word);
		}
		if (word.endsWith('ves') && word.length > 4) {
			addCandidate(out, seen, `${word.slice(0, -3)}f`, word);
			addCandidate(out, seen, `${word.slice(0, -3)}fe`, word);
		}
		if (word.endsWith('es') && word.length > 3) {
			addCandidate(out, seen, word.slice(0, -2), word);
			addCandidate(out, seen, word.slice(0, -1), word);
		} else if (word.endsWith('s') && !word.endsWith('ss') && word.length > 3) {
			addCandidate(out, seen, word.slice(0, -1), word);
		}

		// -ing forms: running -> run, making -> make, dying -> die, studying -> study
		if (word.endsWith('ing') && word.length > 4) {
			const stem = word.slice(0, -3);
			addCandidate(out, seen, stem, word);
			addCandidate(out, seen, `${stem}e`, word);
			if (stem.length >= 2 && stem[stem.length - 1] === stem[stem.length - 2] && isConsonant(stem[stem.length - 1])) {
				addCandidate(out, seen, stem.slice(0, -1), word);
			}
			if (stem.endsWith('y') && stem.length === 2) {
				addCandidate(out, seen, `${stem.slice(0, -1)}ie`, word);
			}
		}

		// -ed forms: stopped -> stop, liked -> like, studied -> study
		if (word.endsWith('ied') && word.length > 4) {
			addCandidate(out, seen, `${word.slice(0, -3)}y`, word);
		}
		if (word.endsWith('ed') && word.length > 3) {
			const stem = word.slice(0, -2);
			addCandidate(out, seen, stem, word);
			addCandidate(out, seen, `${stem}e`, word);
			if (stem.length >= 2 && stem[stem.length - 1] === stem[stem.length - 2] && isConsonant(stem[stem.length - 1])) {
				addCandidate(out, seen, stem.slice(0, -1), word);
			}
		}

		// Comparatives / superlatives: bigger -> big, happiest -> happy, nicer -> nice
		if (word.endsWith('ier') && word.length > 4) {
			addCandidate(out, seen, `${word.slice(0, -3)}y`, word);
		} else if (word.endsWith('er') && word.length > 4) {
			const stem = word.slice(0, -2);
			addCandidate(out, seen, stem, word);
			addCandidate(out, seen, `${stem}e`, word);
			if (stem.length >= 2 && stem[stem.length - 1] === stem[stem.length - 2] && isConsonant(stem[stem.length - 1])) {
				addCandidate(out, seen, stem.slice(0, -1), word);
			}
		}
		if (word.endsWith('iest') && word.length > 5) {
			addCandidate(out, seen, `${word.slice(0, -4)}y`, word);
		} else if (word.endsWith('est') && word.length > 4) {
			const stem = word.slice(0, -3);
			addCandidate(out, seen, stem, word);
			addCandidate(out, seen, `${stem}e`, word);
			if (stem.length >= 2 && stem[stem.length - 1] === stem[stem.length - 2] && isConsonant(stem[stem.length - 1])) {
				addCandidate(out, seen, stem.slice(0, -1), word);
			}
		}

		// Adverbs: happily -> happy, quickly -> quick
		if (word.endsWith('ily') && word.length > 4) {
			addCandidate(out, seen, `${word.slice(0, -3)}y`, word);
		} else if (word.endsWith('ly') && word.length > 4) {
			addCandidate(out, seen, word.slice(0, -2), word);
			addCandidate(out, seen, `${word.slice(0, -2)}e`, word);
		}

		// Common noun/adjective suffixes
		if (word.endsWith('ness') && word.length > 5) {
			addCandidate(out, seen, word.slice(0, -4), word);
			if (word.endsWith('iness')) addCandidate(out, seen, `${word.slice(0, -5)}y`, word);
		}
		if (word.endsWith('ment') && word.length > 6) {
			addCandidate(out, seen, word.slice(0, -4), word);
		}
	} else {
		// Light generic fallback for non-English Latin-script inflections
		if (word.endsWith('es') && word.length > 4) addCandidate(out, seen, word.slice(0, -2), word);
		if (word.endsWith('s') && word.length > 3) addCandidate(out, seen, word.slice(0, -1), word);
	}

	return out;
}
