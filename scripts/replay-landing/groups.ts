// The history of main as groups of commits naming one issue, and the pairs of groups that touched one file
// (issue 1537). Pure.

/** A file in a commit. */
export interface Entry {
	mode: string;
	oid: string;
}

export interface Change {
	before: Entry | null;
	after: Entry | null;
}

export interface Commit {
	sha: string;
	parent: string | null;
	subject: string;
	files: Map<string, Change>;
}

/** The arguments of the `git log` that `parseLog` reads, oldest first. */
export const LOG_ARGS = [
	"log", "--first-parent", "--reverse", "--root", "--diff-merges=first-parent", "--raw", "-z",
	"--no-abbrev", "--no-renames", "--format=%x01%H%x00%P%x00%s",
];

const entry = (mode: string, oid: string): Entry | null => (mode === "000000" ? null : { mode, oid });

export function parseLog(log: string): Commit[] {
	return log.split("\x01").slice(1).map(record => {
		const [sha, parents, subject, ...raw] = record.split("\0");
		const files = new Map<string, Change>();
		for (let at = 0; at + 1 < raw.length; at += 2) {
			const [before, after, old, now] = raw[at]!.trim().slice(1).split(" ");
			files.set(raw[at + 1]!, { before: entry(before!, old!), after: entry(after!, now!) });
		}
		return { sha: sha!, parent: parents!.split(" ")[0] || null, subject: subject!, files };
	});
}

/** The issue a subject names: the one number after "issue", or else the one after "GH-" or "#". */
export function issueOf(subject: string): string | null {
	const numbers = (pattern: RegExp) => new Set([...subject.matchAll(pattern)].map(match => match[1]!));
	const issues = numbers(/issues? (\d+)/g);
	const found = issues.size ? issues : numbers(/(?:GH-|#)(\d+)/g);
	return found.size === 1 ? [...found][0]! : null;
}

export interface Group {
	issue: string | null;
	/** The parent of its first commit: main before it. */
	before: string | null;
	/** Its last commit. */
	last: string;
	/** Each file it touched, before its first commit and after its last. */
	files: Map<string, Change>;
}

export function groupsOf(commits: Commit[]): Group[] {
	const groups: Group[] = [];
	for (const commit of commits) {
		const issue = issueOf(commit.subject);
		const previous = groups.at(-1);
		if (issue === null || previous?.issue !== issue) {
			groups.push({ issue, before: commit.parent, last: commit.sha, files: new Map(commit.files) });
			continue;
		}
		previous.last = commit.sha;
		for (const [path, change] of commit.files) {
			previous.files.set(path, { before: previous.files.get(path)?.before ?? (previous.files.has(path) ? null : change.before), after: change.after });
		}
	}
	return groups;
}

export interface Pair {
	a: Group;
	b: Group;
	/** The files of B that A was the last to touch before it, by path order. */
	paths: string[];
}

/** The files of B by the group that last touched each. */
function earlierOf(b: Group, last: Map<string, Group>): Pair[] {
	const earlier = new Map<Group, string[]>();
	for (const path of [...b.files.keys()].sort()) {
		const a = last.get(path);
		if (a) earlier.set(a, [...(earlier.get(a) ?? []), path]);
	}
	return [...earlier].map(([a, paths]) => ({ a, b, paths }));
}

/** For each group that names an issue, the groups it came after on some file. A may name none. */
export function pairsOf(groups: Group[]): Pair[] {
	const last = new Map<string, Group>();
	const pairs: Pair[] = [];
	for (const b of groups) {
		if (b.issue !== null) pairs.push(...earlierOf(b, last));
		for (const path of b.files.keys()) last.set(path, b);
	}
	return pairs;
}
