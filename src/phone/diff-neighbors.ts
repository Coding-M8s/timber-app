import type { FileChange, FileChangeTarget } from "../shared/file-changes";
import { sameFileChange } from "../shared/file-changes";
import { listedOrder } from "../mainview/changes-format";

/**
 * Where an open diff's file is in the Changes list, and the files before and after it, for the diff's Previous file
 * and Next file buttons (issue 816). The order is the list's as drawn (`listedOrder`): a file staged and then edited
 * again is two entries, one in each group, and each is told apart by its area. Pure, so it is tested without a page.
 */
export interface FileNeighbors {
	/** The file before this one in the list, or null at the start. The list does not go round. */
	previous: FileChange | null;
	next: FileChange | null;
	/** This file's place in the list, counting from 1, and how many files the list holds. */
	position: number;
	total: number;
}

/** The neighbors of `current` in the list, or null when there is nothing to step to: the list is not read, holds one file, or no longer holds this one. */
export function fileNeighbors(files: readonly FileChange[] | null, current: FileChangeTarget): FileNeighbors | null {
	if (files === null) return null;
	const order = listedOrder(files);
	const index = order.findIndex(file => sameFileChange(file, current));
	if (index < 0 || order.length < 2) return null;
	return { previous: order[index - 1] ?? null, next: order[index + 1] ?? null, position: index + 1, total: order.length };
}

/** What stands between the two buttons, such as "2 of 7". */
export const describePosition = (neighbors: Pick<FileNeighbors, "position" | "total">) => `${neighbors.position} of ${neighbors.total}`;

/** The file a step leads to as the target the diff opens with. */
export const targetOf = (file: FileChange): FileChangeTarget => ({ area: file.area, path: file.path, previousPath: file.previousPath });
