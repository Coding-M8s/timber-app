// Tab groups: each pane has its own tab strip; drag tabs between strips, or to a pane edge to split.
import { type CSSProperties, type MouseEvent, type PointerEvent, type ReactNode, useEffect, useRef, useState } from "react";
import type { TerminalSession } from "../../shared/terminal";
import { isMac } from "../platform";
import { WorktreeMenu } from "../components/WorktreeMenu";
import { useStore } from "../store/react";
import { useDrag } from "./drag";
import { equalize, findLeaf, leaves, single as singleLayout, type Layout, type Node as TreeNode, type Split } from "./layout";
import { focusLeaf, getLayout, handleKey, host, layoutFollowing, setLayout, stripOrder, useExpandedPane, useTabLayout } from "./layout-state";
import { choosePaneMenuItem } from "./pane-actions";
import { tilingKeys } from "./keys";
import { paneMenuItems } from "./menus";
import { dropMark } from "./drop-mark";
import { labelPlace, moveDivider, paneStyle } from "./pane-style";

const STYLE = `
.tiling-group .session-chips { scrollbar-width: none; }
.tiling-group .session-chips::-webkit-scrollbar { display: none; }
.tiling-group .session-controls .session-shell, .tiling-group .session-controls .session-state, .tiling-group .session-controls .text-button { display: none; }
.tiling-divider { flex: none; background: var(--line); touch-action: none; }
.tiling-divider:hover, .tiling-divider.dragging { background: var(--focus); }
.tiling-help { position: absolute; top: calc(100% + 4px); left: 0; z-index: 30; width: 340px; padding: 10px 12px; border: 1px solid var(--line); border-radius: 6px; background: var(--bg-main); color: var(--text-2); font-size: 12px; line-height: 1.6; box-shadow: 0 6px 20px rgba(0,0,0,.35); }
.tiling-help b { color: var(--text); font-weight: 600; }
.tiling-help kbd { font-family: var(--font-mono); font-size: 11px; color: var(--text); }
`;
if (typeof document !== "undefined" && !document.getElementById("tiling-style")) {
	const style = document.createElement("style");
	style.id = "tiling-style";
	style.textContent = STYLE;
	document.head.appendChild(style);
}

const DIVIDER = 5;

/** The `?` next to the chips: the keys and the mouse moves of the tiling. */
export function HelpButton() {
	const [open, setOpen] = useState(false);
	const box = useRef<HTMLSpanElement>(null);
	useEffect(() => {
		if (!open) return;
		const away = (e: globalThis.PointerEvent) => {
			if (!box.current?.contains(e.target as unknown as globalThis.Node)) setOpen(false);
		};
		document.addEventListener("pointerdown", away);
		return () => document.removeEventListener("pointerdown", away);
	}, [open]);
	return (
		<span ref={box} style={{ position: "relative", display: "inline-flex" }}>
			<button type="button" className="icon-button" aria-label="Tiling help" aria-expanded={open} title="Tiling keys and mouse" style={{ width: 26, height: 26 }} onClick={() => setOpen(!open)}>?</button>
			{open && (
				<div className="tiling-help" role="dialog" aria-label="Tiling help">
					<b>Mouse</b>
					<div>Click a tab to show it in its pane. Drag a tab (past a few pixels) onto a tab strip to reorder it or move it there: the bar shows where it lands. Drag it onto a pane's outer fifth on a side to split a new pane there (a pane's own tab too, if it has others); onto the middle of a pane to move it into that pane. Anywhere else, or Esc, cancels.</div>
					<div>Drag a divider to resize, double click it to make both sides equal. Click in a pane to focus it.</div>
					<b>Keys</b>
					{tilingKeys(isMac()).map(({ keys, words }) => <div key={keys}><kbd>{keys}</kbd> {words.charAt(0).toLowerCase() + words.slice(1)}</div>)}
					<b>Menus</b>
					<div>Right click a tab: Split right / down, Close others, Close pane, Rename, Pin tab (pinned tabs sit first and Close others keeps them). Right click in a pane: Copy, Paste, Split right / down, Equalize pane sizes, Expand / Collapse pane.</div>
				</div>
			)}
		</span>
	);
}

