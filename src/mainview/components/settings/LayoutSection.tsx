import { useId } from "react";
import { AGENT_CHIPS_PLACES, type AgentChipsPlace, PLAN_LIMITS_PLACES, type PlanLimitsPlace, type Preferences, SIDEBAR_SIDES } from "../../../shared/preferences";
import { reviewTextSizeChoices } from "../../../shared/review-text-size";
import { zoomChoices, zoomLabel } from "../../../shared/zoom";
import { REMEMBER_DIALOGS_TEXT } from "../../dialog-memory-format";
import { FILES_IGNORED_LABEL } from "../../files-panel-format";
import { COMMIT_DETAILS_LABEL } from "../../commit-graph-format";
import { AGENT_STATUS_LABEL, SIDEBAR_SIDE_LABELS } from "../../shell";
import { useAppState, useStore } from "../../store/react";
import { WORKTREE_SORTS } from "../../../shared/row-sort";
import { rowArrangementOf } from "../../../shared/sidebar-state";
import { ROW_SETTINGS_TEXT, SORT_LABELS } from "../../row-sort-format";
import { SidePanelOrderField } from "./SidePanelOrderField";
import { SIDE_PANEL_SIDE_LABEL } from "../../side-panel-format";
import { SIDE_PANEL_SIDES, type SidePanelSide, type SidebarSide } from "../../../shared/preferences";
import { PlanLimitsColorFields } from "./PlanLimitsColorFields";
import { SettingsGroup, SettingsRows, SettingsSection, useDraftSection } from "./SettingsSection";

/** The words of each place the plan limits can show. */
const PLAN_LIMITS_PLACE_LABELS: Record<PlanLimitsPlace, string> = { "title-bar": "In the title bar", sidebar: "At the foot of the sidebar" };

/** The words of each place the title bar's agent status can show (issues 783 and 887). */
const AGENT_CHIPS_PLACE_LABELS: Record<AgentChipsPlace, string> = { "after-name": "After the name", right: "Top right" };

/** The label of the copy on select switch, also what the Settings search finds. */
const COPY_ON_SELECT_LABEL = "Copy text when it is selected";

/** The label of the switch for copy on select in file tabs (issue 997), also what the Settings search finds. */
const COPY_ON_SELECT_IN_FILES_LABEL = "Copy text when it is selected in file tabs";

/** The preferences Layout sets. */
type LayoutChoice = Pick<Preferences, "sidebarSide" | "agentChipsPlace" | "planLimitsPlace" | "showIgnoredFiles" | "focusAfterStartWork" | "copyOnSelect" | "copyOnSelectInFiles" | "zoom" | "reviewTextSize" | "rememberDialogs">;

/** Whether any choice in the draft differs from what is saved, so there is something to save. */
function differsFromSaved(draft: Partial<LayoutChoice>, saved: Preferences): boolean {
	return Object.entries(draft).some(([key, value]) => value !== saved[key as keyof LayoutChoice]);
}

/**
 * A small drawing of the window's arrangement, left to right: the sidebar,
 * the workspace, the side panel, and its rail of buttons (issue 757).
 */
function ArrangementDrawing({ sidebar, panel }: { sidebar: SidebarSide; panel: SidePanelSide }) {
	const fromLeft = panel === "left"
		? (sidebar === "left" ? ["rail", "panel", "sidebar", "workspace"] : ["rail", "panel", "workspace", "sidebar"])
		: (sidebar === "left" ? ["sidebar", "workspace", "panel", "rail"] : ["workspace", "sidebar", "panel", "rail"]);
	return (
		<span className="settings-arrangement" aria-hidden="true">
			{fromLeft.map(part => <span key={part} className={`settings-arrangement-${part}`} />)}
		</span>
	);
}

/**
 * Side panel side: Left or Right, under Sidebar side. Unlike the rest of
 * Layout it is saved at once, as the rail's menu and the palette save it,
 * so all three are the one setting. The drawing follows Sidebar side as
 * chosen, before it is saved.
 */
