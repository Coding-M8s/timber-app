import type { GroupDropMark, RepositoryDropMark } from "../sidebar-groups";

/** A repository being dragged, and where it would land. */
export type RepositoryDrag = { path: string; place: { group: string | null; before: string | null } };

/** A group being dragged. Only which one matters to its own marks. */
export type GroupDrag = { id: string };

/** The marks on a repository's section: that it is the one dragged, and the line where a dragged one would land beside it. */
export function repositoryMarks(path: string, drag: RepositoryDrag | null, dropMark: RepositoryDropMark | null): string[] {
	return [
		drag?.path === path ? "dragging" : "",
		dropMark?.kind === "repository" && dropMark.path === path ? `drop-${dropMark.side}` : "",
	].filter(Boolean);
}

/** The marks a dragged group leaves on a group's section: a line beside it, or a ring around it for going inside or being refused. */
function groupDragMarks(id: string, groupDrag: GroupDrag | null, groupMark: GroupDropMark | null): string[] {
	if (groupMark?.id !== id) return [groupDrag?.id === id ? "dragging" : ""];
	const mark = groupMark.kind === "line" ? `drop-${groupMark.side}` : `drop-${groupMark.kind}`;
	return [groupDrag?.id === id ? "dragging" : "", mark];
}

/** The marks a dragged repository leaves on a group's section: a ring when it lands at the group's end, a line when above it. */
function repositoryDragMarks(id: string, dropMark: RepositoryDropMark | null): string[] {
	if (dropMark === null || dropMark.kind === "repository" || dropMark.group !== id) return [];
	return [dropMark.kind === "into" ? "drop-into" : "drop-before"];
}

/** The class of a group's section, with the marks of whatever is dragged over or beside it. */
export function groupSectionClass(id: string, groupDrag: GroupDrag | null, groupMark: GroupDropMark | null, dropMark: RepositoryDropMark | null): string {
	return ["repository-group", ...groupDragMarks(id, groupDrag, groupMark), ...repositoryDragMarks(id, dropMark)].filter(Boolean).join(" ");
}

/** The name field in the sidebar: for a new group, maybe with a repository to put in it or a group to make it inside, or to rename a group. */
export type Naming = { kind: "new"; repository?: string; parent?: string } | { kind: "rename"; id: string };

/** Where the keyboard goes back to once naming ends: a group's header, a repository's header, the header of a group or the nearest one around it that is drawn, or New group. */
export type NamingOpener = { kind: "group" | "repository" | "around" | "new-group"; key: string };

/** Where naming started, so the keyboard can go back there: the group renamed, or the repository or the parent group a new group was named for. */
export function namingOpenerOf(was: Naming | null): NamingOpener {
	if (was?.kind === "rename") return { kind: "group", key: was.id };
	if (was?.kind === "new" && was.repository !== undefined) return { kind: "repository", key: was.repository };
	if (was?.kind === "new" && was.parent !== undefined) return { kind: "around", key: was.parent };
	return { kind: "new-group", key: "" };
}
