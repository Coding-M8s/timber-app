import { type TagColor, tagColorVariable } from "../../shared/worktree-tags";

/** A tag color as a small mark, or an empty ring for none. Always beside words that name it: a color is never told alone. */
export function TagSwatch({ color }: { color: TagColor | null }) {
	return <span className={color === null ? "tag-swatch none" : "tag-swatch"} style={color === null ? undefined : { background: tagColorVariable(color) }} aria-hidden="true" />;
}
