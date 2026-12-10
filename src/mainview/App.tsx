import { ChopsPanel, ChopsShortcut } from "./components/ChopsPanel";
import { FilesPanel, FilesShortcut } from "./components/FilesPanel";
import { ChangesList, ChangesReader, ChangesShortcut } from "./components/ChangesList";
import { SidePanelResizer } from "./components/SidePanel";
import { Dialogs } from "./components/Dialogs";
import { PaletteShortcut } from "./components/PaletteShortcut";
import { WorkspaceShortcuts } from "./components/WorkspaceShortcuts";
import { RunChopShortcut } from "./components/RunChopDialog";
import { QuickOpenShortcut } from "./components/QuickOpenDialog";
import { SearchFilesShortcut } from "./components/SearchFilesDialog";
import { WaitingShortcut } from "./components/WaitingShortcut";
import { QuitDialog } from "./components/QuitDialog";
import { Sidebar } from "./components/Sidebar";
import { SidebarResizer } from "./components/SidebarResizer";
import { TimberNotice } from "./components/TimberNotice";
import { TimberUpdateBanner } from "./components/TimberUpdateBanner";
import { AppUpdateBanner } from "./components/AppUpdate";
import { type ReactNode, useEffect, useRef } from "react";
import { sameCustomThemes } from "../shared/custom-themes";
import { sameThemeChoice } from "../shared/theme";
import { TitleBar } from "./components/TitleBar";
import { TerminalPathDrops, TerminalViewKeeper } from "./components/TerminalPanel";
import { ChopsKeeper } from "./components/settings/ChopsSection";
import { BotsPanel } from "./components/BotsPanel";
import { Toasts } from "./components/Toasts";
import { Workspace } from "./components/Workspace";
import { StoreProvider, useAppState, useStore } from "./store/react";
import { type AppState, isRunning, sessionOnScreen, sidePanelShown, sidePanelView, timberReady } from "./store/state";
import type { SidePanelView } from "../shared/layout";
import { bodyOrder, bodyWidths, zoomStepOf } from "./app-parts";
import type { AppStore } from "./store/store";
import { followFocusReturn } from "./focus-return";
import { wantTerminalFocus } from "./terminal-focus";
import { setTerminalAppearance } from "./terminal-look";
import { applySavedTheme } from "./theme-apply";
import { applyMergedName } from "./merged-name-apply";
import { isMac } from "./platform";
import { watchCopyOnSelect } from "./copy-on-select";

function Body() {
	const store = useStore();
	const state = useAppState();
	const { timber } = state;

	if (timber === null) return lookingForTimber();
	// Nothing that depends on Timber is offered until a usable one is found.
	if (!timberReady(state)) return timberNotice({ store, state, timber });
	return readyBody(state);
}

function lookingForTimber() {
	return (
		<main className="notice">
			<p className="notice-hint">Looking for Timber</p>
		</main>
	);
}

function timberNotice({ store, state, timber }: { store: AppStore; state: AppState; timber: NonNullable<AppState["timber"]> }) {
	return (
		<TimberNotice
			status={timber.known ? timber.status : null}
			failure={timber.known ? null : timber.message}
			checking={isRunning(state, "find-timber")}
			onRetry={() => void store.retryTimber()}
			onChoose={() => store.openDialog({ kind: "settings", section: "executable" })}
		/>
	);
}

function readyBody(state: AppState) {
	// The sidebar takes its width from here, so a narrow window can still overrule it in the stylesheet.
	const shown = sidePanelShown(state);
	const widths = bodyWidths(state.layout, shown);
	// The parts are put in the order they are seen, so the keyboard reaches them in that order too.
	// Keys keep each part mounted when the side changes, with whatever it holds, such as the filter.
	// The side panel, with the chops, the files, or the changes, is always on the workspace's right, wherever the sidebar is.
	const panel = sidePanel(sidePanelView(state));
	const chops = shown ? [<SidePanelResizer key="chops-resizer" />, panel] : [];
	const sidebar = [<Sidebar key="sidebar" />, <SidebarResizer key="resizer" />];
	const main = [<Workspace key="workspace" />, ...chops];
	const right = state.preferences.sidebarSide === "right";
	return (
		<>
			<AppUpdateBanner />
			<TimberUpdateBanner />
			<div className={right ? "body sidebar-right" : "body"} style={widths}>
				{bodyOrder(right, sidebar, main)}
			</div>
		</>
	);
}

function sidePanel(view: SidePanelView) {
	return view === "files" ? <FilesPanel key="files" />
		: view === "changes" ? <ChangesList key="changes" />
		: view === "bots" ? <BotsPanel key="bots" />
		: <ChopsPanel key="chops" />;
}

/**
 * Keeps the page and its terminals in the saved theme as it changes: once the
 * store has read it, and after a save, of the choice or of a custom theme.
 * The first value is the store's default from before it read anything, and
 * is never applied, because the saved theme is on the page already
 * (main.tsx) and the default would flash.
 */
