import obsidianmd from 'eslint-plugin-obsidianmd';
import globals from 'globals';
import { globalIgnores, defineConfig } from 'eslint/config';

export default defineConfig(
	globalIgnores([
		'node_modules',
		'dist',
		'esbuild.config.mjs',
		'version-bump.mjs',
		'scripts/**/*.mjs',
		'versions.json',
		'main.js',
		'package.json',
		'package-lock.json',
		'tsconfig.json',
	]),
	{
		languageOptions: {
			globals: {
				...globals.browser,
			},
			parserOptions: {
				projectService: {
					allowDefaultProject: ['eslint.config.mts', 'manifest.json'],
				},
				tsconfigRootDir: import.meta.dirname,
				extraFileExtensions: ['.json'],
			},
		},
	},
	...obsidianmd.configs.recommended,
	{
		files: ['src/main.ts'],
		rules: {
			'obsidianmd/commands/no-default-hotkeys': 'off',
		 },
	},
	{
		rules: {
			'obsidianmd/ui/sentence-case': ['warn', {
				enforceCamelCaseLower: true,
				brands: ['Anki', 'FSRS-5', 'Mynary', 'MTranServer', 'Obsidian', 'Supertonic', 'Wiktionary', 'Hugging Face', 'Markdown'],
				acronyms: ['CSV', 'FSRS', 'HTML', 'HTTP', 'IPA', 'JSON', 'SHA-256', 'SM-2', 'TTS', 'TTL', 'URL'],
				ignoreWords: ['English', 'Vietnamese'],
			}],
		},
	},
	{
		files: ['tests/**/*.ts'],
		rules: {
			'obsidianmd/no-nodejs-modules': 'off',
			'obsidianmd/prefer-window-timers': 'off',
		},
	},
);
