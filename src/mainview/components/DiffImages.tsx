import { type ReactNode, useEffect, useRef, useState } from "react";
import type { DiffImageResult, DiffImageSide } from "../../shared/diff-images";
import { messageOf } from "../../shared/error-message";
import { imageAddress } from "../../shared/image-files";
import type { DiffLayout } from "../../shared/layout";
import { describeImageSize } from "../file-view-format";
import { Picture, useDrawn } from "./Picture";

export interface DiffImagesProps {
	path: string;
	/** The sides the change has (`diffImageSides`). */
	sides: readonly DiffImageSide[];
	/** Changes whenever a side may hold another picture: each side is read again. */
	version: string;
	/** Unified stacks Before over After; Split sets them side by side. */
	layout: DiffLayout;
	read: (side: DiffImageSide) => Promise<DiffImageResult>;
	/** What a side over the size limit says. */
	tooLarge: (bytes: number) => string;
	/** What shows when no side is a picture, such as the binary file notice. */
	fallback: ReactNode;
	/** Goes up to read again a side that could not be read, as after the phone reconnects. */
	retry?: number | undefined;
}

type Read = Partial<Record<DiffImageSide, DiffImageResult>>;

const SIDE_LABELS: Record<DiffImageSide, string> = { before: "Before", after: "After" };

const unread = (result: DiffImageResult) => result.outcome === "failed" || result.outcome === "not-listed";

/**
 * Each side as last read. A newer version is read beside the one showing,
 * which stays until it is answered, and a late answer to an older one is
 * dropped. `again` reads once more what failed.
 */
function useSides({ sides, version, read, retry }: Pick<DiffImagesProps, "sides" | "version" | "read" | "retry">): { results: Read; again: () => void } {
	const [results, setResults] = useState<Read>({});
	const [attempt, setAttempt] = useState(0);
	const reader = useRef(read);
	reader.current = read;
	const failed = useRef(false);
	failed.current = Object.values(results).some(unread);
	const asked = sides.join(" ");
	useEffect(() => {
		let live = true;
		for (const side of asked === "" ? [] : asked.split(" ") as DiffImageSide[]) {
			reader.current(side)
				.catch((error): DiffImageResult => ({ outcome: "failed", message: `The picture was not read: ${messageOf(error)}` }))
				.then(result => {
					if (live) setResults(before => ({ ...before, [side]: result }));
				});
		}
		return () => {
			live = false;
		};
	}, [asked, version, attempt]);
	useEffect(() => {
		if (failed.current) setAttempt(before => before + 1);
	}, [retry]);
	return { results, again: () => setAttempt(before => before + 1) };
}

/** One side: its picture with its size in pixels and on disk, or a plain line saying why there is none. */
export function DiffPictureSide({ path, label, result, tooLarge, again }: { path: string; label: string | null; result: Exclude<DiffImageResult, { outcome: "absent" }>; tooLarge: DiffImagesProps["tooLarge"]; again: () => void }) {
	const image = result.outcome === "image" ? result : null;
	const address = image === null || image.data === null ? undefined : imageAddress(image.type, image.data);
	const [drawn, setDrawn] = useDrawn(address);
	const name = label === null ? path : `${path}, ${label.toLowerCase()}`;
	const notice = (text: string) => <p className="diff-picture-notice" role="status">{text}</p>;
	return (
		<figure className="diff-picture" aria-label={name}>
			{label !== null && <figcaption className="diff-picture-label">{label}</figcaption>}
			{address !== undefined && (
				<div className="picture diff-picture-box">
					<Picture address={address} alt={name} drawn={drawn} onDrawn={setDrawn} broken={notice("Could not show the picture. It may be damaged, or still being written.")} />
				</div>
			)}
			{image !== null && image.data === null && notice(tooLarge(image.bytes))}
			{result.outcome === "not-image" && notice("This version is not a picture that can be shown.")}
			{(result.outcome === "failed" || result.outcome === "not-listed") && (
				<>
					{notice(result.message)}
					<button type="button" className="button quiet diff-picture-again" onClick={again}>Try again</button>
				</>
			)}
			{image !== null && <p className="diff-picture-size">{describeImageSize(image.bytes, drawn?.broken === false ? drawn : null)}</p>}
		</figure>
	);
}

/**
 * The pictures of a changed image in its diff (issue 1528): the new one for
 * an added file, the old one for a deleted one, and both, labeled Before and
 * After, for any other change. The window's diff tabs and the phone's diff
 * screen both draw it. A side that cannot be shown says why, and the other
 * still shows.
 */
export function DiffImages({ path, sides, version, layout, read, tooLarge, fallback, retry }: DiffImagesProps) {
	const { results, again } = useSides({ sides, version, read, retry });
	if (sides.some(side => results[side] === undefined)) return <p className="diff-reading" role="status">Reading the picture</p>;
	const there = sides.flatMap(side => {
		const result = results[side]!;
		return result.outcome === "absent" ? [] : [{ side, result }];
	});
	if (!there.some(({ result }) => result.outcome === "image" || unread(result))) return fallback;
	return (
		<div className="diff-images" data-layout={layout}>
			{there.map(({ side, result }) => <DiffPictureSide key={side} path={path} label={there.length > 1 ? SIDE_LABELS[side] : null} result={result} tooLarge={tooLarge} again={again} />)}
		</div>
	);
}
