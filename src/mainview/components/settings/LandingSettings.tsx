import { useEffect, useId, useState } from "react";
import { LANDING_COLOR_DEFAULTS, LANDING_COLOR_KEYS, type LandingColorKey, type LandingColors, type LandingTone, landingInkOn } from "../../../shared/landing-colors";
import { LANDING_VIEWS, type LandingView } from "../../../shared/preferences";
import { LANDING_COLOR_TEXT, LANDING_SETTINGS_TEXT, LANDING_TEXT, describeSettingsSuggestion } from "../../landing-format";
import { useAppState, useStore } from "../../store/react";
import { ToneMark } from "../LandingCards";
import { currentLandingColors } from "../use-landing-palette";
import { ColorFields } from "./ColorFields";
import { SettingsGroup, SettingsRows } from "./SettingsSection";

/** What the Orchestration section saves for Landing (issue 1538). */
export interface LandingDraft {
	shown: boolean;
	view: LandingView;
	/** The check command of each repository, by its primary checkout. An empty one is not kept. */
	checks: Readonly<Record<string, string>>;
}

export interface LandingRepository {
	path: string;
	name: string;
}

export interface LandingSettingsViewProps {
	draft: LandingDraft;
	repositories: readonly LandingRepository[];
	/** The check each repository's files name, by its path. */
	suggestions?: Readonly<Record<string, string>>;
	/** The picked colors, which save as they are picked, without the section's Save. */
	colors?: LandingColors;
	/** Why the colors could not be saved, or null. */
	problem?: string | null;
	onColors?: (colors: LandingColors) => void;
	onEdit: (draft: LandingDraft) => void;
}

const VIEW_LABELS: Record<LandingView, string> = { list: LANDING_TEXT.list, cards: LANDING_TEXT.cards };

/** The checks without the empty ones, as they are saved. */
export const keptChecks = (checks: Readonly<Record<string, string>>): Record<string, string> =>
	Object.fromEntries(Object.entries(checks).map(([path, check]) => [path, check.trim()]).filter(([, check]) => check !== ""));

export function sameLandingDraft(one: LandingDraft, other: LandingDraft): boolean {
	const [first, second] = [keptChecks(one.checks), keptChecks(other.checks)];
	return one.shown === other.shown && one.view === other.view
		&& Object.keys(first).length === Object.keys(second).length && Object.keys(first).every(path => first[path] === second[path]);
}

function Repository({ repository, check, suggestion, disabled, onCheck }: {
	repository: LandingRepository;
	check: string;
	suggestion: string | undefined;
	disabled: boolean;
	onCheck: (check: string) => void;
}) {
	const id = useId();
	return (
		<SettingsRows>
			<div className="field">
				<fieldset className="settings-choice" disabled={disabled}>
					<span>{repository.name}</span>
					<span className="field-hint">{repository.path}</span>
					<label className="field-label" htmlFor={id}>{LANDING_TEXT.checkLabel}</label>
					<input id={id} className="field-input mono" value={check} spellCheck={false} aria-describedby={`${id}-hint`} onChange={event => onCheck(event.target.value)} />
					<span id={`${id}-hint`} className="field-hint">{LANDING_SETTINGS_TEXT.checkHint}</span>
					{suggestion !== undefined && suggestion !== check && (
						<div><button type="button" className="text-button" onClick={() => onCheck(suggestion)}>{describeSettingsSuggestion(suggestion)}</button></div>
					)}
				</fieldset>
			</div>
		</SettingsRows>
	);
}

/** The tone whose mark each color's sample shows. */
const SAMPLE_TONES: Record<LandingColorKey, LandingTone> = { good: "landed", solved: "solved", working: "testing", meets: "meets", fails: "fails", refused: "refused", needs: "needs" };

