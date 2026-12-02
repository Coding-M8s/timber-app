import { type RefObject, createContext, useContext, useEffect, useId } from "react";

/** What a section tells the dialog about its saving. */
interface SettingsSaving {
	/** That it is saving, so the dialog keeps itself open until the answer is in. */
	reportSaving(started: boolean): void;
	/** That what was typed or chosen in its `form` is saved, so a click outside the dialog closes it again. */
	reportSaved(form: HTMLFormElement | null): void;
	/** Whether its draft, under `key`, differs from what is saved, made with keys or buttons as much as by typing. */
	reportUnsaved(key: string, unsaved: boolean): void;
}

export const SettingsSavingContext = createContext<SettingsSaving>({ reportSaving: () => {}, reportSaved: () => {}, reportUnsaved: () => {} });

/** Tells the dialog when what was typed or chosen in `form` is saved, so it no longer counts as unsaved input. */
export function useReportSaved(form: RefObject<HTMLFormElement | null>, saved: boolean): void {
	const { reportSaved } = useContext(SettingsSavingContext);
	useEffect(() => {
		if (saved) reportSaved(form.current);
	}, [saved, reportSaved, form]);
}

/** Tells the dialog while a section's draft is not saved, so a click outside leaves Settings open. */
export function useReportUnsaved(unsaved: boolean): void {
	const { reportUnsaved } = useContext(SettingsSavingContext);
	const key = useId();
	useEffect(() => {
		reportUnsaved(key, unsaved);
		return () => reportUnsaved(key, false);
	}, [key, unsaved, reportUnsaved]);
}
