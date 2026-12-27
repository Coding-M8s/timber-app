import { win32 } from "node:path";
import type { ShowInFileManagerRequest, ShowInFileManagerResult } from "../shared/model";
import { type FindRepository, findListedWorktree } from "./listed-worktree";
import { startDetached } from "./open-link";
import { searchPath } from "./timber";

/** What ends every refusal to show a folder. */
const NOTHING_OPENED = "No file manager was opened.";

/**
 * The command that shows a folder in the system's file manager, as an
 * executable name plus its arguments, the folder last and whole: `xdg-open`
 * on Linux, `open` on macOS, and `explorer.exe` on Windows, with the folder
 * in Windows' own form there (`C:/work/x` becomes `C:\work\x`), since
 * Explorer opens its default folder for a path it does not read. Null
 * elsewhere. None goes through a shell.
 */
export function fileManagerCommand(platform: NodeJS.Platform, folder: string): string[] | null {
	if (platform === "linux") return ["xdg-open", folder];
	if (platform === "darwin") return ["open", folder];
	if (platform === "win32") return ["explorer.exe", win32.normalize(folder)];
	return null;
}

export interface FileManagerDependencies {
	/** The repository in the app's list, read again (see ./listed-worktree.ts). */
	findRepository: FindRepository;
	/** The repository in the app's list, perhaps from its last listing, asked first. */
	findKnownRepository: FindRepository;
	/** The operating system, as `process.platform` names it. Tests pass another. */
	platform?: NodeJS.Platform;
	/** Where the opener is looked for: the PATH the app was started with. Tests pass another. */
	path?: string;
}

/** "Show in file manager": the main process side. */
export interface FileManagerOpener {
	show(request: ShowInFileManagerRequest): Promise<ShowInFileManagerResult>;
}

/**
 * Show a worktree's folder in the file manager. Only a worktree that Timber
 * lists, in a repository in the app's list, and whose folder is there, is
 * shown. The opener runs as an executable plus the folder as one argument,
 * detached and not waited for, so its exit code, which `explorer.exe` sets to
 * 1 even when it opened the folder, is never read.
 */
export function createFileManagerOpener({ findRepository, findKnownRepository, platform = process.platform, path = searchPath(process.env) }: FileManagerDependencies): FileManagerOpener {
	async function show(request: ShowInFileManagerRequest): Promise<ShowInFileManagerResult> {
		const listed = await findListedWorktree({ known: findKnownRepository, fresh: findRepository }, request.repository, request.worktree, NOTHING_OPENED);
		if (!listed.ok) return { outcome: "failed", message: listed.message };
		const command = fileManagerCommand(platform, listed.worktree.path);
		if (command === null) return { outcome: "failed", message: `The app knows no file manager on ${platform}. ${NOTHING_OPENED}` };
		// Explorer's window is the point, so it is not started hidden.
		if (!startDetached(command, path, { hide: false })) return { outcome: "failed", message: `Could not start ${command[0]}, which shows folders on this system. Is it installed and on the PATH? ${NOTHING_OPENED}` };
		return { outcome: "shown" };
	}
	return { show };
}
