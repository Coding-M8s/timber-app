/*
 * Where an icon is served. Apart from file-icons.ts so that a page which only
 * draws icons (the phone page) never loads that file's lookup tables, which
 * are a large JSON.
 */

import { FILE_ICONS_PATH } from "../shared/file-icons-path";

/** Where the app serves an icon: among its own assets, so nothing is fetched from the network. */
export function fileIconUrl(icon: string): string {
	return `/${FILE_ICONS_PATH}/${encodeURIComponent(icon)}.svg`;
}
