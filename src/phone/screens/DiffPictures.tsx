import type { ReactNode } from "react";
import { DiffImages } from "../../mainview/components/DiffImages";
import { type DiffImageResult, type DiffImageSide, diffImageSides } from "../../shared/diff-images";
import { type FileChange, type FileChangeTarget, type FileChangesRequest, type FileDiffResult, sameFileChange } from "../../shared/file-changes";
import type { PhoneEngine } from "../../shared/phone/methods";
import { phonePictureTooLarge } from "../files-format";

export interface DiffPicturesProps {
	engine: PhoneEngine;
	request: FileChangesRequest;
	target: FileChangeTarget;
	listed: readonly FileChange[] | null;
	result: FileDiffResult | null;
	/** The read of one side for a diff that cannot change, as a commit's; else the worktree's changes are read. */
	fixedImage?: ((target: FileChangeTarget, side: DiffImageSide) => Promise<DiffImageResult>) | undefined;
	reloadTick: number;
	/** What shows for a binary file that is no picture. */
	fallback: ReactNode;
}

const BOTH_SIDES: readonly DiffImageSide[] = ["before", "after"];

/**
 * The pictures of a changed image on the phone, one above the other, or
 * `fallback` for any other binary file (issue 1528). Read again with the
 * file's version, and a side that could not be read once more with the
 * workspace.
 */
export function DiffPictures({ engine, request, target, listed, result, fixedImage, reloadTick, fallback }: DiffPicturesProps) {
	const file = (result?.outcome === "read" ? result.file : null) ?? listed?.find(candidate => sameFileChange(candidate, target));
	const { area, path, previousPath } = target;
	return (
		<div className="diff-pane" data-diff="pictures">
			<DiffImages
				key={`${area}\0${path}`}
				path={path}
				// With no kind known both are asked for, and one that is not there answers so.
				sides={file === undefined || file === null ? BOTH_SIDES : diffImageSides(file.kind)}
				version={file?.version ?? ""}
				layout="unified"
				read={side => fixedImage === undefined ? engine.readFileImage({ ...request, file: { area, path, previousPath }, side }) : fixedImage(target, side)}
				tooLarge={phonePictureTooLarge}
				fallback={fallback}
				retry={reloadTick}
			/>
		</div>
	);
}
