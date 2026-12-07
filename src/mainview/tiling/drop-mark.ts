// The mark that shows where a dragged tab would land.
import type { CSSProperties } from "react";
import type { DragTarget } from "./drag";

type Rect = { left: number; top: number; width: number; height: number };

/** The part of a pane's rectangle a drop on this zone takes. */
function zoneBox(rect: Rect, zone: "left" | "right" | "top" | "bottom" | "center"): Rect {
	const { left, top, width, height } = rect;
	switch (zone) {
		case "left": return { left, top, width: width / 2, height };
		case "right": return { left: left + width / 2, top, width: width / 2, height };
		case "top": return { left, top, width, height: height / 2 };
		case "bottom": return { left, top: top + height / 2, width, height: height / 2 };
		default: return { left, top, width, height };
	}
}

/** The box to draw for a target, and the label on it: a bar between tabs, or the part of a pane a drop would fill. */
export function dropMark(target: DragTarget | null): { box: CSSProperties | null; label: string | null } {
	if (!target) return { box: null, label: null };
	if (target.kind === "strip") return { box: { ...target.bar, background: "var(--focus)" }, label: null };
	return { box: zoneBox(target.rect, target.zone), label: target.zone === "center" ? null : "New split" };
}