function SidePanelSideField({ sidebarSide }: { sidebarSide: SidebarSide }) {
	const store = useStore();
	const { sidePanelSide } = useAppState().preferences;
	const hintId = useId();
	return (
		<fieldset className="settings-choice" aria-describedby={hintId}>
			<legend className="field-label">{SIDE_PANEL_SIDE_LABEL}</legend>
			{SIDE_PANEL_SIDES.map(option => (
				<label key={option} className="check">
					<input type="radio" name="side-panel-side" value={option} checked={sidePanelSide === option} onChange={() => void store.savePreferences({ sidePanelSide: option })} />
					<span className="check-text">{SIDEBAR_SIDE_LABELS[option]}</span>
				</label>
			))}
			<ArrangementDrawing sidebar={sidebarSide} panel={sidePanelSide} />
			<span id={hintId} className="field-hint">
				Where Files, Changes, Chops, Bots, Workflows, and Containers open, with their strip of buttons at the window's edge. Applied at once.
				{sidebarSide === sidePanelSide && " On the sidebar's side, the panel sits between the window's edge and the sidebar."}
			</span>
		</fieldset>
	);
}

/** Dialogs: whether each opens where it was left (issue 838). */
function DialogsGroup({ rememberDialogs, choose }: Pick<LayoutChoice, "rememberDialogs"> & { choose(next: Partial<LayoutChoice>): void }) {
	return (
		<SettingsGroup title={REMEMBER_DIALOGS_TEXT.group}>
			<SettingsRows>
				<label className="check">
					<input type="checkbox" checked={rememberDialogs} onChange={event => choose({ rememberDialogs: event.target.checked })} />
					<span className="check-text">
						{REMEMBER_DIALOGS_TEXT.label}
						<span className="check-hint">{REMEMBER_DIALOGS_TEXT.hint}</span>
					</span>
				</label>
			</SettingsRows>
		</SettingsGroup>
	);
}

/** Worktree rows: how they are grouped and sorted (issue 1635), saved at once, as the sidebar's menu saves them. */
function WorktreeRowsGroup() {
	const store = useStore();
	const { groupByTag, sort } = rowArrangementOf(useAppState().preferences);
	const sortHintId = useId();
	return (
		<SettingsGroup title={ROW_SETTINGS_TEXT.group}>
			<SettingsRows>
				<label className="check">
					<input type="checkbox" checked={groupByTag} onChange={event => void store.setRowArrangement({ groupByTag: event.target.checked })} />
					<span className="check-text">
						{ROW_SETTINGS_TEXT.groupByTag}
						<span className="check-hint">Each tag's rows sit together, in the order of the tags.</span>
					</span>
				</label>
				<fieldset className="settings-choice" aria-describedby={sortHintId}>
					<legend className="field-label">{ROW_SETTINGS_TEXT.sort}</legend>
					{WORKTREE_SORTS.map(option => (
						<label key={option} className="check">
							<input type="radio" name="worktree-sort" value={option} checked={sort === option} onChange={() => void store.setRowArrangement({ sort: option })} />
							<span className="check-text">{SORT_LABELS[option]}</span>
						</label>
					))}
					<span id={sortHintId} className="field-hint">
						Rows can be dragged only in My order. Applies to every repository and to the phone. Applied at once.
					</span>
				</fieldset>
			</SettingsRows>
		</SettingsGroup>
	);
}

/** Changes: the commit card's switch (issue 1214), saved at once, as Side panel side is. */
function CommitDetailsSwitch() {
	const store = useStore();
	const { commitDetailsOnHover } = useAppState().preferences;
	return (
		<label className="check">
			<input type="checkbox" checked={commitDetailsOnHover} onChange={event => void store.setCommitDetailsOnHover(event.target.checked)} />
			<span className="check-text">
				{COMMIT_DETAILS_LABEL}
				<span className="check-hint">
					Resting on a commit of the graph, or moving to it with the keyboard, shows its message, author, date, and branches and tags in a card, and a click lists only its files. Off, a click shows the details above the files. Applied at once.
				</span>
			</span>
		</label>
	);
}

/**
 * Workspace: copy on select (issue 415), and under it copy on select in file
 * tabs (issue 997), which only counts, and can only be changed, while copy
 * on select is on.
 */
