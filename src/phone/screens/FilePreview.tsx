import { type HTMLAttributes, type RefObject, type ReactNode, memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { imageAddress } from "../../shared/image-files";
import { type WorktreeFileResult, textLines } from "../../shared/worktree-files";
import { LINE_HEIGHT, blockCount, blockHeight, blockRange, gutterDigits, nearBlocks } from "../file-blocks";
import type { FileColors } from "../file-colors";
import { type FileNotice, pictureCaption, previewNotice } from "../files-format";

/**
 * A file's contents as the phone shows them, read-only (issue 822): the lines
 * of a text with a gutter of line numbers, colored by language once the
 * colors have loaded, or a picture, or one line saying why there is nothing
 * to show. It takes the answer of a read and never the engine, so the editor
 * of a later issue (issue 823) can use it as its read view. `paneRef` and
 * `touch` let the screen around it pull down to read again; `above` is a line
 * for what went wrong with a re-read, drawn inside the pane.
 */
export interface FilePreviewProps {
	/** The answer of `readWorktreeFile`, or of `readImageFile` for a file that is a picture. */
	result: WorktreeFileResult;
	/** The file's path, which names it for the language and for a screen reader. */
	path: string;
	paneRef?: RefObject<HTMLDivElement | null>;
	touch?: HTMLAttributes<HTMLDivElement>;
	above?: ReactNode;
}

export function FilePreview({ result, path, paneRef, touch, above }: FilePreviewProps) {
	const notice = previewNotice(result);
	if (notice !== null) return <PreviewNotice notice={notice} paneRef={paneRef} touch={touch} above={above} />;
	if (result.outcome !== "read") return null;
	const { content } = result;
	if (content.kind === "image" && content.data !== null) {
		return (
			<div ref={paneRef} className="file-pane file-picture" data-file="image" {...touch}>
				{above}
				<img src={imageAddress(content.type, content.data)} alt={path} />
				<p className="note" data-label="picture">{pictureCaption(content.type, content.bytes)}</p>
			</div>
		);
	}
	if (content.kind !== "text") return null;
	return <TextPane text={content.text} path={path} paneRef={paneRef} touch={touch} above={above} />;
}

function PreviewNotice({ notice, paneRef, touch, above }: { notice: FileNotice; paneRef: FilePreviewProps["paneRef"]; touch: FilePreviewProps["touch"]; above: ReactNode }) {
	return (
		<div ref={paneRef} className="file-pane file-notice" data-file="notice" {...touch}>
			{above}
			<p className={notice.failed ? "repository-problem" : "empty"} role={notice.failed ? "alert" : "status"}>{notice.text}</p>
		</div>
	);
}

/**
 * The colors of a file's lines, once they have loaded, or null while it shows
 * plain: the module that makes them is imported only now, so the page's first
 * load does not carry the editor's packages. A file that cannot be colored,
 * or a module that cannot load, stays plain.
 */
function useColors(path: string, lines: readonly string[]): FileColors | null {
	const [colors, setColors] = useState<FileColors | null>(null);
	useEffect(() => {
		let live = true;
		setColors(null);
		import("../file-colors").then(module => module.colorFile(path, lines)).then(
			found => {
				if (live) setColors(found);
			},
			() => undefined,
		);
		return () => {
			live = false;
		};
	}, [path, lines]);
	return colors;
}

/** How much of the pane is on screen: where it is scrolled to, and how tall it is. */
function useViewport(pane: RefObject<HTMLDivElement | null>) {
	const [view, setView] = useState({ top: 0, height: 800 });
	useLayoutEffect(() => {
		const element = pane.current;
		if (element === null) return;
		const measure = () => setView({ top: element.scrollTop, height: element.clientHeight });
		measure();
		if (typeof ResizeObserver === "undefined") return;
		const observer = new ResizeObserver(measure);
		observer.observe(element);
		return () => observer.disconnect();
	}, [pane]);
	return { view, onScroll: (element: HTMLDivElement) => setView(before => before.top === element.scrollTop ? before : { top: element.scrollTop, height: element.clientHeight }) };
}

function TextPane({ text, path, paneRef, touch, above }: { text: string; path: string; paneRef: FilePreviewProps["paneRef"]; touch: FilePreviewProps["touch"]; above: ReactNode }) {
	const own = useRef<HTMLDivElement>(null);
	const pane = paneRef ?? own;
	const lines = useMemo(() => textLines(text), [text]);
	const colors = useColors(path, lines);
	const { view, onScroll } = useViewport(pane);
	const near = nearBlocks(view.top, view.height, lines.length);
	const style = { "--file-line": `${LINE_HEIGHT}px`, "--file-gutter": `${gutterDigits(lines.length)}ch` } as React.CSSProperties;
	return (
		<div ref={pane} className="file-pane" data-file="text" data-colored={colors === null ? "false" : "true"} role="region" aria-label={`Contents of ${path}`} tabIndex={0} style={style} {...touch} onScroll={event => onScroll(event.currentTarget)}>
			{above}
			<div className="file-lines" data-lines={lines.length}>
				{Array.from({ length: blockCount(lines.length) }, (_, block) => (
					near !== null && block >= near.first && block <= near.last
						? <Block key={block} block={block} lines={lines} colors={colors} />
						: <div key={block} className="file-block placeholder" style={{ height: blockHeight(block, lines.length) }} />
				))}
			</div>
		</div>
	);
}

/** One block of lines, drawn only while it is near the screen. Drawn again only when its lines or their colors change. */
const Block = memo(function Block({ block, lines, colors }: { block: number; lines: readonly string[]; colors: FileColors | null }) {
	const { from, to } = blockRange(block, lines.length);
	return (
		<div className="file-block" data-block={block} style={{ height: (to - from) * LINE_HEIGHT }}>
			{lines.slice(from, to).map((line, index) => <Line key={from + index} number={from + index + 1} text={line} segments={colors?.[from + index] ?? null} />)}
		</div>
	);
});

function Line({ number, text, segments }: { number: number; text: string; segments: FileColors[number] }) {
	return (
		<div className="file-line">
			<span className="file-no" aria-hidden="true">{number}</span>
			<span className="file-code">
				{segments === null ? text : segments.map((piece, index) => piece.className === null ? piece.text : <span key={index} className={piece.className}>{piece.text}</span>)}
			</span>
		</div>
	);
}
