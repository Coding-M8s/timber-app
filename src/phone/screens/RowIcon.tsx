import { FileIcon } from "../../mainview/components/FileIcon";

/** A row's icon from the desktop's set, or a blank box of the same size while there is none (not loaded yet, or it could not load). */
export function RowIcon({ icon }: { icon: string | null }) {
	return icon === null ? <span className="row-icon" aria-hidden="true" /> : <FileIcon className="row-icon" icon={icon} />;
}
