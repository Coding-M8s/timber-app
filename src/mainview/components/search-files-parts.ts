import { isWholeWordKey } from "../search-files-format";
import { type QuickOpenStep, quickOpenStep } from "./quick-open-parts";

/** What a key in search in files' box does: switch whole words, move the highlight, open the highlighted line, or nothing (the field keeps it). */
export type SearchBoxStep = { kind: "whole-word" } | QuickOpenStep;

/** What a key pressed in the box does: Alt+W switches whole words (`isWholeWordKey`), the rest as in quick open (`quickOpenStep`). Pure. */
export function searchBoxStep(event: Parameters<typeof quickOpenStep>[0] & { code: string }, query: string, count: number, current: number): SearchBoxStep {
	return isWholeWordKey(event) ? { kind: "whole-word" } : quickOpenStep(event, query, count, current);
}
