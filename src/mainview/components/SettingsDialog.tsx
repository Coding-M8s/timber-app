import { type ComponentType, type ReactNode, type RefObject, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { SETTINGS_NAV_FOOT, SETTINGS_NAV_GROUPS, SETTINGS_SECTION_LABELS } from "../shell";
import { useAppState, useStore } from "../store/react";
import { SETTINGS_SECTIONS, type SettingsSection } from "../store/state";
import { AboutSection } from "./settings/AboutSection";
import { AgentsSection } from "./settings/AgentsSection";
import { MultiplexersSection } from "./settings/MultiplexersSection";
import { OrchestrationSection } from "./settings/OrchestrationSection";
import { ChopsSection } from "./settings/ChopsSection";
import { EditorSection } from "./settings/EditorSection";
import { ComputersSection } from "./settings/ComputersSection";
import { PhoneSection } from "./settings/PhoneSection";
import { ShortcutsSection } from "./settings/ShortcutsSection";
import { FetchSection } from "./settings/FetchSection";
import { PullSection } from "./settings/PullSection";
import { NotificationsSection } from "./settings/NotificationsSection";
import { LayoutSection } from "./settings/LayoutSection";
import { TagsSection } from "./settings/TagsSection";
import { SettingsSavingContext } from "./settings/settings-saving";
import { SettingsNavigationContext, useSettingsNavigation } from "./settings/SettingsLinks";
import { CloseIcon, SettingsSectionIcon } from "./settings/SettingsIcons";
import { RenderingSection } from "./settings/RenderingSection";
import { MachineSection, RepositorySection } from "./settings/TimberSections";
import { TerminalSection } from "./settings/TerminalSection";
import { TimberExecutableSection } from "./settings/TimberExecutableSection";
import { SpeechSection } from "./settings/SpeechSection";
import { ThemeSection } from "./settings/ThemeSection";
import { useDialogDismiss } from "./dialog-dismiss";
import { returnFocusToOpener } from "./OperationDialog";
import { SettingsSearchField, SettingsSearchResults, useSettingsSearch } from "./settings/SettingsSearch";
import { type SearchItem, type SettingsSearchResult, takesSearchFocusKey } from "../settings-search-format";
import { followPick, searchKeyPlace } from "../settings-search-target";
import { isMac } from "../platform";

/**
 * What each section of the Settings dialog draws. A new section is an entry
 * here, in `SETTINGS_SECTIONS` (store/state.ts), and in
 * `SETTINGS_SECTION_LABELS` (shell.ts).
 */
const SECTION_VIEWS: Record<SettingsSection, ComponentType> = {
	layout: LayoutSection,
	tags: TagsSection,
	theme: ThemeSection,
	terminal: TerminalSection,
	rendering: RenderingSection,
	editor: EditorSection,
	agents: AgentsSection,
	orchestration: OrchestrationSection,
	multiplexers: MultiplexersSection,
	chops: ChopsSection,
	shortcuts: ShortcutsSection,
	phone: PhoneSection,
	computers: ComputersSection,
	speech: SpeechSection,
	notifications: NotificationsSection,
	fetch: FetchSection,
	pull: PullSection,
	about: AboutSection,
	executable: TimberExecutableSection,
	machine: MachineSection,
	repository: RepositorySection,
};

/** One section's panel, drawn always and shown only while it is the one chosen. */
function sectionPanel(candidate: SettingsSection, section: SettingsSection, id: string, labelledBy: string) {
	const View = SECTION_VIEWS[candidate];
	return (
		<div key={candidate} className="settings-panel" id={id} aria-labelledby={labelledBy} hidden={candidate !== section}>
			<View />
		</div>
	);
}

/**
 * The app's own settings, with the sections down the side. Each section saves
 * its own values with its own Save. Every section stays mounted and only the
 * one chosen shows, so what was typed in one is still there after looking at
 * another. While a section saves, the dialog cannot be closed and the
 * sections cannot be switched, so its answer is never lost.
 *
 * The list groups the sections under headings, with About on its own at
 * the foot. Each section scrolls on its own, below the list's fixed place,
 * with its Save in a bar along the bottom.
 *
 * A search at the top of the list (issue 660) finds sections and the
 * settings in them. While something is typed, what it found takes the
 * list's place; picking a result clears the search, shows its section, and
 * gives its setting the keyboard. Ctrl+F (Cmd+F on macOS) focuses it, and
 * Escape in it clears what is typed before it closes the dialog.
 *
 * Under "Timber", Executable picks which Timber the app runs, an app
 * preference like the others. The Machine and Repository sections show Timber's own
 * settings, read through Timber each time the dialog opens, in groups that
 * each save through Timber with their own Save. The app never writes
 * Timber's files itself.
 */
export function SettingsDialog({ initialSection }: { initialSection: SettingsSection }) {
	const store = useStore();
	const problem = useAppState().preferencesProblem;
	const dialog = useRef<HTMLDialogElement>(null);
	const current = useRef<HTMLButtonElement>(null);
	const idPrefix = useId();
	const titleId = `${idPrefix}-title`;
	const [section, setSection] = useState<SettingsSection>(initialSection);
	// The count is read from the ref when asked to close, because a key can arrive before the next render.
	const savingCount = useRef(0);
	const [saving, setSaving] = useState(false);

	const close = () => {
		if (savingCount.current === 0) store.closeDialog();
	};
	// Escape and a click outside ask to close, through the store, so the store stays the one that says what is open.
	const dismiss = useDialogDismiss(close, { kind: "settings", dialog, busy: saving });

	const reportSaving = useCallback((started: boolean) => {
		savingCount.current += started ? 1 : -1;
		setSaving(savingCount.current > 0);
	}, []);
	const savingContext = useMemo(() => ({ reportSaving }), [reportSaving]);


	// Opened as a modal, so the rest of the window is inert and focus stays inside. Focus starts on the section that shows.
	// Closing gives the keyboard back to what opened it, such as a repository's header after Settings... in its menu (issue 603).
	// The dialog is already out of the page when this runs, so the browser cannot do it and would leave it nowhere.
	useEffect(() => {
		const element = dialog.current;
		const opener = document.activeElement;
		if (element && !element.open) element.showModal();
		current.current?.focus();
		return () => {
			element?.close();
			if (opener instanceof HTMLElement) returnFocusToOpener(opener, document);
		};
	}, []);

	const { search, mac, blocked, pick, showSection } = useDialogSearch({ saving, section, setSection, dialog, navEntry: current });
	const navigation = useSettingsNavigation(section, showSection, saving, savingCount, current);

	const navId = (candidate: SettingsSection) => `${idPrefix}-nav-${candidate}`;
	const panelId = (candidate: SettingsSection) => `${idPrefix}-panel-${candidate}`;
	const navItem = (candidate: SettingsSection) => (
		<button
			key={candidate}
			ref={candidate === section ? current : undefined}
			type="button"
			id={navId(candidate)}
			className={candidate === section ? "settings-nav-item selected" : "settings-nav-item"}
			aria-current={candidate === section ? "page" : undefined}
			aria-controls={panelId(candidate)}
			disabled={saving && candidate !== section}
			onClick={() => setSection(candidate)}
		>
			<SettingsSectionIcon section={candidate} />
			{SETTINGS_SECTION_LABELS[candidate]}
		</button>
	);

	return (
		<dialog
			ref={dialog}
			className="dialog settings-dialog"
			aria-labelledby={titleId}
			{...dismiss}
		>
			<div className="settings-body">
				<nav className="settings-nav" aria-label="Settings sections">
					<h2 id={titleId} className="dialog-title">Settings</h2>
					<SettingsSearchField
						inputRef={search.input}
						idPrefix={idPrefix}
						text={search.text}
						results={search.results}
						active={search.active}
						mac={mac}
						onText={search.change}
						onActive={search.setActive}
						onPick={pick}
					/>
					{search.results === null
						? navList(navItem)
						: <SettingsSearchResults idPrefix={idPrefix} results={search.results} active={search.active} blocked={blocked} onActive={search.setActive} onPick={pick} />}
				</nav>
				<div className="settings-main">
					<PreferencesProblem problem={problem} />
					<SettingsSavingContext value={savingContext}>
						<SettingsNavigationContext value={navigation}>
							{SETTINGS_SECTIONS.map(candidate => sectionPanel(candidate, section, panelId(candidate), navId(candidate)))}
						</SettingsNavigationContext>
					</SettingsSavingContext>
				</div>
			</div>
			<button type="button" className="settings-close" aria-label="Close" title="Close" disabled={saving} onClick={close}>
				<CloseIcon />
			</button>
		</dialog>
	);
}

/**
 * Ctrl+F, or Cmd+F on macOS, anywhere in Settings focuses the search and
 * selects what is in it. Heard by the window first, so it works also while
 * a saving section's fields are disabled and the keyboard is nowhere.
 */
function useSearchFocusKey(dialog: RefObject<HTMLDialogElement | null>, search: RefObject<HTMLInputElement | null>, mac: boolean) {
	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (!takesSearchFocusKey(event, mac, searchKeyPlace(event.target, dialog.current))) return;
			event.preventDefault();
			event.stopPropagation();
			search.current?.focus();
			search.current?.select();
		};
		window.addEventListener("keydown", onKey, { capture: true });
		return () => window.removeEventListener("keydown", onKey, { capture: true });
	}, [dialog, search, mac]);
}

