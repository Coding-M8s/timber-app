import { type KeyboardEvent, type MouseEvent, type ReactNode, useMemo, useRef } from "react";
import type { Token, Tokens } from "marked";
import { type MarkdownLink, decodeEntities, headingIds, markdownLink, markdownTokens, plainText, taskBoxes } from "../markdown-format";

interface Actions {
	/** A web address, for the person's browser. */
	onOpenLink(url: string): void;
	/** A file of the same worktree, relative to it. Left out for text that is not a file, such as an issue's: then a path is not followed. */
	onOpenFile?: ((path: string) => void) | undefined;
	/**
	 * Tick or untick task `task` (counted from 0, in the order the tasks
	 * show), which shows as `done` now. Left out when the text cannot be
	 * changed from here: then every task's box is disabled.
	 */
	onToggleTask?: ((task: number, done: boolean) => void) | undefined;
	/** Why the tasks cannot be ticked, for the disabled boxes' tooltips. */
	taskRefusal?: string | null | undefined;
}

export interface Context extends Actions {
	/** The file shown, relative to the worktree, which relative links are read from. */
	path: string;
	nextHeadingId: (text: string) => string;
	scrollTo: (id: string) => void;
	/** Each task's box, and which task it is. */
	tasks: ReadonlyMap<Tokens.Checkbox, number>;
}

/**
 * A Markdown file, rendered. Every part becomes a React element: no HTML
 * from the file is put into the page, so HTML in it shows as text and
 * nothing in it runs. Links are never followed by the page itself: a click
 * opens a web page in the browser, another file of the worktree in the File
 * tab, or scrolls to a heading; any other link is shown and not followed.
 * Images are not loaded; their description shows in their place. Without
 * `onOpenFile`, as for an issue's text from a tracker, a path is shown and
 * not followed either. With `onToggleTask`, a task's box can be clicked to
 * tick or untick it; without it, `taskRefusal` says why not in the tooltip.
 */
export function MarkdownView({ text, path, onOpenLink, onOpenFile, onToggleTask, taskRefusal }: { text: string; path: string } & Actions) {
	const root = useRef<HTMLDivElement>(null);
	const tokens = useMemo(() => markdownTokens(text), [text]);
	const tasks = useMemo(() => new Map(taskBoxes(tokens).map((box, index) => [box, index])), [tokens]);
	const scrollTo = (id: string) => {
		const target = root.current?.querySelector(`[id="${CSS.escape(id)}"]`);
		if (target instanceof HTMLElement) {
			target.scrollIntoView({ block: "start" });
			target.focus({ preventScroll: true });
		}
	};
	const context: Context = { path, onOpenLink, onOpenFile, onToggleTask, taskRefusal, nextHeadingId: headingIds(), scrollTo, tasks };
	return <div ref={root} className="markdown-body">{blocks(tokens, context)}</div>;
}

/** The React elements of some block parts, read in `context`. */
export function blocks(tokens: readonly Token[], context: Context): ReactNode[] {
	return tokens.map((token, index) => block(token, index, context));
}

function block(token: Token, key: number, context: Context): ReactNode {
	switch (token.type) {
		case "space":
		case "def":
			return null;
		case "heading":
			return heading(token as Tokens.Heading, key, context);
		case "paragraph":
			return <p key={key}>{inline((token as Tokens.Paragraph).tokens, context)}</p>;
		case "text":
			return tightText(token as Tokens.Text, key, context);
		case "code":
			return codeBlock(token as Tokens.Code, key);
		case "blockquote":
			return <blockquote key={key}>{blocks((token as Tokens.Blockquote).tokens, context)}</blockquote>;
		case "hr":
			return <hr key={key} />;
		case "list":
			return list(token as Tokens.List, key, context);
		case "checkbox":
			return checkbox(token as Tokens.Checkbox, key, context);
		case "table":
			return table(token as Tokens.Table, key, context);
		case "html":
			// HTML written in the file, shown as the text it is.
			return <pre key={key} className="markdown-html">{(token as Tokens.HTML).text}</pre>;
		default:
			return otherBlock(token, key, context);
	}
}

function heading(heading: Tokens.Heading, key: number, context: Context): ReactNode {
	const Tag = `h${Math.min(Math.max(heading.depth, 1), 6)}` as "h1";
	return <Tag key={key} id={context.nextHeadingId(plainText(heading.tokens))} tabIndex={-1}>{inline(heading.tokens, context)}</Tag>;
}

/** Text straight in a list item of a tight list. */
function tightText(text: Tokens.Text, key: number, context: Context): ReactNode {
	return <span key={key}>{text.tokens ? inline(text.tokens, context) : decodeEntities(text.text)}</span>;
}

function codeBlock(code: Tokens.Code, key: number): ReactNode {
	const language = code.lang?.trim().split(/\s+/)[0] ?? "";
	return <pre key={key} className="markdown-code" data-language={language || undefined}><code>{code.text}</code></pre>;
}

function list(list: Tokens.List, key: number, context: Context): ReactNode {
	const items = list.items.map((item, index) => (
		<li key={index} className={item.task ? "markdown-task" : undefined}>{blocks(item.tokens, context)}</li>
	));
	return list.ordered
		? <ol key={key} start={typeof list.start === "number" && list.start !== 1 ? list.start : undefined}>{items}</ol>
		: <ul key={key}>{items}</ul>;
}

