import { OpenAiCompatibleTtsProvider } from '../providers/openai-tts';
import type { TtsBinaryRequester } from '../providers/openai-tts';
import { SupertonicProvider } from '../providers/supertonic';
import type { SupertonicRequester } from '../providers/supertonic';
import type { DictionarySettings } from '../settings';

export function createFallbackTtsProvider(settings: DictionarySettings, requestSupertonic: SupertonicRequester, requestTtsBinary: TtsBinaryRequester) {
	const fallback = settings.ttsFallbackRuntime ?? 'none';
	if (fallback === 'server') {
		return new SupertonicProvider(requestSupertonic, settings.supertonicEndpoint, settings.supertonicVoice, settings.supertonicSteps, settings.supertonicSpeed);
	}
	if (fallback === 'openai-compatible') {
		return new OpenAiCompatibleTtsProvider(requestTtsBinary, settings.openAiTtsEndpoint, settings.openAiTtsModel, settings.openAiTtsVoice, settings.openAiTtsApiKey, settings.openAiTtsSpeed);
	}
	return undefined;
}
