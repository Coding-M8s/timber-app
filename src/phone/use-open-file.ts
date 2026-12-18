import { type MutableRefObject, useCallback, useEffect, useRef, useState } from "react";
import type { PhoneEngine } from "../shared/phone/methods";
import type { WorktreeFileRequest, WorktreeFileResult } from "../shared/worktree-files";
import { diskTextIn } from "./edit-session";
import { type Read, useRead } from "./use-read";

/** How long after the last look at an open file answered it is looked at again. */
export const FILE_LOOK_MS = 2500;

/** How long the line saying the file was read again stays. */
const CHANGED_NOTE_MS = 6000;

/** A read of the file, and how many saves had begun or ended when it was asked for. */
export interface FileRead {
	result: WorktreeFileResult;
	saves: number;
}

export interface OpenFile {
	read: Read<FileRead>;
	/** Read again with the strip, as a pull down does. */
	load: () => void;
	/** Counts each save as it begins and as it ends, so a read from before either is known to be old. */
	saves: MutableRefObject<number>;
	/** The text changed on the desktop a moment ago and was read again. */
	changed: boolean;
}

/**
 * The text read of a file, and for a file that is a picture the read of the
 * picture too, so one answer is what the file shows: the picture's when there
 * is one, else the text's.
 */
async function readFile(engine: PhoneEngine, request: WorktreeFileRequest): Promise<WorktreeFileResult> {
	const answer = await engine.readWorktreeFile(request);
	if (answer.outcome !== "read" || answer.image === undefined) return answer;
	return engine.readImageFile(request);
}

/**
 * The file open on the File screen, kept as it is on the desktop's disk: while
 * the screen shows and the phone is connected its stamp is asked for every
 * `FILE_LOOK_MS`, and a new one reads the file again. A stamp looks only at the
 * file's metadata. Not through `watchWorktree`, which says nothing of a file Git
 * ignores, such as a `.env`; the desktop's own file tabs hear a watch of the
 * shown files instead (issue 923), which phones do not have yet. The stamp is
 * taken before each read, so a change between the two is read once more rather
 * than missed.
 */
export function useOpenFile(engine: PhoneEngine, { repository, worktree, path }: WorktreeFileRequest, connected: boolean, reloadTick: number): OpenFile {
	const stamp = useRef<string | null>(null);
	const saves = useRef(0);
	const run = useCallback(async (): Promise<FileRead> => {
		const request = { repository, worktree, path };
		const asked = saves.current;
		stamp.current = await engine.readFileStamp(request).catch(() => null);
		return { result: await readFile(engine, request), saves: asked };
	}, [engine, repository, worktree, path]);
	const [read, load, loadQuiet] = useRead(run);
	// Read again with the workspace, with the strip, as the File screen did before editing (issue 915).
	useEffect(load, [load, reloadTick]);

	useEffect(() => {
		if (!connected) return;
		let timer: ReturnType<typeof setTimeout>;
		let live = true;
		const look = async () => {
			const moved = await stampMoved(engine, { repository, worktree, path }, stamp, document.visibilityState === "visible");
			if (live && moved) loadQuiet();
			if (live) timer = setTimeout(() => void look(), FILE_LOOK_MS);
		};
		timer = setTimeout(() => void look(), FILE_LOOK_MS);
		return () => {
			live = false;
			clearTimeout(timer);
		};
	}, [engine, repository, worktree, path, connected, loadQuiet]);

	return { read, load, saves, changed: useChangedNote(read.result) };
}

/**
 * Whether the file's stamp is now another than the one its last read took.
 * Asked only while the page shows and once a read took a stamp; the stamp is
 * compared after the answer, as a read meanwhile takes a new one.
 */
export async function stampMoved(engine: Pick<PhoneEngine, "readFileStamp">, request: WorktreeFileRequest, stamp: { readonly current: string | null }, visible: boolean): Promise<boolean> {
	if (!visible || stamp.current === null) return false;
	const now = await engine.readFileStamp(request).catch(() => null);
	return now !== null && now !== stamp.current;
}

/** Whether the text on disk changed a moment ago by someone else's hand: a read with another text than the one before, with no save between them. */
function useChangedNote(read: FileRead | null): boolean {
	/** The read that brought another text, while the line about it stays. */
	const [changed, setChanged] = useState<FileRead | null>(null);
	const before = useRef<FileRead | null>(null);
	useEffect(() => {
		const earlier = before.current;
		before.current = read;
		if (earlier === null || read === null || earlier.saves !== read.saves) return;
		const text = diskTextIn(read.result);
		if (text === null || text === diskTextIn(earlier.result)) return;
		setChanged(read);
	}, [read]);
	useEffect(() => {
		if (changed === null) return;
		const timer = setTimeout(() => setChanged(null), CHANGED_NOTE_MS);
		return () => clearTimeout(timer);
	}, [changed]);
	return changed !== null;
}
