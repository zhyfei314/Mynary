import { App, Notice, requestUrl } from 'obsidian';
import type { DictionaryPackManifest } from '../types';
import { DictionaryPackUrlModal } from '../ui/pack-modals';

export function formatBytes(bytes: number): string {
	if (bytes < 1024) return `${bytes} B`;
	const units = ['KB', 'MB', 'GB'];
	let value = bytes / 1024;
	let unit = units[0]!;
	for (let index = 1; value >= 1024 && index < units.length; index++) {
		value /= 1024;
		unit = units[index]!;
	}
	return `${value.toFixed(value >= 10 ? 0 : 1)} ${unit}`;
}

export function validateHttpUrl(value: string): string {
	let url: URL;
	try { url = new URL(value); }
	catch { throw new Error('Enter a valid HTTP or HTTPS dictionary manifest URL.'); }
	if (url.protocol !== 'https:' && url.protocol !== 'http:') {
		throw new Error('Only HTTP and HTTPS dictionary manifest URLs are supported.');
	}
	return url.toString();
}

export function isPackAssetFilename(value: string): boolean {
	return value !== '.' && value !== '..' && /^[\w.-]+$/u.test(value);
}

export function isValidDictionaryPackManifest(manifest: Partial<DictionaryPackManifest>): manifest is DictionaryPackManifest {
	if (manifest.format !== 'mynary-pack-v1' || typeof manifest.id !== 'string' || !/^[a-z0-9][a-z0-9._-]*$/u.test(manifest.id)) return false;
	if (manifest.kind !== 'core' && manifest.kind !== 'bilingual') return false;
	if (typeof manifest.language !== 'string' || !/^[a-z]{2,3}$/u.test(manifest.language)) return false;
	if (manifest.kind === 'bilingual' && (typeof manifest.targetLanguage !== 'string' || !/^[a-z]{2,3}$/u.test(manifest.targetLanguage) || manifest.targetLanguage === manifest.language)) return false;
	if (typeof manifest.name !== 'string' || !manifest.name.trim() || typeof manifest.version !== 'string' || !/^\d{4}-\d{2}-\d{2}$/u.test(manifest.version)) return false;
	if (!Number.isSafeInteger(manifest.entryCount) || (manifest.entryCount ?? 0) < 1) return false;
	if (typeof manifest.indexFile !== 'string' || !isPackAssetFilename(manifest.indexFile)) return false;
	if (typeof manifest.entriesFile !== 'string' || !isPackAssetFilename(manifest.entriesFile)) return false;
	if (typeof manifest.compressed !== 'boolean') return false;
	if (typeof manifest.indexSha256 !== 'string' || !/^[a-f\d]{64}$/iu.test(manifest.indexSha256)) return false;
	const entriesSha256 = manifest.entriesSha256 ?? manifest.sha256;
	return typeof entriesSha256 === 'string' && /^[a-f\d]{64}$/iu.test(entriesSha256);
}

export async function requestDictionaryManifestUrl(app: App): Promise<string | undefined> {
	return new Promise((resolve) => new DictionaryPackUrlModal(app, resolve).open());
}

export async function downloadPackAsset(url: string, notice: Notice, fileName: string): Promise<ArrayBuffer> {
	const chunkSize = 16 * 1024 * 1024;
	const fetchRange = async (start: number) => {
		try {
			return await requestUrl({ url, headers: { Range: `bytes=${start}-${start + chunkSize - 1}` }, throw: false });
		} catch {
			throw new Error(`Could not connect to the dictionary file host while downloading ${fileName}. Check your internet connection and pack URL.`);
		}
	};
	let response = await fetchRange(0);
	if (response.status < 200 || response.status >= 300) throw new Error(`Could not download ${fileName} (HTTP ${response.status}).`);
	if (response.status !== 206) {
		const size = response.arrayBuffer.byteLength;
		notice.setMessage(`Downloading ${fileName} · ${formatBytes(size)}`);
		return response.arrayBuffer;
	}
	const getRange = (value: typeof response, expectedStart: number) => {
		const contentRange = Object.entries(value.headers).find(([key]) => key.toLowerCase() === 'content-range')?.[1];
		const match = contentRange?.match(/^bytes\s+(\d+)-(\d+)\/(\d+)$/iu);
		if (!match || Number(match[1]) !== expectedStart) throw new Error(`The file host returned an invalid byte range for ${fileName}.`);
		const start = Number(match[1]);
		const end = Number(match[2]);
		const total = Number(match[3]);
		const bytes = new Uint8Array(value.arrayBuffer);
		if (!Number.isSafeInteger(total) || total < 1 || end < start || bytes.byteLength !== end - start + 1) {
			throw new Error(`The file host returned an invalid size for ${fileName}.`);
		}
		return { start, end, total, bytes };
	};
	let range = getRange(response, 0);
	const result = new Uint8Array(range.total);
	result.set(range.bytes, 0);
	let received = range.bytes.byteLength;
	notice.setMessage(`Downloading ${fileName} · ${Math.min(100, Math.round((received / range.total) * 100))}% (${formatBytes(received)} / ${formatBytes(range.total)})`);
	while (received < range.total) {
		response = await fetchRange(received);
		if (response.status !== 206) throw new Error(`The file host stopped supporting ranged downloads for ${fileName}.`);
		range = getRange(response, received);
		if (range.total !== result.byteLength) throw new Error(`The file size changed while downloading ${fileName}.`);
		result.set(range.bytes, received);
		received += range.bytes.byteLength;
		if (!range.bytes.byteLength) throw new Error(`The file host returned an empty range for ${fileName}.`);
		notice.setMessage(`Downloading ${fileName} · ${Math.min(100, Math.round((received / range.total) * 100))}% (${formatBytes(received)} / ${formatBytes(range.total)})`);
	}
	return result.buffer;
}
