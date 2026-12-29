# Decisions

What the user decided for this project, and why. [AGENTS.md](../AGENTS.md#project-records-policy)
says when to add a row and when to ask the user first.

| ID | Date | What | Why | Confidence |
|---|---|---|---|---|
| D-001 | 2026-12-25 | Pre-push hooks and CI fail below 80% test coverage | Catch untested code and guard agent-written code | `high` |
| D-002 | 2026-12-25 | Checks are prek hooks with every available autofix; CI runs the same hooks | Fast feedback, one definition of the checks, no manual cleanup; prek is fast and simple | `high` |
| D-003 | 2026-12-25 | Use the latest stable compatible languages, tools and dependencies | Modern features, security and other fixes, performance, and no upgrade debt | `high` |
| D-004 | 2026-12-25 | Usually prefer low-level, or low-level enough, APIs. Ask the user again at the start of each project | Low-level APIs are usually more powerful and flexible | `high` |
| D-005 | 2026-12-25 | Use property tests where they fit. Run mutation testing sometimes, not on every push (neither is set up here yet) | Coverage can be inflated with worthless tests; mutation testing keeps unit tests in check, and generated inputs find unexpected cases. The right mix depends on the use case | `high` |
| D-006 | 2026-12-25 | Commit automatically at checkpoints, with Conventional Commits and What, Why, How and Result | Audit trail, easy review and undo, and context for agents: `git blame` should show why a change was made and its impact | `high` |
| D-007 | 2026-12-25 | Prefer tools installed on the system; the Nix shell is optional | The flake gives reproducible tools, but system tools are preferred when possible | `medium` |
| D-008 | 2026-12-25 | Keep decisions, architecture and security records in `docs/`, with animated diagrams | Easy for people and agents to understand, keeps security visible, and missing information leads to a question instead of a guess | `medium` |
| D-009 | 2026-12-25 | Everything in `src/` is SPARK and proved by `gnatprove`, with no opting out | Proof is the reason to choose Ada; it is used only when a project wants this, such as safety-critical work | `high` |
| D-010 | 2026-12-25 | Release builds favor speed: native CPU tuning, LTO and stripping | Maximum speed | `high` |
| D-011 | 2026-12-27 | Design applications and CLIs to restrict themselves by default where practical. Developers can change or remove any restriction. | Limit what a compromised dependency can do while keeping application design flexible. | `high` |
| D-012 | 2026-12-27 | Restrict the Linux greeting CLI to its needs. Use direct Landlock syscalls and libseccomp in process. Keep running when support is missing and expose status only in diagnostics. | Use new kernel features without waiting for bindings, avoid hand-written BPF and keep startup compatible without a launcher. | `medium` |
| D-013 | 2026-12-27 | Enable Landlock by default in native Linux applications. Keep seccomp opt-in. | Landlock is simple, powerful and stable. Seccomp is harder to maintain and less useful for these applications. | `high` |
| D-014 | 2026-12-27 | Prefer the project's own language for startup restrictions. | Keep the implementation simple for developers to understand and change. | `low` |
| D-015 | 2026-12-29 | Always explain the standard and domain-specific vocabulary relevant to the work. | Learn the accepted terms so I can search for them, discuss the work and understand it. | `high` |

These first rows come from the template. They apply to projects created from it until
the user changes them.

## Columns

- **ID**: `D-001`, `D-002` and so on. Never reuse one; other documents refer to it.
- **Date**: when the user made or last changed the decision, as `YYYY-MM-DD`.
- **What**: the choice, specific enough to check whether the project follows it.
- **Why**: the user's reason, including constraints and rejected alternatives.
- **Confidence**: how firmly the user holds the choice.

| Confidence | Meaning | What an agent may do |
|---|---|---|
| `high` | Must | Follow it. Ask before doing anything that conflicts with it. |
| `medium` | Try that | Follow it. Suggest a change if evidence points elsewhere. |
| `low` | We may change | Follow it, but keep it cheap to replace. |

When the user changes a decision, edit its row and date; Git keeps the earlier version.
