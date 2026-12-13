import { type CSSProperties, memo, useMemo } from "react";
import type { DiffHunk, DiffLine } from "../../shared/file-changes";
import { type WordRange, changedWords } from "../../mainview/diff-words";
import { type HunkColors, type Span, blockCount, blockOf } from "../diff-coloring";
import type { ColorText, DiffColoring } from "../use-diff-colors";

/*
 * The diff's lines. Plain text first, then each hunk's colors arrive and reach its rows a block of lines at a time
 * (see ../diff-coloring.ts). A block is memoized, so one that is not colored again is not drawn again. A plain line
 * and a colored one have the same shape, `.diff-text` with a `.diff-word` for the changed words, which the
 * stylesheet tints by the line's kind; and the line's element stays the same when its colors arrive.
 */

const MARKERS = { added: "+ ", removed: "− ", context: "  ", note: "  " } as const;

const NO_SPANS: readonly Span[] = [];

/** One line: its marker and its text, plain or colored. */
function Line({ line, word, spans, Text }: { line: DiffLine; word: WordRange | null; spans: readonly Span[] | undefined; Text: ColorText | null }) {
	return (
		<div className={`diff-line ${line.kind}`} data-line={line.kind}>
			<span className="diff-marker" aria-hidden="true">{MARKERS[line.kind]}</span>
			{Text === null ? <PlainText line={line} word={word} /> : <Text text={line.text} kind={line.kind} spans={spans ?? NO_SPANS} word={word} />}
		</div>
	);
}

function PlainText({ line, word }: { line: DiffLine; word: WordRange | null }) {
	if (word === null || line.kind === "note") return <span className="diff-text">{line.text}</span>;
	return <span className="diff-text">{line.text.slice(0, word.from)}<span className="diff-word">{line.text.slice(word.from, word.to)}</span>{line.text.slice(word.to)}</span>;
}

/** Up to a block of lines. It is drawn again only when its lines, words, or colors are other ones. */
const Block = memo(function Block({ lines, words, spans, Text }: { lines: readonly DiffLine[]; words: readonly (WordRange | null)[]; spans: readonly (readonly Span[])[] | undefined; Text: ColorText | null }) {
	// The browser skips drawing a block that is off screen (`.diff-block` in styles.css), and keeps its height from its line count.
	return <div className="diff-block" style={{ "--lines": lines.length } as CSSProperties}>{lines.map((line, index) => <Line key={index} line={line} word={words[index] ?? null} spans={spans?.[index]} Text={Text} />)}</div>;
});

/** A hunk's header and its lines in blocks, or the lines of an opened piece, which has no header. Drawn again only when its own colors change. */
export const Hunk = memo(function Hunk({ hunk, colors, Text }: { hunk: DiffHunk; colors: HunkColors | undefined; Text: DiffColoring["Text"] }) {
	const words = useMemo(() => changedWords(hunk.lines), [hunk]);
	const blocks = useMemo(() => Array.from({ length: blockCount(hunk.lines.length) }, (_, block) => ({ lines: blockOf(hunk.lines, block), words: blockOf(words, block) })), [hunk, words]);
	return (
		<>
			{hunk.header !== "" && <div className="diff-hunk" data-line="hunk">{hunk.header}</div>}
			{blocks.map((block, index) => {
				const spans = colors?.blocks[index];
				return <Block key={index} lines={block.lines} words={block.words} spans={spans} Text={spans === undefined ? null : Text} />;
			})}
		</>
	);
});