function table(table: Tokens.Table, key: number, context: Context): ReactNode {
	const cell = (data: Tokens.TableCell, index: number, Tag: "th" | "td") => (
		<Tag key={index} style={data.align ? { textAlign: data.align } : undefined}>{inline(data.tokens, context)}</Tag>
	);
	return (
		<div key={key} className="markdown-table">
			<table>
				<thead><tr>{table.header.map((data, index) => cell(data, index, "th"))}</tr></thead>
				<tbody>{table.rows.map((row, index) => <tr key={index}>{row.map((data, column) => cell(data, column, "td"))}</tr>)}</tbody>
			</table>
		</div>
	);
}

function otherBlock(token: Token, key: number, context: Context): ReactNode {
	return "tokens" in token && Array.isArray(token.tokens)
		? <div key={key}>{inline(token.tokens, context)}</div>
		: <p key={key}>{String(token.raw ?? "")}</p>;
}

/** A task's box: clicked, it ticks or unticks the task, when the text can be changed from here; otherwise it is disabled, and its tooltip says why. */
function checkbox(token: Tokens.Checkbox, key: number, context: Context): ReactNode {
	const task = context.tasks.get(token);
	const toggle = context.onToggleTask;
	if (toggle === undefined || task === undefined) {
		const state = token.checked ? "Done" : "Not done";
		return <input key={key} type="checkbox" className="markdown-checkbox" checked={token.checked} disabled readOnly aria-label={state} title={context.taskRefusal ? `${state}. ${context.taskRefusal}` : state} />;
	}
	return (
		<input
			key={key}
			type="checkbox"
			className="markdown-checkbox"
			checked={token.checked}
			aria-label={token.checked ? "Mark not done" : "Mark done"}
			title={token.checked ? "Mark not done" : "Mark done"}
			onChange={() => toggle(task, token.checked)}
		/>
	);
}

function inline(tokens: readonly Token[] | undefined, context: Context): ReactNode[] {
	return (tokens ?? []).map((token, key) => {
		switch (token.type) {
			case "text": {
				const text = token as Tokens.Text;
				return text.tokens ? <span key={key}>{inline(text.tokens, context)}</span> : decodeEntities(text.text);
			}
			case "escape":
				return decodeEntities((token as Tokens.Escape).text);
			case "strong":
				return <strong key={key}>{inline((token as Tokens.Strong).tokens, context)}</strong>;
			case "em":
				return <em key={key}>{inline((token as Tokens.Em).tokens, context)}</em>;
			case "del":
				return <del key={key}>{inline((token as Tokens.Del).tokens, context)}</del>;
			case "codespan":
				return <code key={key}>{(token as Tokens.Codespan).text}</code>;
			case "br":
				return <br key={key} />;
			case "checkbox":
				return checkbox(token as Tokens.Checkbox, key, context);
			case "link": {
				const link = token as Tokens.Link;
				return <MarkdownAnchor key={key} target={linkOf(link.href, context)} href={link.href} context={context}>{inline(link.tokens, context)}</MarkdownAnchor>;
			}
			case "image": {
				// Never loaded: no request leaves the app for a file's images. A web image can be opened in the browser.
				const image = token as Tokens.Image;
				const description = plainText(image.tokens) || image.href;
				const target = linkOf(image.href, context);
				const label = <span className="markdown-image">Image: {description}</span>;
				return target.kind === "web" || target.kind === "file"
					? <MarkdownAnchor key={key} target={target} href={image.href} context={context}>{label}</MarkdownAnchor>
					: <span key={key}>{label}</span>;
			}
			case "html":
				// HTML written in the file, shown as the text it is.
				return <code key={key} className="markdown-html">{(token as Tokens.Tag).text}</code>;
			default:
				return "tokens" in token && Array.isArray(token.tokens) ? <span key={key}>{inline(token.tokens, context)}</span> : String(token.raw ?? "");
		}
	});
}

/** Where a link leads from the text shown: a file only when files can be opened from it. */
function linkOf(href: string, context: Context): MarkdownLink {
	const target = markdownLink(href, context.path);
	return target.kind === "file" && context.onOpenFile === undefined ? { kind: "none" } : target;
}

const LINK_TITLES: Record<MarkdownLink["kind"], (target: MarkdownLink, href: string) => string> = {
	web: target => `Open ${(target as { url: string }).url} in the browser`,
	file: target => `Open ${(target as { path: string }).path} here`,
	heading: () => "Go to this heading",
	none: (_target, href) => `${href} is not opened from here`,
};

/**
 * A link of the file. It has no `href`, so the page itself can never follow
 * it, whatever button or key is used: a click or Enter does what `target`
 * says, and a link that is not followed is plain text with its address in
 * its tooltip.
 */
export function MarkdownAnchor({ target, href, context, children }: { target: MarkdownLink; href: string; context: Context; children: ReactNode }) {
	const title = LINK_TITLES[target.kind](target, href);
	if (target.kind === "none") return <span className="markdown-link-off" title={title}>{children}</span>;
	const follow = () => {
		if (target.kind === "web") context.onOpenLink(target.url);
		else if (target.kind === "file") context.onOpenFile?.(target.path);
		else context.scrollTo(target.id);
	};
	const onClick = (event: MouseEvent) => {
		event.preventDefault();
		follow();
	};
	const onKeyDown = (event: KeyboardEvent) => {
		if (event.key !== "Enter") return;
		event.preventDefault();
		follow();
	};
	return <a className="markdown-link" role="link" tabIndex={0} title={title} onClick={onClick} onKeyDown={onKeyDown}>{children}</a>;
}
