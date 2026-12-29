// The replay's page (issue 1537): one file that loads nothing and runs no script, in light and dark, and
// readable on a phone.
import type { Block, Excerpt } from "./excerpt";
import type { Excerpts, Named, Report, ReportCase, ReportFile } from "./report";
import type { Tally, Totals } from "./score";
import type { CaseOutcome } from "./types";

const ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" };
export const escapeHtml = (text: string) => text.replace(/[&<>"']/g, character => ENTITIES[character]!);

const CSS = `
:root{color-scheme:light dark;--bg:#fff;--fg:#1c1e21;--soft:#f3f4f6;--line:#d5d8dd;--link:#0b57d0}
@media (prefers-color-scheme:dark){:root{--bg:#16181c;--fg:#e4e6ea;--soft:#22252b;--line:#3a3f47;--link:#8ab4f8}}
*{box-sizing:border-box}
body{margin:0 auto;max-width:70rem;padding:1rem;background:var(--bg);color:var(--fg);font:15px/1.45 system-ui,sans-serif;overflow-wrap:anywhere}
a{color:var(--link)}
h1{font-size:1.4rem}h2{font-size:1.15rem;margin-top:2rem}
table{border-collapse:collapse;width:100%;table-layout:fixed}
th,td{border-bottom:1px solid var(--line);padding:.25rem .4rem;text-align:right;vertical-align:top}
th:first-child,td:first-child{text-align:left;width:40%}
details{border:1px solid var(--line);border-radius:6px;margin:.5rem 0;padding:.4rem .6rem}
summary{cursor:pointer}
pre{background:var(--soft);border-radius:4px;padding:.5rem;overflow:auto;max-height:30rem;font:12px/1.4 ui-monospace,monospace;overflow-wrap:normal}
h4,h5{margin:.6rem 0 .2rem}
nav a{display:inline-block;margin-right:.8rem}
`;

const ROWS: [string, keyof Tally][] = [["Cases", "all"], ["Right", "right"], ["of which exact", "exact"], ["of which equivalent", "equivalent"], ["Unchecked", "unchecked"], ["Wrong", "wrong"], ["of which only own headings", "ownHeadings"], ["Refused", "refused"]];

function table(head: string[], rows: (string | number)[][]): string {
	const row = (cells: (string | number)[], tag: string) => `<tr>${cells.map(cell => `<${tag}>${escapeHtml(String(cell))}</${tag}>`).join("")}</tr>`;
	return `<table>${row(head, "th")}${rows.map(cells => row(cells, "td")).join("")}</table>`;
}

/** A file is never right or unchecked by itself: it is exact, equivalent, wrong or refused. */
const FILE_ROWS: [string, keyof Tally][] = [["Files", "all"], ["Exact", "exact"], ["Equivalent", "equivalent"], ["Wrong", "wrong"], ["of which own headings", "ownHeadings"], ["Refused", "refused"]];

function tallies(title: string, tally: Totals["cases"], labels: [string, keyof Tally][]): string {
	const rows = labels.map(([label, key]) => [label, tally.all[key], tally.main[key], tally.pull[key]]);
	return `<h2>${title}</h2>${table(["", "All", "Main", "PRs"], rows)}`;
}

function codeBlock({ title, lines, more }: Block): string {
	const body = lines === null ? "<p>No file.</p>" : `<pre>${escapeHtml(lines.join("\n"))}</pre>`;
	return `<h5>${escapeHtml(title)}</h5>${body}${more > 0 ? `<p>${more} more lines</p>` : ""}`;
}

function code(excerpt: Excerpt | null | undefined): string {
	if (!excerpt) return "<p>Code left out to keep the page small.</p>";
	const places = excerpt.places.map(blocks => blocks.map(codeBlock).join("")).join("<hr>");
	return excerpt.more > 0 ? `${places}<p>${excerpt.more} more places</p>` : places;
}

function file({ path, outcome, reason, mark, rules }: ReportFile, excerpt: Excerpt | null | undefined): string {
	const said = [outcome, reason, mark, rules.length > 0 ? `rules: ${rules.join(", ")}` : undefined].filter(Boolean).join("; ");
	return `<h4>${escapeHtml(path)}</h4><p>${escapeHtml(said)}</p>${code(excerpt)}`;
}

function oneCase(each: ReportCase, excerpts: Excerpts): string {
	const said = `${each.id} (${each.kind}): ${each.outcome}${each.evidence ? `. ${each.evidence}` : ""}`;
	const files = each.files.map((one, index) => file(one, excerpts.get(each.id)?.[index])).join("");
	return `<details><summary>${escapeHtml(said)}</summary>${files}</details>`;
}

const OUTCOMES: CaseOutcome[] = ["wrong", "unchecked", "right", "refused"];

function cases(all: ReportCase[], excerpts: Excerpts): string {
	const groups = OUTCOMES.map(outcome => ({ outcome, found: all.filter(each => each.outcome === outcome) }));
	const nav = groups.map(({ outcome, found }) => `<a href="#${outcome}">${outcome} (${found.length})</a>`).join("");
	const sections = groups.map(({ outcome, found }) => `<h2 id="${outcome}">Cases: ${outcome} (${found.length})</h2>${found.map(each => oneCase(each, excerpts)).join("")}`);
	return `<nav>${nav}</nav>${sections.join("")}`;
}

function named({ left, failTogether, cases: all }: Named, excerpts: Excerpts): string {
	const leftRows = table(["Why it became no case", "Source", "Count"], left.map(row => [row.reason, row.kind, row.count]));
	const together = failTogether === null ? "<p>Not collected: run with --check.</p>"
		: failTogether.length === 0 ? "<p>None.</p>"
		: `<ul>${failTogether.map(pair => `<li>${escapeHtml(`${pair.id} (${pair.kind})`)}</li>`).join("")}</ul>`;
	return `<h2>Left out</h2>${leftRows}<h2>Clean merges that fail typecheck together</h2>${together}${cases(all, excerpts)}`;
}

export function page(report: Report, excerpts: Excerpts): string {
	const intro = [report.goal, ...(report.heldOut === null ? [] : [`Scored: ${report.scored} cases. Held out: ${report.heldOut}.`]), ...(report.note === null ? [] : [report.note])];
	const together = report.named === null && report.failingTogether !== null ? `<p>${report.failingTogether} held-out clean merges fail typecheck together.</p>` : "";
	return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Merge replay</title>
<style>${CSS}</style>
</head>
<body>
<h1>Merge replay</h1>
${intro.map(line => `<p>${escapeHtml(line)}</p>`).join("\n")}
${tallies("Cases", report.totals.cases, ROWS)}
${tallies("Files", report.totals.files, FILE_ROWS)}
${together}${report.named === null ? "" : named(report.named, excerpts)}
</body>
</html>
`;
}
