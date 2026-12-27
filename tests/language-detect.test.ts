import { describe, expect, it } from 'vitest';
import { detectTextLanguage, resolveSpeechLanguage } from '../src/utils/language-detect';

describe('language detection for TTS and lookup', () => {
	it('detects English words looked up in Vietnamese Wiktionary', () => {
		expect(detectTextLanguage('campaign', 'vi')).toBe('en');
		expect(resolveSpeechLanguage('campaign', 'vi')).toEqual({ language: 'en', detected: true });
	});

	it('preserves Vietnamese words with diacritics', () => {
		expect(detectTextLanguage('chiến dịch', 'vi')).toBe('vi');
		expect(resolveSpeechLanguage('chiến dịch', 'en')).toEqual({ language: 'vi', detected: true });
	});

	it('detects non-Latin scripts accurately', () => {
		expect(detectTextLanguage('こんにちは', 'en')).toBe('ja');
		expect(detectTextLanguage('안녕하세요', 'en')).toBe('ko');
		expect(detectTextLanguage('你好', 'en')).toBe('zh');
		expect(detectTextLanguage('привет', 'en')).toBe('ru');
		expect(detectTextLanguage('مرحبا', 'en')).toBe('ar');
	});
});
