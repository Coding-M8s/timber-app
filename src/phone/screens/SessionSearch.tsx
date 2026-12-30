import type { FoundSession } from "../phone-format";
import { worktreeName } from "../phone-format";
import { SessionIcon, SessionStatusLine } from "./parts";

export const SESSION_SEARCH_LABEL = "Search sessions by name";

export const NO_SESSION_FOUND = "No session has that name.";

/**
 * What the Workspace list's search found (issue 1493), over the list: each session with its whole name, its status, and
 * where it is. A tap opens its Terminal screen.
 */
export function SessionResults({ found, onOpen }: { found: readonly FoundSession[]; onOpen: (worktreeId: string, sessionId: string) => void }) {
	return (
		<div className="scroller session-results">
			{found.length === 0 && <p className="empty" role="status">{NO_SESSION_FOUND}</p>}
			{found.map(({ session, repository, worktree }) => (
				<button key={session.id} type="button" className="row session-found" data-found-session={session.id} onClick={() => onOpen(worktree.id, session.id)}>
					<SessionIcon session={session} />
					<span className="row-text">
						<span className="row-name">{session.name}</span>
						<SessionStatusLine session={session} />
						<span className="row-detail">{repository.name} / {worktreeName(worktree)}</span>
					</span>
				</button>
			))}
		</div>
	);
}