/** A picker for each color of the states, with a sample of it, and one reset. */
function LandingColorFields({ colors, disabled, problem, onColors }: { colors: LandingColors; disabled: boolean; problem: string | null; onColors: (colors: LandingColors) => void }) {
	const shown = (key: LandingColorKey) => colors[key] ?? LANDING_COLOR_DEFAULTS[key];
	const labels = Object.fromEntries(LANDING_COLOR_KEYS.map(key => [key, LANDING_COLOR_TEXT[key].label])) as Record<LandingColorKey, string>;
	const values = Object.fromEntries(LANDING_COLOR_KEYS.map(key => [key, shown(key)])) as Record<LandingColorKey, string>;
	return (
		<ColorFields
			legend={LANDING_SETTINGS_TEXT.colorsLegend}
			keys={LANDING_COLOR_KEYS}
			labels={labels}
			values={values}
			sample={key => (
				<em className="landing-sample" aria-hidden="true" data-color={key} style={{ background: shown(key), color: landingInkOn(shown(key)) }}>
					<ToneMark tone={SAMPLE_TONES[key]} />{LANDING_COLOR_TEXT[key].sample}
				</em>
			)}
			reset={{ label: LANDING_SETTINGS_TEXT.colorsReset, unchanged: Object.keys(colors).length === 0 }}
			disabled={disabled}
			hint={LANDING_SETTINGS_TEXT.colorsHint}
			problem={problem === null ? null : `Could not save the colors. ${problem}`}
			onPick={(key, color) => onColors({ ...colors, [key]: color })}
			onReset={() => onColors({})}
		/>
	);
}

/** The Landing group as drawn from its data, so it can be tested without a window. */
export function LandingSettingsView({ draft, repositories, suggestions = {}, colors = {}, problem = null, onColors = () => {}, onEdit }: LandingSettingsViewProps) {
	const hintId = useId();
	return (
		<SettingsGroup title={LANDING_SETTINGS_TEXT.group} description={LANDING_SETTINGS_TEXT.description}>
			<SettingsRows>
				<div className="field">
					<label className="check">
						<input type="checkbox" role="switch" checked={draft.shown} aria-describedby={hintId} onChange={event => onEdit({ ...draft, shown: event.target.checked })} />
						<span className="check-text">{LANDING_SETTINGS_TEXT.label}</span>
					</label>
					<span id={hintId} className="field-hint">{LANDING_SETTINGS_TEXT.hint}</span>
				</div>
				<div className="field">
					<fieldset className="settings-choice" disabled={!draft.shown} aria-describedby={`${hintId}-view`}>
						<legend className="field-label">{LANDING_TEXT.viewLabel}</legend>
						{LANDING_VIEWS.map(view => (
							<label key={view} className="check">
								<input type="radio" name="landing-view" value={view} checked={draft.view === view} onChange={() => onEdit({ ...draft, view })} />
								<span className="check-text">{VIEW_LABELS[view]}</span>
							</label>
						))}
					</fieldset>
					<span id={`${hintId}-view`} className="field-hint">{LANDING_SETTINGS_TEXT.viewHint}</span>
				</div>
				<div className="field landing-colors">
					<LandingColorFields colors={colors} disabled={!draft.shown} problem={problem} onColors={onColors} />
				</div>
			</SettingsRows>
			{repositories.map(repository => (
				<Repository
					key={repository.path}
					repository={repository}
					check={draft.checks[repository.path] ?? ""}
					suggestion={suggestions[repository.path]}
					disabled={!draft.shown}
					onCheck={check => onEdit({ ...draft, checks: { ...draft.checks, [repository.path]: check } })}
				/>
			))}
		</SettingsGroup>
	);
}

/** The group with each repository's suggested check, read while Landing is on. */
export function LandingSettings({ draft, repositories, onEdit }: Pick<LandingSettingsViewProps, "draft" | "repositories" | "onEdit">) {
	const store = useStore();
	const state = useAppState();
	const [suggestions, setSuggestions] = useState<Record<string, string>>({});
	const paths = draft.shown ? JSON.stringify(repositories.map(({ path }) => path)) : "[]";
	useEffect(() => {
		let stale = false;
		for (const path of JSON.parse(paths) as string[]) {
			void store.suggestLandingCheck(path).then(command => {
				if (!stale && command !== null) setSuggestions(before => ({ ...before, [path]: command }));
			});
		}
		return () => {
			stale = true;
		};
	}, [store, paths]);
	return (
		<LandingSettingsView
			draft={draft}
			repositories={repositories}
			suggestions={suggestions}
			colors={currentLandingColors(state)}
			problem={state.landingColorsProblem}
			onColors={colors => void store.setLandingColors(colors)}
			onEdit={onEdit}
		/>
	);
}