interface PaneParts {
	sessions: TerminalSession[];
	strip: (tabs: string[], active: string, group: string, first: boolean) => ReactNode;
	sleeping: (id: string) => ReactNode;
	/** A file or diff tab's pane (issue 746), or null when the id is not one. */
	doc: (id: string) => ReactNode;
	/** The terminal of a session, passed in so this file does not import the panel that loads it. */
	screen: (session: TerminalSession) => ReactNode;
}

/** What a pane shows: the terminal of its active session, a file or diff tab, the sleeping chip, or nothing. */
function paneContent(parts: PaneParts, active: string): ReactNode {
	const session = parts.sessions.find(s => s.id === active);
	if (session) return parts.screen(session);
	return active ? parts.doc(active) ?? parts.sleeping(active) : null;
}

/** The element of a file or diff tab's pane, if the tab is one and shows. */
const docPane = (id: string): HTMLElement | null => document.querySelector<HTMLElement>(`[data-doc="${CSS.escape(id)}"]`);

/** Gives the keyboard to a tab that shows: a file's text or a diff's pane, or a session's terminal. */
function focusTab(id: string): void {
	const pane = docPane(id);
	if (pane) {
		// In this order, not the page's: a file's title line and a diff's step buttons come before the text.
		const target = [".cm-content", ".file-viewer-rendered", ".diff-body", "button"].map(selector => pane.querySelector<HTMLElement>(selector)).find(found => found !== null);
		return void (target ?? pane).focus();
	}
	void import("../terminal-view").then(m => m.sessionTerminal(id)?.focus());
}

function Pane({ leaf, tabs, active, first, parts, focused, style, hidden, onMenu }: { leaf: string; tabs: string[]; active: string; first: boolean; parts: PaneParts; focused: boolean; style: CSSProperties; hidden: boolean; onMenu: (event: MouseEvent, leaf: string) => void }) {
	return (
		<div
			className="tiling-group"
			onPointerDownCapture={() => {
				if (!focused) focusLeaf(leaf, false);
			}}
			style={paneStyle(style, hidden, focused)}
		>
			{parts.strip(stripOrder(tabs), active, leaf, first)}
			<div data-pane={leaf} onContextMenu={event => onMenu(event, leaf)} style={{ flex: "1 1 auto", minWidth: 0, minHeight: 0, display: "flex", flexDirection: "column" }}>
				{paneContent(parts, active)}
			</div>
		</div>
	);
}

function Divider({ split, index }: { split: Split; index: number }) {
	const [dragging, setDragging] = useState(false);
	const start = useRef<{ pos: number; boundary: number; size: number } | null>(null);
	const row = split.axis === "row";
	const onDown = (e: PointerEvent<HTMLDivElement>) => {
		if (e.button !== 0) return;
		e.preventDefault();
		e.currentTarget.setPointerCapture(e.pointerId);
		const box = e.currentTarget.parentElement!.getBoundingClientRect();
		const size = (row ? box.width : box.height) - DIVIDER * (split.children.length - 1);
		start.current = { pos: row ? e.clientX : e.clientY, boundary: split.sizes.slice(0, index + 1).reduce((a, b) => a + b, 0), size: Math.max(1, size) };
		setDragging(true);
	};
	const onMove = (e: PointerEvent<HTMLDivElement>) => {
		if (start.current) moveDivider(split.id, index, start.current, row, e.clientX, e.clientY);
	};
	const end = () => {
		start.current = null;
		setDragging(false);
	};
	return (
		<div
			role="separator"
			aria-orientation={row ? "vertical" : "horizontal"}
			title="Drag to resize, double click to make both sides equal"
			className={dragging ? "tiling-divider dragging" : "tiling-divider"}
			style={row ? { width: DIVIDER, cursor: "col-resize" } : { height: DIVIDER, cursor: "row-resize" }}
			onPointerDown={onDown}
			onPointerMove={onMove}
			onPointerUp={end}
			onPointerCancel={end}
			onDoubleClick={() => {
				if (host.worktree === null) return;
				const layout = getLayout(host.worktree);
				if (layout) setLayout(host.worktree, { ...layout, tree: equalize(layout.tree, split.id, index) });
			}}
		/>
	);
}

/** Whether a node holds the leaf. */
const holds = (node: TreeNode, leaf: string): boolean => leaves(node).some(l => l.id === leaf);

