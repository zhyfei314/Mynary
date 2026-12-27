import { App, Modal, Notice, Setting } from 'obsidian';
import type { DictionaryPackManifest } from '../types';
import { isRecord } from '../settings';
import type MynaryPlugin from '../main';

export interface CatalogPackOption {
	id: string;
	kind: 'core' | 'bilingual';
	language: string;
	targetLanguage?: string;
	name: string;
	entryCount: number;
	sizeBytes?: number;
	version: string;
	manifestUrl: string;
	indexSha256?: string;
	entriesSha256?: string;
}

export interface DictionaryPackCatalog {
	format: 'mynary-pack-catalog-v1';
	generatedAt: string;
	source: string;
	packs: CatalogPackOption[];
}

export function formatBytes(bytes: number) {
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
	return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function isCatalogPackOption(value: unknown): value is CatalogPackOption {
	if (!isRecord(value)) return false;
	const hasTarget = typeof value.targetLanguage === 'string' && /^[a-z]{2,3}$/u.test(value.targetLanguage) && value.targetLanguage !== value.language;
	return typeof value.id === 'string' && /^[a-z0-9][a-z0-9._-]*$/u.test(value.id)
		&& (value.kind === 'core' || value.kind === 'bilingual')
		&& typeof value.language === 'string' && /^[a-z]{2,3}$/u.test(value.language)
		&& (value.kind === 'core' ? value.targetLanguage === undefined : hasTarget)
		&& typeof value.name === 'string' && Number.isSafeInteger(value.entryCount) && (value.entryCount as number) > 0
		&& typeof value.version === 'string' && typeof value.manifestUrl === 'string' && /^https?:\/\//iu.test(value.manifestUrl)
		&& (value.sizeBytes === undefined || (typeof value.sizeBytes === 'number' && Number.isFinite(value.sizeBytes) && value.sizeBytes >= 0))
		&& (value.indexSha256 === undefined || (typeof value.indexSha256 === 'string' && /^[a-f\d]{64}$/iu.test(value.indexSha256)))
		&& (value.entriesSha256 === undefined || (typeof value.entriesSha256 === 'string' && /^[a-f\d]{64}$/iu.test(value.entriesSha256)));
}

export function isPackUpdateAvailable(installed: Partial<DictionaryPackManifest>, latest: CatalogPackOption) {
	return latest.version !== installed.version
		|| Boolean(latest.indexSha256 && latest.indexSha256 !== installed.indexSha256)
		|| Boolean(latest.entriesSha256 && latest.entriesSha256 !== (installed.entriesSha256 ?? installed.sha256));
}

export function formatPackUpdateDiff(installed: Partial<DictionaryPackManifest>, latest: CatalogPackOption): string {
	const parts: string[] = [];
	if (installed.version && latest.version && installed.version !== latest.version) {
		parts.push(`${installed.version} → ${latest.version}`);
	}
	if (typeof installed.entryCount === 'number' && Number.isFinite(installed.entryCount)) {
		const diff = latest.entryCount - installed.entryCount;
		if (diff !== 0) parts.push(`${diff > 0 ? '+' : ''}${diff.toLocaleString()} entries`);
	}
	return parts.length ? `Update available (${parts.join(', ')})` : 'Update available';
}

export class DictionaryPackUrlModal extends Modal {
	private input?: HTMLInputElement;

	constructor(app: App, private resolveUrl: (url?: string) => void) { super(app); }

	onOpen() {
		this.modalEl.addClass('mynary-pack-modal');
		this.titleEl.setText('Install offline dictionary pack');
		this.contentEl.createEl('p', { text: 'Enter a URL to the pack manifest.json.' });
		this.input = this.contentEl.createEl('input', { type: 'url', placeholder: 'https://example.com/manifest.json' });
		this.input.addClass('mynary-pack-url-input');
		const actions = this.contentEl.createDiv('mynary-modal-actions');
		const cancel = actions.createEl('button', { text: 'Cancel' });
		cancel.addEventListener('click', () => { this.resolveUrl(); this.close(); });
		const install = actions.createEl('button', { text: 'Install', cls: 'mod-cta' });
		install.addEventListener('click', () => this.submit());
		this.input.addEventListener('keydown', (event) => { if (event.key === 'Enter') this.submit(); });
		window.setTimeout(() => this.input?.focus(), 0);
	}

	onClose() {
		this.resolveUrl = () => undefined;
		this.contentEl.empty();
	}

	private submit() {
		const value = this.input?.value.trim();
		if (!value) return;
		try { new URL(value); } catch { new Notice('Enter a valid manifest URL.'); return; }
		const resolve = this.resolveUrl;
		this.resolveUrl = () => undefined;
		resolve(value);
		this.close();
	}
}

export class DictionaryPackCatalogModal extends Modal {
	constructor(
		app: App,
		private readonly catalog: DictionaryPackCatalog,
		private readonly installed: Array<DictionaryPackManifest & { storagePath: string }>,
		private readonly install: (url: string) => Promise<void>,
	) {
		super(app);
	}

	onOpen() {
		this.modalEl.addClass('mynary-pack-modal');
		this.titleEl.setText('Browse dictionary packs');
		this.contentEl.createEl('p', { text: `Catalog updated ${this.catalog.generatedAt || 'date unknown'}. Packs are downloaded from Hugging Face and verified with SHA-256.` });
		const filters = this.contentEl.createDiv('mynary-pack-filters');
		const search = filters.createEl('input', { type: 'search', placeholder: 'Search languages or pack names' });
		search.setAttribute('aria-label', 'Search dictionary packs');
		const sourceFilter = filters.createEl('select');
		sourceFilter.setAttribute('aria-label', 'Filter source language');
		sourceFilter.createEl('option', { value: '', text: 'All source languages' });
		for (const code of [...new Set(this.catalog.packs.map((pack) => pack.language))].sort()) sourceFilter.createEl('option', { value: code, text: code.toUpperCase() });
		const targetFilter = filters.createEl('select');
		targetFilter.setAttribute('aria-label', 'Filter target language');
		targetFilter.createEl('option', { value: '', text: 'All targets' });
		for (const code of [...new Set(this.catalog.packs.map((pack) => pack.targetLanguage ?? '(core)'))].sort()) targetFilter.createEl('option', { value: code, text: code === '(core)' ? 'Core packs' : code.toUpperCase() });
		const select = this.contentEl.createEl('select');
		select.setAttribute('aria-label', 'Available dictionary packs');
		const status = this.contentEl.createDiv({ cls: 'mynary-pack-catalog-status' });
		const renderOptions = () => {
			select.empty();
			const query = search.value.trim().toLocaleLowerCase();
			const packs = this.catalog.packs.filter((pack) => {
				const text = `${pack.id} ${pack.name} ${pack.language} ${pack.targetLanguage ?? 'core'}`.toLocaleLowerCase();
				return (!query || text.includes(query)) && (!sourceFilter.value || pack.language === sourceFilter.value)
					&& (!targetFilter.value || (targetFilter.value === '(core)' ? pack.kind === 'core' : pack.targetLanguage === targetFilter.value));
			});
			for (const pack of packs) {
				const installed = this.installed.find((candidate) => candidate.id === pack.id);
				const updateAvailable = installed && isPackUpdateAvailable(installed, pack);
				const state = !installed ? 'Available' : updateAvailable ? 'Update available' : 'Installed';
				const size = pack.sizeBytes ? ` · ${formatBytes(pack.sizeBytes)}` : '';
				const direction = pack.targetLanguage ? `${pack.language.toUpperCase()} → ${pack.targetLanguage.toUpperCase()}` : `${pack.language.toUpperCase()} core`;
				select.createEl('option', { value: pack.manifestUrl, text: `${direction} · ${pack.entryCount.toLocaleString()} entries · ${pack.version} · ${state}${size}` });
			}
			status.setText(packs.length ? `${packs.length} packs shown · select one to install or update.` : 'No packs match these filters.');
		};
		const actions = this.contentEl.createDiv('mynary-modal-actions');
		actions.createEl('button', { text: 'Cancel' }).addEventListener('click', () => this.close());
		const installButton = actions.createEl('button', { text: 'Install pack', cls: 'mod-cta' });
		const updateButtonState = () => {
			const pack = this.catalog.packs.find((candidate) => candidate.manifestUrl === select.value);
			const installed = pack && this.installed.find((candidate) => candidate.id === pack.id);
			const current = Boolean(pack && installed && !isPackUpdateAvailable(installed, pack));
			installButton.setText(current ? 'Installed' : installed ? 'Update pack' : 'Install pack');
			installButton.disabled = current || !pack;
		};
		select.addEventListener('change', updateButtonState);
		const updateFilteredOptions = () => { renderOptions(); updateButtonState(); };
		search.addEventListener('input', updateFilteredOptions);
		sourceFilter.addEventListener('change', updateFilteredOptions);
		targetFilter.addEventListener('change', updateFilteredOptions);
		installButton.addEventListener('click', () => {
			const url = select.value;
			if (!url) return;
			installButton.disabled = true;
			installButton.setText('Installing…');
			void this.install(url).finally(() => this.close());
		});
		renderOptions();
		updateButtonState();
	}

	onClose() { this.contentEl.empty(); }
}

export class DictionaryPackManagerModal extends Modal {
	constructor(app: App, private readonly plugin: MynaryPlugin) { super(app); }

	onOpen() {
		this.modalEl.addClass('mynary-pack-modal');
		this.titleEl.setText('Offline dictionaries');
		void this.render();
	}

	onClose() { this.contentEl.empty(); }

	private async render() {
		this.contentEl.empty();
		this.contentEl.createEl('p', { text: 'Installed packs are used before Wiktionary when offline dictionaries are enabled.' });
		const installActions = this.contentEl.createDiv('mynary-modal-actions');
		installActions.createEl('button', { text: 'Choose language', cls: 'mod-cta' }).addEventListener('click', () => { void this.plugin.installDictionaryPackFromCatalog(() => { void this.render(); }); });
		installActions.createEl('button', { text: 'Install from URL' }).addEventListener('click', () => { void this.plugin.installDictionaryPackFromUrl(() => { void this.render(); }); });
		const list = this.contentEl.createDiv('mynary-pack-manager');
		new Setting(list).setName('Installed dictionaries').setHeading();
		const packs = await this.plugin.getInstalledDictionaryPacks();
		let catalog: DictionaryPackCatalog | undefined;
		try { catalog = await this.plugin.getDictionaryPackCatalog(); } catch { /* Keep the installed pack controls available while offline. */ }
		if (!packs.length) {
			list.createDiv({ cls: 'mynary-empty', text: 'No offline dictionary packs installed.' });
			return;
		}
		for (const pack of packs) {
			const row = list.createDiv('mynary-pack-row');
			const details = row.createDiv('mynary-pack-details');
			details.createEl('strong', { text: pack.name || pack.id });
			const mode = this.plugin.settings.offlineDictionaryPackMode ?? 'auto';
			const selectedIds = new Set(this.plugin.settings.offlineDictionarySelectedPacks ?? []);
			const active = this.plugin.settings.offlineDictionaryEnabled !== false && (
				mode === 'custom'
					? selectedIds.has(pack.id)
					: pack.kind === 'core' || pack.targetLanguage === this.plugin.settings.defaultLanguage
			);
			const latest = catalog?.packs.find((candidate) => candidate.id === pack.id);
			const packState = !pack.filesReady ? 'Files missing; reinstall this pack'
				: !catalog ? 'Catalog unavailable; update status unknown'
					: !latest ? 'No longer published; installed copy remains usable'
						: isPackUpdateAvailable(pack, latest) ? formatPackUpdateDiff(pack, latest) : 'Up to date';
			details.createDiv({ text: `${pack.language.toUpperCase()}${pack.targetLanguage ? ` → ${pack.targetLanguage.toUpperCase()}` : ' · core'} · ${pack.entryCount.toLocaleString()} entries · ${pack.version}${active ? ' · Used for current lookup language' : ''} · ${packState}` });
			const actions = row.createDiv('mynary-pack-actions');
			const updateButton = actions.createEl('button', { text: latest && isPackUpdateAvailable(pack, latest) ? 'Update' : 'Check for updates' });
			updateButton.setAttribute('aria-label', `Check ${pack.name} for updates`);
			updateButton.addEventListener('click', () => void this.plugin.updateDictionaryPack(pack));
			actions.createEl('button', { text: 'Remove' }).addEventListener('click', () => void this.plugin.removeDictionaryPack(pack.id, pack.storagePath).then(() => this.render()));
		}
	}
}
