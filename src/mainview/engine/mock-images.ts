/**
 * The mock engine's pictures: its sample bytes, and one side of a diff's
 * picture from them.
 */

import { type DiffImageResult, diffImageOf } from "../../shared/diff-images";
import { imageContentOf } from "../../shared/worktree-files";

/** A 48 by 32 PNG of stripes. */
export const STRIPES_PNG = "iVBORw0KGgoAAAANSUhEUgAAADAAAAAgCAYAAABU1PscAAAAX0lEQVR42u3WMQrAIBREwX8jz+ipLROwCARjkc6FCVjFYrYQXrU+rq9Tm++0+5WMn/+S8cuANPxrQCL+GZCK//24Y8bCw8PDayEtpIW0kBaCh4eH10JaSAtpIS10Ov4GgCryagpqmDAAAAAASUVORK5CYII=";

/** The bytes a base64 text holds. */
export const base64Bytes = (data: string): number[] => Array.from(atob(data), character => character.charCodeAt(0));

/** One side of a pretend picture from its base64, or what a file that is none answers. */
export function mockImage(path: string, data: string | undefined): DiffImageResult {
	if (data === undefined) return { outcome: "not-image" };
	const bytes = new Uint8Array(base64Bytes(data));
	return diffImageOf({ outcome: "read", path, content: imageContentOf(bytes, bytes.length) });
}