/** `open`: the expanded group. The other panes and the dividers stay mounted but hidden, so no terminal is made again. */
function Branch({ node, layout, parts, style, open, onMenu }: { node: TreeNode; layout: Layout; parts: PaneParts; style: CSSProperties; open: string | undefined; onMenu: (event: MouseEvent, leaf: string) => void }) {
	const hidden = open !== undefined && !holds(node, open);
	if (node.kind === "leaf") {
		return <Pane leaf={node.id} tabs={node.tabs} active={node.active} first={leaves(layout.tree)[0]!.id === node.id} parts={parts} focused={layout.focus === node.id} style={style} hidden={hidden} onMenu={onMenu} />;
	}
	const out: ReactNode[] = [];
	node.children.forEach((child, i) => {
		out.push(<Branch key={child.id} node={child} layout={layout} parts={parts} style={{ flex: open !== undefined ? "1 1 0px" : `${node.sizes[i]} 1 0px` }} open={open} onMenu={onMenu} />);
		if (i < node.children.length - 1) out.push(open !== undefined ? <div key={`${child.id}|`} style={{ display: "none" }} /> : <Divider key={`${child.id}|`} split={node} index={i} />);
	});
	return <div style={{ ...style, display: hidden ? "none" : "flex", flexDirection: node.axis, minWidth: 0, minHeight: 0 }}>{out}</div>;
}

/** The menu of a pane's terminal: the usual Copy and Paste, then the tiling entries. */
function PaneMenu({ at, onClose }: { at: { left: number; top: number; session: string; selected: boolean }; onClose: () => void }) {
	const store = useStore();
	const terminal = () => import("../terminal-view").then(m => m.sessionTerminal(at.session));
	return (
		<WorktreeMenu
			label="Actions for this pane"
			items={paneMenuItems(at.selected)}
			at={{ left: at.left, top: at.top }}
			onClose={() => onClose()}
			onChoose={id => {
				choosePaneMenuItem(id.slice("tiling:".length), store, terminal);
				host.focusTerminal?.(at.session);
			}}
		/>
	);
}

function DragLayer() {
	const drag = useDrag();
	if (!drag?.started) return null;
	const t = drag.target;
	const { box, label } = dropMark(t);
	return (
		<>
			{box && (
				<div style={{ position: "fixed", ...box, ...(t?.kind === "pane" ? { background: "color-mix(in srgb, var(--focus) 28%, transparent)", border: "2px solid var(--focus)" } : {}), pointerEvents: "none", zIndex: 40, display: "flex", alignItems: "center", justifyContent: "center" }}>
					{label && <span style={{ padding: "2px 8px", borderRadius: 4, background: "var(--bg-main)", color: "var(--text)", fontSize: 11.5 }}>{label}</span>}
				</div>
			)}
			<div style={{ position: "fixed", ...labelPlace(drag.x, drag.y), padding: "3px 9px", borderRadius: 6, background: "var(--fill-selected)", border: "1px solid var(--line)", color: "var(--text)", fontSize: 12.5, pointerEvents: "none", zIndex: 50, opacity: 0.9 }}>{drag.label}</div>
		</>
	);
}

export interface TilingProps extends PaneParts {
	worktree: string;
	/** Every chip id of the worktree, in order. */
	ids: string[];
	shownId: string;
	/** Today's single strip below the strip: used while there is one group. */
	single: ReactNode;
	/** Starts a plain terminal, as "+" does. */
	start: () => void;
}

/** What drops and keys need to reach: the shown worktree, its sessions, and how to start and show one. */
function useTilingHost(worktree: string, chipIds: string[], start: () => void): void {
	const store = useStore();
	const idsKey = chipIds.join(",");
	useEffect(() => {
		host.worktree = worktree;
		host.sessions = chipIds;
		host.start = start;
		host.show = id => store.showSession(id);
		host.keep = id => store.keepTab(id);
		host.focusTerminal = id => {
			setTimeout(() => focusTab(id), 60);
		};
	}, [store, worktree, idsKey, start]);
}

/** A tab or "+" may have handed the keyboard to another pane's terminal: put it where the focus is. */
function focusShownLater(shownId: string): void {
	setTimeout(() => {
		const active = document.activeElement;
		if (!active || active === document.body || active.closest("[data-pane]")) focusTab(shownId);
	}, 80);
}

