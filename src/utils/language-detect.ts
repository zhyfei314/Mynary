/**
 * Lightweight, offline script & diacritic language detector for TTS and lookup hints.
 * Helps when a user looks up a foreign word inside another language's Wiktionary
 * (for example looking up "campaign" in Vietnamese Wiktionary).
 */

const VIETNAMESE_CHARS = /[ăâđêôơưĂÂĐÊÔƠƯàáạảãầấậẩẫằắặẳẵèéẹẻẽềếệểễìíịỉĩòóọỏõồốộổỗờớợởỡùúụủũừứựửữỳýỵỷỹ]/u;

export function detectTextLanguage(text: string, fallbackLanguage = 'en'): string {
	const sample = text.trim();
	if (!sample) return fallbackLanguage;

	// Script-based detection (high confidence)
	if (/[\uAC00-\uD7AF\u1100-\u11FF\u3130-\u318F]/u.test(sample)) return 'ko';
	if (/[\u3040-\u309F\u30A0-\u30FF]/u.test(sample)) return 'ja';
	if (/[\u4E00-\u9FFF]/u.test(sample)) return 'zh';
	if (/[\u0400-\u04FF]/u.test(sample)) return 'ru';
	if (/[\u0600-\u06FF]/u.test(sample)) return 'ar';
	if (/[\u0590-\u05FF]/u.test(sample)) return 'he';
	if (/[\u0E00-\u0E7F]/u.test(sample)) return 'th';
	if (/[\u0370-\u03FF]/u.test(sample)) return 'el';
	if (/[\u0900-\u097F]/u.test(sample)) return 'hi';

	// Vietnamese-specific diacritics
	if (VIETNAMESE_CHARS.test(sample)) return 'vi';

	// Distinct European characters
	if (/[ß]/u.test(sample)) return 'de';
	if (/[ñ¿¡]/u.test(sample)) return 'es';
	if (/[çœ]/u.test(sample)) return 'fr';

	// Pure ASCII Latin word looked up inside a non-Latin dictionary or Vietnamese dictionary
	// (e.g. "campaign" inside Vietnamese Wiktionary) -> English is a much better speech default.
	const normalizedFallback = fallbackLanguage.trim().toLowerCase();
	const nonAsciiDefault = new Set(['vi', 'ja', 'ko', 'zh', 'ru', 'ar', 'he', 'th', 'el', 'hi', 'uk', 'bg']);
	if (/^[a-zA-Z][a-zA-Z\s'-]*$/u.test(sample) && nonAsciiDefault.has(normalizedFallback)) {
		return 'en';
	}

	return fallbackLanguage;
}

/**
 * Resolves the best language code for speaking a word aloud.
 * Returns both the resolved code and whether it differed from the entry language.
 */
export function resolveSpeechLanguage(word: string, entryLanguage: string): { language: string; detected: boolean } {
	const base = (entryLanguage || 'en').trim().toLowerCase();
	const detected = detectTextLanguage(word, base).toLowerCase();
	return { language: detected, detected: detected !== base };
}
