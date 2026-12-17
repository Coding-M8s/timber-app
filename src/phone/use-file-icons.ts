import { useEffect, useMemo, useState } from "react";
import { type PhoneAppearance, appearanceTheme } from "./appearance";
import { useMedia } from "./use-media";

/**
 * The desktop's file and folder icons on the phone (issue 915). The lookup that picks an icon by name carries a large
 * JSON (src/mainview/file-icons.ts), so it is imported only when the Files tab first shows, as the colors of a file are.
 * Until it has loaded, or when it could not load, a row draws a blank box of the same size; a tab shown again tries again.
 */

/** The icon for a name, or null while there is none to draw. `open` is for a folder. */
export type IconLookup = (name: string, kind: "file" | "folder", open: boolean) => string | null;

/** A lookup that has no icons yet. */
export const NO_ICONS: IconLookup = () => null;

type IconModule = typeof import("../mainview/file-icons");

/** The module once it has loaded, kept for every screen of the page. */
let loaded: IconModule | null = null;

/** The lookup for the page's light or dark choice. `active` is true while the Files tab is the one shown. */
export function useFileIcons(active: boolean, appearance: PhoneAppearance): IconLookup {
	const [module, setModule] = useState<IconModule | null>(loaded);
	const shade = appearanceTheme(appearance, useMedia("(prefers-color-scheme: dark)")).appearance;
	useEffect(() => {
		if (!active || module !== null) return;
		let live = true;
		import("../mainview/file-icons").then(
			found => {
				loaded = found;
				if (live) setModule(found);
			},
			() => undefined,
		);
		return () => {
			live = false;
		};
	}, [active, module]);
	return useMemo(() => module === null ? NO_ICONS : (name, kind, open) => module.iconFor(name, kind, open, shade), [module, shade]);
}
