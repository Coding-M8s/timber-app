# 0005: Where are the rules for what a session request may start?

Status: decided (issue 1285).

## The question

`src/bun/terminals.ts` and `src/mainview/engine/mock-terminals.ts` each held
the checks on a request to open a session and their order. The checks of one
part of a request were already shared (`src/shared/open-request.ts`, issue
471), but each engine decided which to make, when, and what may start beside
what. They disagreed: the app refused a multiplexer with a command chop, and
the mock opened it.

## Decision

The order is in `src/shared/session-start-rules.ts`, in two steps that wait
for nothing:

1. `readSessionStart` refuses what the request alone shows cannot start, or
   says which one thing must be looked up: an arena attempt, the saved agents,
   the multiplexers, Timber, or a repository's workflows.
2. `resolveSessionStart` takes what was found and answers a plan or a
   refusal.

Each engine looks things up itself, between the two. The main process awaits
them; the mock answers at once, except for a workflow's agent, so a session is
there as soon as it is asked for. The facts carry the kind that was asked for,
and another kind throws, so a lookup an engine forgot never becomes a shell.

After the first step a request asks for at most one thing to be looked up.
That rests on the refusals of what may start beside what, so a new kind of
start has to add its own there.

Launching (the executable, `env`, resume, preview), status hooks, prompt
delivery, sleep, and kept sessions are not part of it:
[decision 0002](0002-terminal-session-lifecycle.md) keeps that lifecycle
apart. Finding the worktree stays in each engine, and in the main process it
is the last wait before the session is kept. Issue 1286 moves what gets
launched into the second step, where the plan has room for it.

## One change in the app

Every refusal the request alone decides now comes before any lookup. So a
request that is wrong in two ways, such as one naming a multiplexer that is
not saved together with a chop, is refused for what it holds, not for what
Settings lacks. Nothing that started before is refused, and nothing refused
before starts. The interface sends no such request.
