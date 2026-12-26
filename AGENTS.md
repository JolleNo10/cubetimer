# Repository instructions

This is the canonical, tool-neutral working agreement for agents in this repository. Follow any applicable nested `AGENTS.md` before changing a feature.

## Architecture and discovery

`docs/architecture/` describes the system as it exists now. Start with `docs/architecture/SYSTEM.md` and follow its **Agent loading** section to the smallest relevant document and source anchors. Load only what the task needs. Do not scan sibling features unless the change crosses a feature boundary, and stop once ownership, affected contracts, and a safe implementation are clear. Generated case, algorithm, and thumbnail datasets are not discovery anchors unless their contents or authority pipeline are in scope.

Prefer controllers, adapters, stores, components, and relevant tests as discovery anchors. Avoid loading large generated, static, or data files merely for discovery.

## Ownership and delegation

The primary agent owns requirements, scope, design, acceptance criteria, integration, and final review. Delegate bounded implementation to a lower-cost implementer when available. Handle trivial edits directly when delegation would cost more than the work, or work directly if delegation is unavailable. Follow the active tool’s model and reasoning settings.

Give each implementer a compact, isolated brief with the objective, relevant anchors, constraints, acceptance criteria, and verification expectations. The implementer investigates the scoped change in enough detail to implement it safely, makes the change, and performs scoped verification. It reports concise changes, verification results, and remaining issues. Reuse the implementer for follow-up fixes.

Delegate in parallel only when ownership is independent. Avoid duplicate reads and checks. The primary reviews the resulting diff and verification before one designated agent performs any commit or push. Stop for primary review before Git delivery.

## Change scope

Verify reported behavior against relevant code and tests. Address the root cause with the smallest coherent change. Prefer extending existing abstractions or refactoring their responsibilities before adding new ones. Preserve ownership boundaries and avoid duplicate state and unrelated cleanup.

## Risk and quick fixes

Use the automatic quick path for confirmed localized, low-risk changes that do not affect architecture, persistence, shared contracts, public boundaries, or cross-feature behavior. Make the smallest safe change and use only the narrowest useful verification. Do not widen into unrelated cleanup, tests, or broad checks without a concrete reason. If investigation finds broader risk, use proportionate verification and explain the change in scope.

Search `MISTAKES.md` selectively when a relevant lesson may apply. Add an entry only for a reusable lesson, recording what happened, the root cause, and prevention.

## Documentation

Update affected current-state docs in the same change only when they would become inaccurate or a durable architectural decision is made. Record the rule, rejected alternative, and rationale there. Skip local implementation details. Do not create ADRs or Change Specs.

## Windows verification

On this Windows workspace, invoke Vite, Vitest, or esbuild commands (including npm test, npm run test:watch, npm run dev, and npm run build) directly in the approved host/escalated context. The Windows sandbox blocks esbuild child-process launch with `spawn EPERM` before checks start. Keep verification scoped to the requested change.

## Unrelated failures

Do not investigate or fix unrelated failures, warnings, formatting issues, or feature problems found during verification. Briefly report demonstrably unrelated failures and continue the requested scope when possible. Do not call something pre-existing unless established.

## Implementation delivery

After verification and primary review, the designated agent commits all in-scope changes on the current branch and pushes that branch to its configured upstream by default. Run `git add`, `git commit`, and `git push` directly in the host/escalated context; do not first try state-changing Git commands in the sandbox, where repository metadata is read-only. Do not stop at an uncommitted worktree or local-only commit, and do not ask whether to commit or push unless the user explicitly opts out or the required Git operation encounters an actual authentication or authorization failure. Report the commit SHA, push result, and any residual verification failure.