/** Saved preferences that could not be read on start, at the top of the dialog, or nothing. */
function PreferencesProblem({ problem }: { problem: string | null }) {
	if (problem === null) return null;
	return (
		<div className="sidebar-error settings-problem" role="alert">
			<p className="sidebar-error-title">Could not read the saved settings</p>
			<p className="sidebar-error-text">{problem}</p>
			<p className="sidebar-error-text">The defaults are shown. Saving a section writes them anew.</p>
		</div>
	);
}

/** The list down the side: the sections under their groups' headings, and About at the foot. */
function navList(navItem: (section: SettingsSection) => ReactNode) {
	return (
		<>
			{SETTINGS_NAV_GROUPS.map(group => (
				<div key={group.label} className="settings-nav-section">
					<p className="settings-nav-group">{group.label}</p>
					{group.sections.map(navItem)}
				</div>
			))}
			<div className="settings-nav-foot">{navItem(SETTINGS_NAV_FOOT)}</div>
		</>
	);
}

/** The search at the top of the list, as the dialog uses it: its state, Ctrl+F, and picking a result. */
function useDialogSearch({ saving, section, setSection, dialog, navEntry }: {
	saving: boolean;
	section: SettingsSection;
	setSection: (section: SettingsSection) => void;
	dialog: RefObject<HTMLDialogElement | null>;
	navEntry: RefObject<HTMLButtonElement | null>;
}) {
	const mac = useMemo(isMac, []);
	const search = useSettingsSearch();
	useSearchFocusKey(dialog, search.input, mac);
	const { blocked, pick } = useSearchPick({ saving, section, setSection, clearSearch: () => search.change(""), dialog, navEntry });
	// A link in a section to another section, which can be followed while results show: the full list comes back, so its entry can take the keyboard.
	const { change } = search;
	const showSection = useCallback((target: SettingsSection) => {
		change("");
		setSection(target);
	}, [change, setSection]);
	return { search, mac, blocked, pick, showSection };
}