function CopyOnSelectGroup({ copyOnSelect, copyOnSelectInFiles, choose }: Pick<LayoutChoice, "copyOnSelect" | "copyOnSelectInFiles"> & { choose(next: Partial<LayoutChoice>): void }) {
	return (
		<SettingsGroup title="Workspace">
			<SettingsRows>
				<label className="check">
					<input type="checkbox" checked={copyOnSelect} onChange={event => choose({ copyOnSelect: event.target.checked })} />
					<span className="check-text">
						{COPY_ON_SELECT_LABEL}
						<span className="check-hint">
							Selecting text with the mouse in a terminal, a diff, the Pull request tab, or the Review tab copies it when the button is released. Never while a program in the terminal takes the mouse, such as Claude Code or Codex, which copy by themselves: Shift+drag copies there. The copy keys work either way.
						</span>
					</span>
				</label>
				<label className="check">
					<input type="checkbox" checked={copyOnSelectInFiles} disabled={!copyOnSelect} onChange={event => choose({ copyOnSelectInFiles: event.target.checked })} />
					<span className="check-text">
						{COPY_ON_SELECT_IN_FILES_LABEL}
						<span className="check-hint">
							Also copy what is selected in a file tab: Edit, and a Markdown file's Rendered and Source. Off, selecting a word in Edit and pasting over it replaces it with what was copied before. Only while copying text when it is selected is on.
						</span>
					</span>
				</label>
			</SettingsRows>
		</SettingsGroup>
	);
}

/**
 * Where the window's parts go, how large they are drawn, what the Files view
 * lists, what Start work shows, and whether selecting copies, in groups:
 * Window (the side of the sidebar and of the side panel, the order of the
 * side panel's buttons, where the title
 * bar's agent status shows, the zoom, and the Review tab's text size), Worktree
 * rows (how the sidebar groups and sorts them, issue 1635), Plan limits
 * (where they show), Files (ignored files), Changes (the sections at the
 * Changes view's foot), Issues board (whether Start
 * work shows the new worktree), and Workspace (copy on select, issue 415,
 * and in file tabs, issue 997), and Dialogs (whether they open where they
 * were left, issue 838).
 */
