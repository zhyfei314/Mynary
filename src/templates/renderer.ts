import { DictionaryEntry } from '../types';

export interface TemplateContext {
	targetLanguage?: string;
	contextSentence?: string;
	sourceNote?: string;
}

export function renderTemplate(entry: DictionaryEntry, template: string, context: TemplateContext = {}): string {
	const definitions = entry.meanings.flatMap((meaning) => meaning.definitions.map(renderDefinitionMarkdown));
	const examples = entry.meanings.flatMap((meaning) => meaning.definitions.flatMap((definition) => definition.examples));
	const meaningsMarkdown = entry.meanings.map((meaning) => {
		const label = [[meaning.partOfSpeech, ...(meaning.labels ?? [])].filter(Boolean).join(' · '), meaning.etymology].filter(Boolean).join(' — ');
		const heading = label ? `### ${label}\n` : '';
		return `${heading}${meaning.definitions.map((definition) => `- ${renderDefinitionMarkdown(definition)}`).join('\n')}`;
	}).join('\n\n');
	const values: Record<string, string> = {
		word: entry.word,
		language: entry.language,
		sourceLanguage: entry.language,
		targetLanguage: context.targetLanguage ?? entry.translations[0]?.languageCode ?? entry.translations[0]?.language ?? '',
		audio: entry.phonetics.flatMap((phonetic) => phonetic.audio ?? []).map((audio) => audio.url)[0] ?? '',
		IPA: entry.phonetics.map((phonetic) => phonetic.text).join(', '),
		partOfSpeech: entry.meanings.map((meaning) => meaning.partOfSpeech).filter(Boolean).join(', '),
		definition: definitions[0] ?? '',
		definitions: definitions.join('\n'),
		example: examples[0] ?? '',
		examples: examples.join('\n'),
		context: context.contextSentence ?? '',
		sourceNote: context.sourceNote ?? '',
		translation: entry.translations.map((translation) => translation.word).join(', '),
		translations: entry.translations.map((translation) => `${translation.languageName ?? translation.languageCode ?? translation.language ?? ''}: ${translation.word}`).join('\n'),
		synonyms: entry.synonyms.join(', '),
		antonyms: entry.antonyms.join(', '),
		etymology: entry.etymology ?? '',
		source: entry.source.name,
		sourceUrl: entry.source.url,
		lookupDate: new Date(entry.fetchedAt).toISOString().slice(0, 10),
		definitionsMarkdown: entry.meanings.flatMap((meaning) => meaning.definitions.map((definition) => `- ${renderDefinitionMarkdown(definition)}`)).join('\n'),
		meaningsMarkdown,
		examplesMarkdown: examples.map((example) => `- ${example}`).join('\n'),
		translationsMarkdown: renderTranslationsMarkdown(entry.translations),
	};
	const aliases: Record<string, string> = {
		title: 'word',
		ipa: 'IPA',
		part_of_speech: 'partOfSpeech',
		source_url: 'sourceUrl',
		lookup_date: 'lookupDate',
		source_language: 'sourceLanguage',
		target_language: 'targetLanguage',
		source_note: 'sourceNote',
		definitions_markdown: 'definitionsMarkdown',
		examples_markdown: 'examplesMarkdown',
		translations_markdown: 'translationsMarkdown',
		meanings_markdown: 'meaningsMarkdown',
	};
	const lookup = new Map(Object.entries(values).map(([key, value]) => [key.toLocaleLowerCase(), value]));
	const resolve = (key: string) => lookup.get((aliases[key.toLocaleLowerCase()] ?? key).toLocaleLowerCase()) ?? '';

	const withLoops = renderLoopBlocks(template, entry, examples, definitions);
	const withConditionals = renderConditionalBlocks(withLoops, (key) => Boolean(resolve(key).trim()));
	return withConditionals.replace(/\{\{\s*([\w]+)\s*\}\}/g, (_match, key: string) => resolve(key));
}

