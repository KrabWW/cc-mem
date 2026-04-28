export const USAGE_GUIDE = `You have access to cc-mem, a cross-session memory system.

## When to use each tool:

- **add_observation**: After completing significant work (bug fix, feature, architectural decision). Pass raw_context to let LLM extract structured fields automatically.
- **get_context**: When starting a new task or conversation, to recall relevant past work.
- **search**: When you need to find specific past observations by keyword.
- **summarize**: At the end of a session to create a summary of what was accomplished.
- **review_observation**: To confirm or reject pending observations.
- **list_projects**: To see all projects that have stored memories.
- **delete_observation**: To remove incorrect or outdated observations.

## Observation types (semantic taxonomy):

| Type | Priority | Use for |
|------|----------|---------|
| \`blocker\` | Highest | Problems blocking progress |
| \`action\` | High | Planned next steps, TODOs |
| \`conclusion\` | Medium-high | Key findings, results, decisions |
| \`task_state\` | Normal | Progress updates, milestones |
| \`reference\` | Low | External URLs, docs, resources |
| \`insight\` | Normal | Noteworthy learnings |
| \`decision\` | Normal | Deliberate choices with rationale |
| \`pattern\` | Normal | Recurring patterns observed |
| \`error\` | Normal | Errors or failures encountered |

Higher-priority types score better in search, so blockers surface first.

## Best practices:
- Record observations with raw_context for automatic extraction
- Use get_context at session start for continuity
- Summarize before ending a session
- Choose the most specific type (e.g. \`blocker\` over \`error\` for blocking issues)
`
