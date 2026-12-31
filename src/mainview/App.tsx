import { ChopsPanel, ChopsShortcut } from "./components/ChopsPanel";
import { FilesPanel, FilesShortcut } from "./components/FilesPanel";
import { ChangesList, ChangesReader, ChangesShortcut } from "./components/ChangesList";
import { SidePanelPlace, SidePanelResizer, SidePanelShortcut } from "./components/SidePanel";
import { SidePanelRail } from "./components/SidePanelRail";
import { type BodyPart, RAIL_WIDTH, bodyArrangement, panelGeometry } from "./side-panel-format";
import { Dialogs } from "./components/Dialogs";
import { PaletteShortcut } from "./components/PaletteShortcut";
import { WorkspaceShortcuts } from "./components/WorkspaceShortcuts";
import { RunChopShortcut } from "./components/RunChopDialog";
import { QuickOpenShortcut } from "./components/QuickOpenDialog";
import { SearchPanel } from "./components/SearchPanel";
import { SearchFilesShortcut } from "./components/SearchFilesDialog";
import { WaitingShortcut } from "./components/WaitingShortcut";
import { QuitDialog } from "./components/QuitDialog";
import { Sidebar } from "./components/Sidebar";
import { SidebarResizer } from "./components/SidebarResizer";
import { TimberNotice } from "./components/TimberNotice";
import { RetiredHookBanner } from "./components/RetiredHookBanner";
import { TimberUpdateBanner } from "./components/TimberUpdateBanner";
import { AppUpdateBanner } from "./components/AppUpdate";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { sameCustomThemes } from "../shared/custom-themes";
import { sameThemeChoice } from "../shared/theme";
import { TitleBar } from "./components/TitleBar";
import { ComputerScreen } from "./components/ComputerScreen";
import { keptWhileAway } from "./away-keys";
import { dialogOpen } from "./dialog-open";
import { TerminalPathDrops, TerminalViewKeeper } from "./components/TerminalPanel";
import { ChopsKeeper } from "./components/settings/ChopsSection";
import { BotsPanel } from "./components/BotsPanel";
import { WorkflowsPanel } from "./components/WorkflowsPanel";
import { ContainersPanel } from "./components/ContainersPanel";
import { Toasts } from "./components/Toasts";
import { Workspace } from "./components/Workspace";
import { StoreProvider, useAppState, useStore } from "./store/react";
import { onScreen } from "./on-screen";
import { type AppState, isRunning, sidePanelShown, sidePanelView, timberReady } from "./store/state";
import type { SidePanelView } from "../shared/layout";
import { bodyWidths, panelWidthStyle, zoomStepOf } from "./app-parts";
import type { AppStore } from "./store/store";
import { followFocusReturn } from "./focus-return";
import { wantTerminalFocus } from "./terminal-focus";
import { setTerminalAppearance } from "./terminal-look";
import { applySavedTheme } from "./theme-apply";
import { applyMergedName } from "./merged-name-apply";
import { isMac } from "./platform";
import { watchCopyOnSelect } from "./copy-on-select";
import { routeWheels } from "./wheel-routing";