export function LayoutSection() {
	const saved = useAppState().preferences;
	// The draft holds only what the person changed, each over what is saved. The zoom keys
	// save the zoom while Settings is open, so a draft of every choice would put it back on Save.
	const { draft, save, change, commit } = useDraftSection<Partial<LayoutChoice>>({});
	const {
		sidebarSide: side, agentChipsPlace: chipsPlace, planLimitsPlace: place, showIgnoredFiles: showIgnored,
		focusAfterStartWork: focusAfterStart, copyOnSelect, copyOnSelectInFiles, zoom, reviewTextSize, rememberDialogs,
	}: LayoutChoice = { ...saved, ...draft };
	const chipsHintId = useId();
	const zoomId = useId();
	const zoomHintId = useId();
	const reviewTextId = useId();
	const reviewTextHintId = useId();
	// A choice put back to what is saved leaves the draft, so it follows what is saved again.
	const choose = (next: Partial<LayoutChoice>) => change(current => {
		const merged: Partial<LayoutChoice> = { ...current, ...next };
		return Object.fromEntries(Object.entries(merged).filter(([key, value]) => value !== saved[key as keyof LayoutChoice]));
	});

	return (
		<SettingsSection
			title="Layout"
			description="How the window is laid out, how the sidebar groups and sorts worktrees, where the plan limits show, what the Files view lists, whether a commit in the graph shows its details on hover, what Start work shows, and whether selecting text copies it, saved in the app's settings file."
			save={save}
			canSave={differsFromSaved(draft, saved)}
			onSave={() => void commit(draft)}
		>
			<SettingsGroup title="Window" description="Where the sidebar, the side panel, and the agent status sit, how large everything is drawn, and how large the Review tab's text is.">
				<SettingsRows>
					<fieldset className="settings-choice">
						<legend className="field-label">Sidebar side</legend>
						{SIDEBAR_SIDES.map(option => (
							<label key={option} className="check">
								<input type="radio" name="sidebar-side" value={option} checked={side === option} onChange={() => choose({ sidebarSide: option })} />
								<span className="check-text">{SIDEBAR_SIDE_LABELS[option]}</span>
							</label>
						))}
					</fieldset>
					<SidePanelSideField sidebarSide={side} />
					<SidePanelOrderField />
					<fieldset className="settings-choice" aria-describedby={chipsHintId}>
						<legend className="field-label">{AGENT_STATUS_LABEL}</legend>
						{AGENT_CHIPS_PLACES.map(option => (
							<label key={option} className="check">
								<input type="radio" name="agent-chips-place" value={option} checked={chipsPlace === option} onChange={() => choose({ agentChipsPlace: option })} />
								<span className="check-text">{AGENT_CHIPS_PLACE_LABELS[option]}</span>
							</label>
						))}
						<span id={chipsHintId} className="field-hint">
							Where the title bar says how many agents need you, are done, or are working: right after the repository and branch, or at the right of the title bar.
						</span>
					</fieldset>
					<div className="field">
						<label className="field-label" htmlFor={zoomId}>Zoom</label>
						<select id={zoomId} className="field-input" aria-describedby={zoomHintId} value={String(zoom)} onChange={event => choose({ zoom: Number(event.target.value) })}>
							{zoomChoices(saved.zoom).map(choice => <option key={choice} value={String(choice)}>{zoomLabel(choice)}</option>)}
						</select>
						<span id={zoomHintId} className="field-hint">
							Raise it when text is too small because the app does not follow the scale of your display, as can happen on Linux under Wayland.
						</span>
					</div>
					<div className="field">
						<label className="field-label" htmlFor={reviewTextId}>Review text size</label>
						<select id={reviewTextId} className="field-input" aria-describedby={reviewTextHintId} value={String(reviewTextSize)} onChange={event => choose({ reviewTextSize: Number(event.target.value) })}>
							{reviewTextSizeChoices(saved.reviewTextSize).map(choice => <option key={choice} value={String(choice)}>{zoomLabel(choice)}</option>)}
						</select>
						<span id={reviewTextHintId} className="field-hint">
							Only the Review tab: its findings, questions, verification, score, and buttons, on top of the zoom. Nothing else changes size.
						</span>
					</div>
				</SettingsRows>
			</SettingsGroup>
			<WorktreeRowsGroup />
			<SettingsGroup title="Plan limits" description="Where each agent's 5-hour plan limit shows. Turn an agent's limits on or off in Agents.">
				<SettingsRows>
					<fieldset className="settings-choice">
						<legend className="field-label">Where the limits show</legend>
						{PLAN_LIMITS_PLACES.map(option => (
							<label key={option} className="check">
								<input type="radio" name="plan-limits-place" value={option} checked={place === option} onChange={() => choose({ planLimitsPlace: option })} />
								<span className="check-text">{PLAN_LIMITS_PLACE_LABELS[option]}</span>
							</label>
						))}
					</fieldset>
					<PlanLimitsColorFields />
				</SettingsRows>
			</SettingsGroup>
			<SettingsGroup title="Files">
				<SettingsRows>
					<label className="check">
						<input type="checkbox" checked={showIgnored} onChange={event => choose({ showIgnoredFiles: event.target.checked })} />
						<span className="check-text">
							{FILES_IGNORED_LABEL}
							<span className="check-hint">
								The Files view and quick open list what Git ignores, such as node_modules, dimmed and labeled Ignored. A folder is read only when you open it.
							</span>
						</span>
					</label>
				</SettingsRows>
			</SettingsGroup>
			<SettingsGroup title="Changes">
				<SettingsRows>
					<CommitDetailsSwitch />
				</SettingsRows>
			</SettingsGroup>
			<SettingsGroup title="Issues board">
				<SettingsRows>
					<label className="check">
						<input type="checkbox" checked={focusAfterStart} onChange={event => choose({ focusAfterStartWork: event.target.checked })} />
						<span className="check-text">
							Show the new worktree after Start work
							<span className="check-hint">
								On, Start work selects the new worktree, shows its Workspace tab, and gives its terminal the keyboard. Off, the board stays open and the worktree, its setup, and its agent start in the background.
							</span>
						</span>
					</label>
				</SettingsRows>
			</SettingsGroup>
			<CopyOnSelectGroup copyOnSelect={copyOnSelect} copyOnSelectInFiles={copyOnSelectInFiles} choose={choose} />
			<DialogsGroup rememberDialogs={rememberDialogs} choose={choose} />
		</SettingsSection>
	);
}
