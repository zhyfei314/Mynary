export function compareDictation(typed: string, expected: string): Array<{ character: string; state: 'match' | 'miss' | 'extra' }> {
	const typedChars = [...typed.trim()];
	const expectedChars = [...expected.trim()];
	const result: Array<{ character: string; state: 'match' | 'miss' | 'extra' }> = [];
	for (let index = 0; index < Math.max(typedChars.length, expectedChars.length); index++) {
		const expectedChar = expectedChars[index];
		const typedChar = typedChars[index];
		if (expectedChar !== undefined) result.push({ character: expectedChar, state: typedChar?.toLocaleLowerCase() === expectedChar.toLocaleLowerCase() ? 'match' : 'miss' });
		if (typedChar !== undefined && expectedChar === undefined) result.push({ character: typedChar, state: 'extra' });
	}
	return result;
}
