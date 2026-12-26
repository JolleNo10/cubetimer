# Repository instructions

This is the canonical, tool-neutral working agreement for agents in this repository. Codex loads it directly; Claude Code reaches it through `CLAUDE.md`, which points here. Follow any applicable nested `AGENTS.md` before changing a feature.

## Architecture and discovery

`docs/architecture/` describes the system as it exists now. Start with `docs/architecture/SYSTEM.md` and follow its **Agent loading** section to the smallest relevant document and source anchors. Load only what the task needs. Do not scan sibling features unless the change crosses a feature boundary, and stop once ownership, affected contracts, and a safe implementation are clear. Generated case, algorithm, and thumbnail datasets are not discovery anchors unless their contents or authority pipeline are in scope.

Prefer controllers, adapters, stores, components, and relevant tests as discovery anchors. Avoid loading large generated, static, or data files merely for discovery.

## Ownership and delegation

The primary agent owns requirements, design decisions, scope, and acceptance criteria. It performs only the inspection needed to establish those, then delegates implementation to an implementer, including trivial changes, unless the user explicitly overrides delegation.

Give each implementer a compact, isolated brief with the objective, relevant anchors, constraints, acceptance criteria, and verification expectations. The implementer investigates the scoped change in enough detail to implement it safely, makes the change, and performs scoped verification. It reports concise changes, verification results, and remaining issues. Reuse the implementer for follow-up fixes.

Delegate in parallel only when ownership is independent. Avoid duplicate reads and checks. The primary reviews the resulting diff and verification before one designated agent performs any commit or push. Stop for primary review before Git delivery.

## Risk and quick fixes

Use the automatic quick path for confirmed localized, low-risk changes that do not affect architecture, persistence, shared contracts, public boundaries, or cross-feature behavior. Make the smallest safe change and use only the narrowest useful verification. Do not widen into unrelated cleanup, tests, or broad checks without a concrete reason. If investigation finds broader risk, use proportionate verification and explain the change in scope.

Search `MISTAKES.md` selectively when a relevant lesson may apply. Add an entry only for a reusable lesson, recording what happened, the root cause, and prevention.

## Documentation

Implementation conforming to current architecture needs no architecture documentation update. Update current-state docs if they become incorrect; record durable architectural decisions and rejected alternatives in the affected architecture document. Do not update docs for implementation details that leave documented architecture true.

## Windows verification

On this Windows workspace, invoke Vite, Vitest, or esbuild commands (including npm test, npm run test:watch, npm run dev, and npm run build) directly in the approved host/escalated context. The Windows sandbox blocks esbuild child-process launch with `spawn EPERM` before checks start. Keep verification scoped to the requested change.

## Unrelated failures

Do not investigate or fix unrelated failures, warnings, formatting issues, or feature problems found during verification. Briefly report demonstrably unrelated failures and continue the requested scope when possible. Do not call something pre-existing unless established.

## RepoWise hooks

`.codex/hooks.json` is the active lean RepoWise configuration. The previous full-refresh configuration is saved in `.codex/hooks.repowise-full.json`; restore full behavior by replacing `hooks.json` with its contents. The RepoWise MCP configuration remains enabled.

## Implementation delivery

After verification and primary review, the designated agent commits all in-scope changes on the current branch and pushes that branch to its configured upstream by default. Run `git add`, `git commit`, and `git push` directly in the host/escalated context; do not first try state-changing Git commands in the sandbox, where repository metadata is read-only. Do not stop at an uncommitted worktree or local-only commit, and do not ask whether to commit or push unless the user explicitly opts out or the required Git operation encounters an actual authentication or authorization failure. Report the commit SHA, push result, and any residual verification failure.

