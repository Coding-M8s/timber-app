/**
 * Review links (issue 676): `timber://review?remote=<url>&branch=<branch>&round=<n>`,
 * which point a teammate at a branch's review in their own copy of the
 * repository. Building, reading, and matching them is pure, so both the main
 * process, which receives links from the operating system, and the interface
 * can use it, and the tests need no window.
 *
 * A link is someone else's text. Only this one form is accepted, each part is
 * checked, and nothing in it is ever run: the remote only finds a listed
 * repository, the branch only finds a worktree of it, and the round only picks
 * a round the review already has.
 */

/** What a review link names. */
export interface ReviewLink {
	/** The URL of the remote the review is shared through, without credentials. */
	remote: string;
	branch: string;
	round: number;
}

/** What reading a pasted or opened link gave: the link, or why it is not one. */
export type ReviewLinkRead = { ok: true; link: ReviewLink } | { ok: false; message: string };

const REVIEW_LINK_PREFIX = "timber://review";
/** Longer than any link the app writes; a longer text is refused before it is read. */
const MAX_LINK_LENGTH = 4096;
const MAX_REMOTE_LENGTH = 2048;
const MAX_BRANCH_LENGTH = 255;
/** More rounds than any review has. */
const MAX_ROUND = 100_000;
const PARAMETERS = ["remote", "branch", "round"] as const;

/**
 * A remote URL without credentials: an http or https URL loses its user and
 * password, as a user there is usually a token; an ssh URL keeps its user,
 * such as `git`, and loses a password. Any URL loses a query and a part
 * after `#`, where a token can ride too. The scp-like form, such as
 * `git@github.com:owner/name.git`, cannot carry a password and is kept.
 */
export function withoutCredentials(remote: string): string {
	const url = urlOf(remote);
	if (url === null || !carriesSecrets(url)) return remote;
	if (isWeb(url)) url.username = "";
	url.password = "";
	url.search = "";
	url.hash = "";
	return url.toString();
}

const isWeb = (url: URL): boolean => url.protocol === "http:" || url.protocol === "https:";

/** Whether a URL has a part that can hold a secret: a password, a web login, a query, or a part after `#`. */
function carriesSecrets(url: URL): boolean {
	return url.password !== "" || (isWeb(url) && url.username !== "") || url.search !== "" || url.hash !== "";
}

/** The link for a branch's review on a remote, with the remote's credentials taken out. */
export function buildReviewLink({ remote, branch, round }: ReviewLink): string {
	const query = new URLSearchParams({ remote: withoutCredentials(remote), branch, round: String(round) });
	return `${REVIEW_LINK_PREFIX}?${query.toString()}`;
}

