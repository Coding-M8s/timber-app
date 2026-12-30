// The check command a repository's own files name (issue 1538). Pure.
import { isFields } from "./timber-record";

/** The files at a repository's root that the suggestion looks for, by name. */
export const CHECK_FILES = [
	"package.json", "bun.lock", "bun.lockb", "pnpm-lock.yaml", "yarn.lock", "Cargo.toml", "go.mod", "pyproject.toml", "pytest.ini", "tox.ini", "composer.json", "Makefile",
] as const;

export type CheckFile = (typeof CHECK_FILES)[number];
/** The text of each file that is there. */
export type CheckFiles = Partial<Record<CheckFile, string>>;

/** A JSON file's `scripts.test`, or null when there is none to read. */
function testScript(text: string | undefined): unknown {
	try {
		const parsed: unknown = JSON.parse(text ?? "");
		return isFields(parsed) && isFields(parsed.scripts) ? parsed.scripts.test : null;
	} catch {
		return null;
	}
}

/** What `npm init` writes in the place of a test. */
const NO_TEST = "no test specified";

/** The package manager whose lock file is there runs package.json's test script. */
function packageCheck(files: CheckFiles): string | null {
	const script = testScript(files["package.json"]);
	const written = typeof script === "string" ? script : "";
	if (written.trim() === "" || written.includes(NO_TEST)) return null;
	if (files["bun.lock"] !== undefined || files["bun.lockb"] !== undefined) return "bun run test";
	if (files["pnpm-lock.yaml"] !== undefined) return "pnpm test";
	return files["yarn.lock"] !== undefined ? "yarn test" : "npm test";
}

const usesPytest = (files: CheckFiles): boolean => [files["pyproject.toml"], files["pytest.ini"], files["tox.ini"]].some(text => text?.includes("pytest") === true);

const composerCheck = (files: CheckFiles): boolean => Boolean(testScript(files["composer.json"]));

/** A check command for a repository with these files, or null when they name none. */
export function suggestedCheck(files: CheckFiles): string | null {
	const fromPackage = packageCheck(files);
	if (fromPackage !== null) return fromPackage;
	if (files["Cargo.toml"] !== undefined) return "cargo test";
	if (files["go.mod"] !== undefined) return "go test ./...";
	if (usesPytest(files)) return "pytest";
	if (composerCheck(files)) return "composer test";
	// A target, and not a variable of the name (`test := x`).
	return /^test\s*:(?!=)/m.test(files.Makefile ?? "") ? "make test" : null;
}