function renderLoopBlocks(
	template: string,
	entry: DictionaryEntry,
	examples: string[],
	definitions: string[],
): string {
	return template.replace(/\{\{\s*#each\s+([\w]+)\s*\}\}([\s\S]*?)\{\{\s*\/each\s*\}\}/gi, (_match, rawName: string, body: string) => {
		const name = rawName.toLocaleLowerCase();
		if (name === 'examples') {
			return examples.map((item, i) => interpolateItem(body, { item, index: String(i + 1) })).join('');
		}
		if (name === 'definitions') {
			return definitions.map((item, i) => interpolateItem(body, { item, index: String(i + 1) })).join('');
		}
		if (name === 'synonyms') {
			return entry.synonyms.map((item, i) => interpolateItem(body, { item, index: String(i + 1) })).join('');
		}
		if (name === 'antonyms') {
			return entry.antonyms.map((item, i) => interpolateItem(body, { item, index: String(i + 1) })).join('');
		}
		if (name === 'phonetics') {
			return entry.phonetics.map((p, i) => interpolateItem(body, { item: p.text, text: p.text, type: p.type ?? '', index: String(i + 1) })).join('');
		}
		if (name === 'translations') {
			return entry.translations.map((t, i) => {
				const lang = t.languageName ?? t.languageCode ?? t.language ?? '';
				return interpolateItem(body, { item: lang ? `${lang}: ${t.word}` : t.word, word: t.word, language: lang, sense: t.sense ?? '', index: String(i + 1) });
			}).join('');
		}
		if (name === 'meanings') {
			return entry.meanings.map((m, i) => {
				const defs = m.definitions.map((d) => renderDefinitionMarkdown(d)).join('\n');
				return interpolateItem(body, { item: defs, partOfSpeech: m.partOfSpeech ?? '', definitions: defs, index: String(i + 1) });
			}).join('');
		}
		return '';
	});
}

function interpolateItem(body: string, fields: Record<string, string>): string {
	const map = new Map(Object.entries(fields).map(([k, v]) => [k.toLocaleLowerCase(), v]));
	return body.replace(/\{\{\s*([\w]+)\s*\}\}/g, (_m, key: string) => map.get(key.toLocaleLowerCase()) ?? '');
}

function renderDefinitionMarkdown(definition: DictionaryEntry['meanings'][number]['definitions'][number]) {
	let output = definition.text;
	for (const link of definition.links ?? []) {
		const escaped = link.text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
		output = output.replace(new RegExp(`\\b${escaped}\\b`), link.target === link.text ? `[[${link.target}]]` : `[[${link.target}|${link.text}]]`);
	}
	if (definition.subDefinitions?.length) output += `\n${definition.subDefinitions.map((item) => `  - ${item}`).join('\n')}`;
	return output;
}

function renderTranslationsMarkdown(translations: DictionaryEntry['translations']): string {
	const groups = new Map<string, string[]>();

	for (const translation of translations) {
		const sense = translation.sense?.trim() ?? '';
		const language = translation.languageName ?? translation.languageCode ?? translation.language ?? 'Unknown';
		const items = groups.get(sense) ?? [];
		items.push(`${language}: ${translation.word}`);
		groups.set(sense, items);
	}

	if (groups.size === 1 && groups.has('')) {
		return (groups.get('') ?? []).map((item) => `- ${item}`).join('\n');
	}

	return [...groups.entries()].map(([sense, items]) => {
		if (!sense) return items.map((item) => `- ${item}`).join('\n');
		return [`- **${sense}**`, ...items.map((item) => `  - ${item}`)].join('\n');
	}).join('\n\n');
}

function renderConditionalBlocks(template: string, isTruthy: (key: string) => boolean): string {
	return parseConditionalBlock(template, 0, false, isTruthy).text;
}

function parseConditionalBlock(template: string, position: number, stopAtClose: boolean, isTruthy: (key: string) => boolean): { text: string; index: number; falseText?: string } {
	const tokens = /\{\{\s*(#if|else|\/if)\s*([\w]+)?\s*\}\}/gi;
	tokens.lastIndex = position;
	let trueBranch = '';
	let falseBranch = '';
	let inElse = false;
	let cursor = position;
	let match: RegExpExecArray | null;
	const append = (chunk: string) => {
		if (inElse) falseBranch += chunk;
		else trueBranch += chunk;
	};
	while ((match = tokens.exec(template))) {
		append(template.slice(cursor, match.index));
		const type = (match[1] ?? '').toLocaleLowerCase();
		if (type === 'else') {
			if (!stopAtClose || inElse) {
				append(match[0]);
				cursor = tokens.lastIndex;
				continue;
			}
			inElse = true;
			cursor = tokens.lastIndex;
			continue;
		}
		if (type === '/if') {
			if (!stopAtClose) {
				append(match[0]);
				cursor = tokens.lastIndex;
				continue;
			}
			return { text: trueBranch, index: tokens.lastIndex, ...(inElse ? { falseText: falseBranch } : {}) };
		}
		const nested = parseConditionalBlock(template, tokens.lastIndex, true, isTruthy);
		if (nested.index === template.length && !template.slice(tokens.lastIndex).match(/\{\{\s*\/if\s*\}\}/i)) {
			append(match[0] + template.slice(tokens.lastIndex));
			return { text: trueBranch, index: template.length };
		}
		append(isTruthy(match[2] ?? '') ? nested.text : (nested.falseText ?? ''));
		cursor = nested.index;
		tokens.lastIndex = nested.index;
	}
	append(template.slice(cursor));
	return { text: trueBranch, index: template.length };
}