function Body() {
	const store = useStore();
	const state = useAppState();
	const { timber } = state;

	if (timber === null) return lookingForTimber();
	// Nothing that depends on Timber is offered until a usable one is found.
	if (!timberReady(state)) return timberNotice({ store, state, timber });
	return readyBody();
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

/** The window's width in CSS pixels, which zoom and resizing change. */
function useWindowWidth(): number {
	const [width, setWidth] = useState(() => (typeof window === "undefined" ? 1280 : window.innerWidth));
	useEffect(() => {
		const onResize = () => setWidth(window.innerWidth);
		window.addEventListener("resize", onResize);
		return () => window.removeEventListener("resize", onResize);
	}, []);
	return width;
}

/** Below this width the stylesheet stacks the sidebar above the workspace. */
const STACKED_WIDTH = 640;

function ReadyBody() {
	const state = useAppState();
	const windowWidth = useWindowWidth();
	const shown = sidePanelShown(state);
	const { sidebarSide, sidePanelSide } = state.preferences;
	const stacked = windowWidth <= STACKED_WIDTH;
	// The sidebar is never drawn wider than half of what is beside the rail (see components/Sidebar.css).
	const sidebarWidth = Math.min(state.layout.sidebarWidth, Math.floor((windowWidth - RAIL_WIDTH) / 2));
	const place = panelGeometry(windowWidth, sidebarWidth, state.layout.chopsWidth, stacked);
	const panel = shown ? SIDE_PANELS[sidePanelView(state)]() : null;
	// The parts are put in the order they are seen, so the keyboard reaches them in that order too.
	// Keys keep each part mounted when a side changes, with whatever it holds, such as the filter.
	const parts: Record<BodyPart, ReactNode> = {
		panel: place.overlay ? null : panel,
		"panel-resizer": shown && !place.overlay ? <SidePanelResizer key="panel-resizer" /> : null,
		sidebar: <Sidebar key="sidebar" />,
		"sidebar-resizer": <SidebarResizer key="resizer" />,
		workspace: <Workspace key="workspace" />,
	};
	const left = sidePanelSide === "left";
	// While the window is too narrow for it, the panel lies on top, next to the rail, outside the body.
	const edge = [<SidePanelRail key="rail" side={sidePanelSide} />, place.overlay ? panel : null];
	return (
		<SidePanelPlace.Provider value={{ side: sidePanelSide, overlay: place.overlay }}>
			<div className={`window-body panel-${sidePanelSide}`} style={panelWidthStyle(place.width)}>
				{left && edge}
				<div className={sidebarSide === "right" ? "body sidebar-right" : "body"} style={bodyWidths(state.layout)}>
					{bodyArrangement(sidebarSide, sidePanelSide).map(part => parts[part])}
				</div>
				{!left && [...edge].reverse()}
			</div>
		</SidePanelPlace.Provider>
	);
}

function readyBody() {
	return (
		<>
			<AppUpdateBanner />
			<TimberUpdateBanner />
			<RetiredHookBanner />
			<ReadyBody />
		</>
	);
}

const SIDE_PANELS: Record<SidePanelView, () => ReactNode> = {
	files: () => <FilesPanel key="files" />,
	search: () => <SearchPanel key="search" />,
	changes: () => <ChangesList key="changes" />,
	chops: () => <ChopsPanel key="chops" />,
	bots: () => <BotsPanel key="bots" />,
	workflows: () => <WorkflowsPanel key="workflows" />,
	containers: () => <ContainersPanel key="containers" />,
};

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

/** The file tab the selected worktree shows on screen, if one does. */
function shownFileOnScreen(state: AppState) {
	const shown = onScreen(state);
	return shown.kind === "file" ? shown : null;
}

/**
 * Puts the keyboard back when the window gets the focus again, by the rule
 * in ./focus-return.ts: where it was while that still shows, else the shown
 * file's editor or the shown session's terminal. See docs/design.md.
 */
function FocusReturn() {
	const store = useStore();
	useEffect(() => followFocusReturn({
		// Over another computer's page the window has no terminal to give the keyboard to.
		dialogOpen: () => store.getState().computer !== null || dialogOpen(store.getState()),
		shownEditor: () => {
			const shown = shownFileOnScreen(store.getState());
			if (shown === null) return null;
			// The text of the shown file tab in Source or Edit, or a rendered Markdown file, which scrolls by keyboard.
			const tab = `[data-doc="${CSS.escape(shown.view.id)}"]`;
			return document.querySelector<HTMLElement>(`${tab} .cm-content, ${tab} .file-viewer-rendered`);
		},
		sessionShows: () => {
			const state = store.getState();
			return onScreen(state).kind === "session";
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
 * ./copy-on-select.ts), while the setting is on, and in file tabs only while
 * their own setting is on too (issue 997). Draws nothing.
 */
function CopyOnSelect() {
	const store = useStore();
	useEffect(() => watchCopyOnSelect({
		settings: () => store.getState().preferences,
		copy: text => void store.copyText(text),
	}), [store]);
	return null;
}

/**
 * The mouse wheel scrolls the panel under the pointer, or the one in focus,
 * and only inside an open dialog (issue 889, ./wheel-routing.ts). Draws
 * nothing.
 */
function WheelRouting() {
	useEffect(() => routeWheels(window), []);
	return null;
}

/** While the window shows another computer (issue 1649), keeps keys from this computer's shortcuts (./away-keys.ts). Draws nothing. */
function AwayKeys() {
	const store = useStore();
	useEffect(() => {
		const mac = isMac();
		const onKey = (event: KeyboardEvent) => {
			if (keptWhileAway(event, store.getState(), mac)) event.stopImmediatePropagation();
		};
		window.addEventListener("keydown", onKey, { capture: true });
		return () => window.removeEventListener("keydown", onKey, { capture: true });
	}, [store]);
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
				{/* First, so it hears a key before any shortcut does. */}
				<AwayKeys />
				<TitleBar />
				<ComputerScreen><Body /></ComputerScreen>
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
				<SidePanelShortcut view="bots" />
				<SidePanelShortcut view="workflows" />
				<SidePanelShortcut view="containers" />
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
				<WheelRouting />
			</div>
		</StoreProvider>
	);
}