function ThemeKeeper() {
	const { theme: choice, customThemes } = useAppState().preferences;
	const shown = useRef({ choice, customThemes });
	useEffect(() => {
		if (sameThemeChoice(shown.current.choice, choice) && sameCustomThemes(shown.current.customThemes, customThemes)) return;
		shown.current = { choice, customThemes };
		applySavedTheme(choice, customThemes);
	}, [choice, customThemes]);
	return null;
}

/** Keeps a merged worktree's name in the color saved in Settings, Tags. */
function MergedNameKeeper() {
	const { mergedName } = useAppState().preferences;
	useEffect(() => applyMergedName(mergedName), [mergedName]);
	return null;
}

/** Keeps every terminal in the saved font, size, and cursor. Open terminals follow a save at once. */
function TerminalLookKeeper() {
	const { terminal } = useAppState().preferences;
	useEffect(() => setTerminalAppearance(terminal), [terminal]);
	return null;
}

/**
 * Puts the keyboard back when the window gets the focus again, by the rule
 * in ./focus-return.ts: where it was while that still shows, else the shown
 * file's editor or the shown session's terminal. See docs/design.md.
 */
function FocusReturn() {
	const store = useStore();
	useEffect(() => followFocusReturn({
		dialogOpen: () => {
			const state = store.getState();
			return state.dialog !== null || state.quitRequest !== null || document.querySelector("dialog[open]") !== null;
		},
		shownEditor: () => {
			const state = store.getState();
			if (state.tab !== "file" || state.board !== null) return null;
			// The text of a file in Source or Edit, or a rendered Markdown file, which scrolls by keyboard.
			return document.querySelector<HTMLElement>("#workspace-panel .cm-content, #workspace-panel .file-viewer-rendered");
		},
		sessionShows: () => {
			const state = store.getState();
			return state.board === null && sessionOnScreen(state) !== null;
		},
		focusTerminal: () => {
			const worktree = store.getState().selection?.worktree;
			// The shown terminal hears the wish at once and takes the keyboard.
			if (worktree) wantTerminalFocus(worktree);
		},
	}), [store]);
	return null;
}

/**
 * The zoom keys, anywhere in the window. The window hears them first, before
 * a terminal or a field, so they always zoom and never reach the program in
 * a terminal. A key that is a shortcut's chord as set is the shortcut's, not
 * zoom's: on some keyboards a digit chord types a zoom key's character, as
 * Ctrl and the 6 key types Ctrl+- on AZERTY. A key pressed in a field of
 * Settings, Shortcuts is that field's, so it says why a zoom key cannot be
 * a shortcut. See docs/architecture.md, "Interface zoom".
 */
function ZoomKeys() {
	const store = useStore();
	useEffect(() => {
		const mac = isMac();
		const onKey = (event: KeyboardEvent) => {
			const step = zoomStepOf(event, store.getState, mac, () => event.target instanceof Element && event.target.closest(".shortcut-field") !== null);
			if (step === null) return;
			event.preventDefault();
			event.stopPropagation();
			void store.changeZoom(step);
		};
		window.addEventListener("keydown", onKey, { capture: true });
		return () => window.removeEventListener("keydown", onKey, { capture: true });
	}, [store]);
	return null;
}

/**
 * Copy on select in the workspace center, outside its terminals (issue 415,
 * ./copy-on-select.ts), while the setting is on. Draws nothing.
 */
function CopyOnSelect() {
	const store = useStore();
	useEffect(() => watchCopyOnSelect({
		enabled: () => store.getState().preferences.copyOnSelect,
		copy: text => void store.copyText(text),
	}), [store]);
	return null;
}

/**
 * Every part below reads the one store it is given. See docs/architecture.md.
 * `children` sit over the window, inside the store: the browser build uses
 * that for its sample dialog.
 */
export function App({ store, children }: { store: AppStore; children?: ReactNode }) {
	return (
		<StoreProvider store={store}>
			<div className="app">
				<TitleBar />
				<Body />
				<Toasts />
				<Dialogs />
				<PaletteShortcut />
				<WaitingShortcut />
				<ChopsShortcut />
				<RunChopShortcut />
				<QuickOpenShortcut />
				<SearchFilesShortcut />
				<FilesShortcut />
				<ChangesShortcut />
				<WorkspaceShortcuts />
				<ChangesReader />
				{children}
				{/* Over any other dialog: the app is about to quit. */}
				<QuitDialog />
				<TerminalViewKeeper />
				<TerminalPathDrops />
				<ChopsKeeper />
				<ThemeKeeper />
				<TerminalLookKeeper />
				<MergedNameKeeper />
				<ZoomKeys />
				<CopyOnSelect />
				<FocusReturn />
			</div>
		</StoreProvider>
	);
}
