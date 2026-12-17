import { fileIconUrl } from "../file-icon-url";

/**
 * A file's or folder's icon before its name, from ../file-icon-url.ts, in the
 * Files panel and the Changes list. It is decorative: the name beside it
 * says what the row is. The box keeps its size while the SVG loads, and the
 * row, not the image, is what a drag picks up.
 */
export function FileIcon({ icon, className }: { icon: string; className: string }) {
	return <img className={className} src={fileIconUrl(icon)} alt="" aria-hidden="true" width={16} height={16} loading="lazy" decoding="async" draggable={false} />;
}