/** Read a link as pasted or as the operating system handed it over. Anything but the one form is refused, with why. */
export function parseReviewLink(text: string): ReviewLinkRead {
	const trimmed = text.trim();
	if (trimmed === "") return refuse("Paste a review link.");
	if (trimmed.length > MAX_LINK_LENGTH) return refuse("This is too long to be a review link.");
	// Read by hand rather than as a URL: engines differ on the host of a scheme they do not know.
	const query = /^timber:\/\/review\/?\?([^#]*)$/i.exec(trimmed);
	if (query === null) {
		if (/^timber:\/\/review\/?(?:\?[^#]*)?#/i.test(trimmed)) return refuse("This review link has a part after #, which review links never have.");
		return refuse("This is not a review link: a review link starts with timber://review?");
	}
	return readParameters(new URLSearchParams(query[1]));
}

/** The three parts of a link, each once and nothing else, each checked. */
function readParameters(parameters: URLSearchParams): ReviewLinkRead {
	const names = [...parameters.keys()];
	const unknown = names.find(name => !(PARAMETERS as readonly string[]).includes(name));
	if (unknown !== undefined) return refuse(`This review link has "${clip(unknown)}", which review links never have.`);
	for (const name of PARAMETERS) {
		const count = names.filter(found => found === name).length;
		if (count !== 1) return refuse(count === 0 ? `This review link has no ${name}.` : `This review link names its ${name} more than once.`);
	}
	const remote = parameters.get("remote") ?? "";
	const branch = parameters.get("branch") ?? "";
	const round = parameters.get("round") ?? "";
	const problem = remoteProblem(remote) ?? branchProblem(branch) ?? roundProblem(round);
	return problem === null ? { ok: true, link: { remote, branch, round: Number(round) } } : refuse(problem);
}

function refuse(message: string): ReviewLinkRead {
	return { ok: false, message };
}

/** A part of a link quoted back, kept short. */
function clip(text: string): string {
	return text.length > 40 ? `${text.slice(0, 40)}...` : text;
}

function remoteProblem(remote: string): string | null {
	// A leading dash could read as an option, were the remote ever handed to a program; links never need one.
	if (remote.length > MAX_REMOTE_LENGTH || UNSEEN.test(remote) || remote.startsWith("-") || remoteKey(remote) === null) return "This review link's remote is not a remote URL.";
	// Credentials never travel in a link: a remote that still has them was not written by Copy link.
	const url = urlOf(remote);
	if (url === null || !carriesSecrets(url)) return null;
	return url.search !== "" || url.hash !== ""
		? "This review link's remote has a part after ? or #. Review links never do."
		: "This review link's remote carries a login or a password. Review links never do.";
}

/**
 * Spaces, control characters, and characters that change how text reads
 * without showing, such as right-to-left overrides: none belongs in a
 * remote or a branch, and they could hide where a link leads.
 */
const UNSEEN = /[\s\p{Cc}\p{Cf}]/u;

/**
 * Why a branch name is not one Git would take (`git check-ref-format
 * --branch`), or null. Checked here so a link's branch is only ever compared
 * with worktrees' branches and shown, never anything else.
 */
export function branchProblem(branch: string): string | null {
	const bad = "This review link's branch is not a branch name.";
	if (branch === "" || branch.length > MAX_BRANCH_LENGTH || UNSEEN.test(branch) || /[~^:?*[\\]/.test(branch)) return bad;
	if (branch.startsWith("-") || branch.startsWith("/") || branch.endsWith("/") || branch.endsWith(".") || branch === "@") return bad;
	if (branch.includes("..") || branch.includes("//") || branch.includes("@{")) return bad;
	return branch.split("/").some(part => part.startsWith(".") || part.endsWith(".lock")) ? bad : null;
}

function roundProblem(round: string): string | null {
	if (!/^[1-9][0-9]*$/.test(round) || Number(round) > MAX_ROUND) return "This review link's round is not a round number.";
	return null;
}

/** A URL the platform can read, or null, as for the scp-like form. */
function urlOf(text: string): URL | null {
	if (!URL.canParse(text)) return null;
	return new URL(text);
}

/**
 * The scp-like form Git takes for ssh: `[user@]host:path`, where the host has
 * no slash, as in `git@github.com:owner/name.git` or `host:/srv/name.git`.
 * A one-letter host is a Windows drive, such as `C:\repos\app`, so it is a
 * folder.
 */
const SCP_LIKE = /^(?:[^@/\s]+@)?([^@/:\s\\]{2,}):(?!:|\/\/)([^\\]+)$/;
/** Hosts that ignore the case of a repository's path, so `Owner/Name` and `owner/name` are one there. */
const CASELESS_HOSTS = new Set(["github.com", "gitlab.com", "bitbucket.org"]);
const REMOTE_PROTOCOLS = new Set(["https:", "http:", "ssh:", "git:", "git+ssh:", "ssh+git:"]);

/**
 * What identifies a remote whichever way it is written: its host, in lower
 * case and without a port, and its path, without the slashes around it or a
 * `.git` ending, as written, except on hosts known to ignore its case
 * (github.com, gitlab.com, bitbucket.org), as others may tell paths apart
 * by case. So `git@github.com:owner/name.git`,
 * `ssh://git@GitHub.com:22/owner/name`, and
 * `https://github.com/owner/name.git/` are one remote. Null for a remote on
 * this machine, such as a folder or a `file://` URL, which names no shared
 * repository.
 */
export function remoteKey(remote: string): string | null {
	const scp = SCP_LIKE.exec(remote);
	let host: string;
	let path: string;
	if (scp !== null && !remote.includes("://")) {
		[, host, path] = scp as unknown as [string, string, string];
	} else {
		const url = urlOf(remote);
		if (url === null || !REMOTE_PROTOCOLS.has(url.protocol) || url.hostname === "") return null;
		host = url.hostname;
		path = decodePath(url.pathname);
	}
	const trimmed = path.replace(/^\/+/, "").replace(/\/+$/, "").replace(/\.git$/i, "").replace(/\/+$/, "");
	if (trimmed === "" || host === "") return null;
	const lower = host.toLowerCase();
	return `${lower}/${CASELESS_HOSTS.has(lower) ? trimmed.toLowerCase() : trimmed}`;
}

function decodePath(path: string): string {
	try {
		return decodeURIComponent(path);
	} catch {
		return path;
	}
}

/** Hosts whose ssh remotes have a web page at the same path. */
const WEB_HOSTS = new Set(["github.com", "gitlab.com", "bitbucket.org"]);

/**
 * The web page of a remote's repository, without credentials, a query, a part
 * after `#`, or `.git`, or null when its address has none. An http or https
 * address is its own page. An ssh one has a page only on a host known to show
 * it at the same path (github.com, gitlab.com, bitbucket.org), so a wrong
 * page is never guessed.
 */
export function remoteWebPage(remote: string): string | null {
	const bare = (path: string) => path.replace(/\/+$/, "").replace(/\.git$/i, "");
	const scp = remote.includes("://") ? null : SCP_LIKE.exec(remote);
	const url = scp === null ? urlOf(remote) : null;
	if (url !== null && isWeb(url)) return url.pathname === "/" ? url.origin : `${url.origin}${bare(url.pathname)}`;
	const [host, path] = scp !== null ? [scp[1]!, scp[2]!] : url !== null && REMOTE_PROTOCOLS.has(url.protocol) ? [url.hostname, url.pathname] : ["", ""];
	const trimmed = bare(path.replace(/^\/+/, ""));
	return trimmed === "" || !WEB_HOSTS.has(host.toLowerCase()) ? null : `https://${host.toLowerCase()}/${trimmed}`;
}

/** Whether two remote URLs name the same repository: ssh and https forms of one host and path match. */
export function sameRemote(a: string, b: string): boolean {
	const key = remoteKey(a);
	return key !== null && key === remoteKey(b);
}
