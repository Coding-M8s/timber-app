import { type RefObject, createContext, useContext, useEffect, useMemo, useRef } from "react";
import { SETTINGS_SECTION_LABELS } from "../../shell";
import type { SettingsSection } from "../../store/state";

/**
 * How a section shows another section of the same Settings dialog in place,
 * so what was typed in every section stays. Null outside Settings, such as in
 * the setup wizard, where no link is drawn.
 */
export interface SettingsNavigation {
	show(section: SettingsSection): void;
	/** True while a section saves: the dialog cannot switch then. */
	saving: boolean;
}

export const SettingsNavigationContext = createContext<SettingsNavigation | null>(null);

/**
 * The dialog's side of `SettingsNavigationContext`: showing a section from a
 * link switches to it, unless a section is saving, and gives the focus to
 * its entry in the list (`navItem`), since the link's own panel hides.
 */
export function useSettingsNavigation(
	section: SettingsSection,
	setSection: (section: SettingsSection) => void,
	saving: boolean,
	savingCount: RefObject<number>,
	navItem: RefObject<HTMLButtonElement | null>,
): SettingsNavigation {
	const focusNav = useRef(false);
	useEffect(() => {
		if (!focusNav.current) return;
		focusNav.current = false;
		navItem.current?.focus();
	}, [section, navItem]);
	return useMemo(() => ({
		saving,
		show: (target: SettingsSection) => {
			if (savingCount.current > 0) return;
			focusNav.current = true;
			setSection(target);
		},
	}), [saving, savingCount, setSection]);
}

/** A row of buttons that show other sections of Settings, under a label. Nothing outside Settings. */
export function SettingsLinks({ label, sections }: { label: string; sections: readonly SettingsSection[] }) {
	const navigation = useContext(SettingsNavigationContext);
	if (navigation === null) return null;
	return (
		<div className="preset-row" role="group" aria-label={label}>
			<span className="field-label">{label}</span>
			{sections.map(section => (
				<button key={section} type="button" className="button quiet" disabled={navigation.saving} onClick={() => navigation.show(section)}>
					{SETTINGS_SECTION_LABELS[section]}
				</button>
			))}
		</div>
	);
}