/** The layout follows the sessions that exist and the one shown (by a tab, "+", a key, or the sidebar). */
function useLayoutFollowsSessions(worktree: string, chipIds: string[], shownId: string): void {
	const before = useRef<string | null>(null);
	const idsKey = chipIds.join(",");
	useEffect(() => {
		const known = getLayout(worktree);
		const next = layoutFollowing(known, chipIds, shownId);
		if (next !== known) setLayout(worktree, next);
		const changed = before.current !== null && before.current !== shownId;
		before.current = shownId;
		// With one pane the terminal takes the keyboard by its own rules (usePanelFocus); the panes of a split need this.
		if (changed && leaves(next.tree).length >= 2) focusShownLater(shownId);
	}, [worktree, idsKey, shownId]);
}

/** Keys are caught on the page before the terminal sees them, and by the terminal's own handler. */
function useTilingKeys(): void {
	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.type !== "keydown") return;
			if (handleKey(e)) {
				e.preventDefault();
				e.stopPropagation();
			}
		};
		window.addEventListener("keydown", onKey, true);
		let hook: { current: ((e: KeyboardEvent) => boolean) | null } | null = null;
		void import("../terminal-view").then(m => {
			hook = m.tilingKeyHook;
			hook.current = e => (e.type === "keydown" ? (e.defaultPrevented ? true : handleKey(e)) : false);
		});
		return () => {
			window.removeEventListener("keydown", onKey, true);
			if (hook) hook.current = null;
		};
	}, []);
}

type PaneMenuAt = { left: number; top: number; session: string; selected: boolean };

/** Whether a right click landed in a file or diff tab, which keeps the menu of what was clicked, such as the editor's. */
const inDocTab = (event: MouseEvent): boolean => event.target instanceof Element && event.target.closest("[data-doc]") !== null;

/** Right click in a pane body: the menu of that pane, over the browser's own. */
function openPaneMenu(event: MouseEvent, leaf: string, layout: Layout, setMenu: (menu: PaneMenuAt) => void): void {
	if (inDocTab(event)) return void focusLeaf(leaf, false);
	event.preventDefault();
	focusLeaf(leaf, false);
	const session = findLeaf(layout.tree, leaf)?.active;
	if (!session) return;
	const { clientX: left, clientY: top } = event;
	void import("../terminal-view").then(m => setMenu({ left, top, session, selected: m.sessionTerminal(session)?.hasSelection() ?? false }));
}

/** The panes of the layout, or today's single strip while there is one group. */
function tilingBody({ layout, open, parts, single, onMenu }: { layout: Layout; open: string | undefined; parts: React.ComponentProps<typeof Branch>["parts"]; single: ReactNode; onMenu: (event: MouseEvent, leaf: string) => void }) {
	if (leaves(layout.tree).length >= 2) {
		const shownOpen = open && findLeaf(layout.tree, open) ? open : undefined;
		return <Branch node={layout.tree} layout={layout} parts={parts} style={{ flex: "1 1 auto" }} open={shownOpen} onMenu={onMenu} />;
	}
	return <div data-pane={layout.tree.id} onContextMenu={event => onMenu(event, layout.tree.id)} style={{ flex: "1 1 auto", minHeight: 0, minWidth: 0, display: "flex", flexDirection: "column" }}>{single}</div>;
}

export function Tiling({ worktree, ids: chipIds, sessions, shownId, single, strip, sleeping, doc, screen, start }: TilingProps) {
	const stored = useTabLayout(worktree);
	const open = useExpandedPane(worktree);
	const [menu, setMenu] = useState<{ left: number; top: number; session: string; selected: boolean } | null>(null);
	useTilingHost(worktree, chipIds, start);
	useLayoutFollowsSessions(worktree, chipIds, shownId);
	useTilingKeys();

	const layout = stored ?? singleLayout("pending", chipIds, shownId);
	const onMenu = (event: MouseEvent, leaf: string) => openPaneMenu(event, leaf, layout, setMenu);
	const body = tilingBody({ layout, open, parts: { sessions, strip, sleeping, doc, screen }, single, onMenu });
	return (
		<>
			{body}
			{menu && <PaneMenu at={menu} onClose={() => setMenu(null)} />}
			<DragLayer />
		</>
	);
}
