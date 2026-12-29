// Where an offset of a source file is, for the scripts that name places in it
// (scripts/record, scripts/test-choice).

/** Line and column, from 1, of each offset asked for. */
export function positions(source: string): (offset: number) => [number, number] {
	const starts = [0];
	for (let at = source.indexOf("\n"); at !== -1; at = source.indexOf("\n", at + 1)) starts.push(at + 1);
	return offset => {
		let low = 0;
		let high = starts.length - 1;
		while (low < high) {
			const middle = Math.ceil((low + high) / 2);
			if (starts[middle]! <= offset) low = middle;
			else high = middle - 1;
		}
		return [low + 1, offset - starts[low]! + 1];
	};
}