/**
 * Picking a search result: unless it is blocked, the search clears, its
 * section shows, and once it does, the result's setting, or the section's
 * entry in the list for a section, takes the keyboard (`useReveal`). While
 * a section saves, a result in another section is blocked, as the other
 * entries in the list are.
 */
function useSearchPick({ saving, section, setSection, clearSearch, dialog, navEntry }: {
	saving: boolean;
	section: SettingsSection;
	setSection: (section: SettingsSection) => void;
	clearSearch: () => void;
	dialog: RefObject<HTMLDialogElement | null>;
	navEntry: RefObject<HTMLButtonElement | null>;
}) {
	// A new object each time, so picking the same result again shows it again.
	const [reveal, setReveal] = useState<Reveal | null>(null);
	useReveal(reveal, dialog, navEntry);
	const blocked = (result: SettingsSearchResult) => saving && result.section !== section;
	const pick = (result: SettingsSearchResult) => {
		if (blocked(result)) return;
		clearSearch();
		setSection(result.section);
		setReveal({ item: searchItemOf(result) });
	};
	return { blocked, pick };
}

/** What a picked result shows in its section: its label in its group, or null for the section itself. */
function searchItemOf(result: SettingsSearchResult): SearchItem | null {
	if (result.kind === "section") return null;
	return result.group === null ? { label: result.label } : { label: result.label, group: result.group };
}

/** A picked search result, to show once its section does: a setting or group heading, or null for the section itself. A new object for each pick. */
interface Reveal {
	item: SearchItem | null;
}

/**
 * Once a picked result's section shows: scroll to its setting and give it
 * the keyboard, or the section's entry in the list when nothing in the
 * section can take it. While only its group shows, or nothing yet, such as
 * while Timber reads its settings, it waits for the setting to be drawn,
 * until the person presses a key or the pointer, or picks something else.
 */
function useReveal(reveal: Reveal | null, dialog: RefObject<HTMLDialogElement | null>, navEntry: RefObject<HTMLButtonElement | null>) {
	useEffect(() => {
		const element = dialog.current;
		if (reveal === null || !element) return;
		const panel = element.querySelector(".settings-panel:not([hidden])");
		return followPick(panel, reveal.item, navEntry.current, onChange => watchPanel(element, panel!, onChange));
	}, [reveal, dialog, navEntry]);
}

/** Call `onChange` as `panel` changes, until a key or the pointer is pressed in the dialog or the answer is called. */
function watchPanel(dialog: HTMLElement, panel: Element, onChange: () => void): () => void {
	const watch = new MutationObserver(onChange);
	const stop = () => {
		watch.disconnect();
		dialog.removeEventListener("keydown", stop, true);
		dialog.removeEventListener("pointerdown", stop, true);
	};
	watch.observe(panel, { childList: true, subtree: true });
	dialog.addEventListener("keydown", stop, true);
	dialog.addEventListener("pointerdown", stop, true);
	return stop;
}
