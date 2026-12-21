import type { FileOpensIn } from "../shared/preferences";

/** The words for the Opening a file setting (issue 910), for Settings, Editor and the Settings search. */
export const FILE_OPENS_TEXT = {
	group: "Opening a file",
	legend: "A file opened by a single click or from quick open",
	hint: "Applies to Files, Changes, a commit's files, quick open, search in files, and links in a terminal. A double click always keeps the tab, and a file that already has a tab shows that tab. Applied at once.",
} as const;

export const FILE_OPENS_LABELS: Readonly<Record<FileOpensIn, string>> = {
	preview: "Replace the preview tab",
	tab: "Always open a new tab",
};
