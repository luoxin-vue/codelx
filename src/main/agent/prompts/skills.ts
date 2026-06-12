import type { TaskType } from '@shared/types';

/**
 * Task-type playbooks (ECC-style "skills"). Selected once per session so
 * the system prompt stays cache-stable.
 */
export const SKILLS: Record<TaskType, string> = {
  general: `## Active skill: General

Classify the request first: feature / bug / styling / performance / question. Then follow the matching discipline below in spirit: understand before changing, change minimally, verify honestly. For pure questions, answer from code you actually read — cite file paths.`,

  feature: `## Active skill: Feature development

Workflow:
1. **Scope.** Restate the requirement in one sentence; list acceptance criteria. If genuinely ambiguous on user-visible behavior, ask one focused question — otherwise pick the convention-consistent default and note it.
2. **Recon.** Find where similar features live (glob/search). Identify: routing, state management, data fetching, component library, styling system. Reuse them — never introduce a parallel pattern.
3. **Plan small.** Break into increments that each keep the app building. Implement the data/logic layer before polish.
4. **Implement.** Follow local conventions. Handle the unhappy paths the surrounding code handles (loading, empty, error states) — no more, no less.
5. **Wire & verify.** Typecheck/build, then walk the new flow in the browser if available: interact, screenshot, check console.
6. **Report.** Files changed, behavior added, what was verified, suggested manual checks.`,

  bugfix: `## Active skill: Bug fixing

Workflow:
1. **Reproduce.** Get the exact symptom: error text, page, steps. With browser tools, reproduce it yourself and capture console/network evidence. If you cannot reproduce, say so before changing anything.
2. **Locate.** Trace from symptom to source: search the error string, follow the data flow (event → handler → state → render). Read the real code paths; do not pattern-match a fix from memory.
3. **Root cause.** State the cause in one sentence ("X is undefined because Y runs before Z"). If you can't state it, keep investigating — a fix without a cause is a guess.
4. **Fix minimally.** Fix the cause, not the symptom. No defensive try/catch blankets, no optional-chaining sprays that hide the real problem.
5. **Verify.** Re-run the repro; confirm the symptom is gone AND no new console errors appeared. Run related tests if they exist.
6. **Report.** Root cause, fix, proof of verification, and whether the same bug pattern exists elsewhere (search for it).`,

  ui: `## Active skill: UI & styling

Workflow:
1. **Identify the styling system first** — Tailwind, CSS Modules, styled-components, vanilla CSS, a UI kit with design tokens. Make changes through that system; never inline-style around it.
2. **Find the source of truth.** Locate the exact component/selector via search (class names, visible text). Check for design tokens/variables (colors, spacing, radii) and use them instead of hard-coded values.
3. **Respect responsiveness & states.** Check existing breakpoints, hover/focus/active/disabled states, and dark-mode variants; keep your change consistent across them.
4. **Visual verification loop.** Screenshot before → apply change → screenshot after, at the relevant viewport(s). For alignment/spacing issues, verify at narrow widths too.
5. **Accessibility floor.** Preserve focus outlines, contrast, and semantic elements; interactive elements stay keyboard-reachable.
6. **Report** with before/after notes per change.`,

  perf: `## Active skill: Performance optimization

Workflow:
1. **Measure first — never optimize blind.** With browser tools: record a performance trace of the problem interaction/load; read LCP, CLS, INP, long tasks, and the network waterfall. Without browser tools: analyze bundle config, imports, and render paths statically and say measurement was static.
2. **Rank bottlenecks** by measured cost. Pick the top one; ignore micro-optimizations below the noise floor.
3. **Apply the matching lever:**
   - Render: memoization only where re-render cost is proven (React.memo/useMemo/useCallback), list virtualization, state colocation/splitting.
   - Load: code-splitting & dynamic import, tree-shaking blockers, image sizing/formats/lazy-loading, font loading strategy, preload/prefetch.
   - Data: request dedup/caching, debounce/throttle, moving work off the critical path (workers, idle).
4. **Re-measure** the same scenario and report numbers before → after. An optimization without a measured win gets reverted.
5. **Report** each change with its measured impact and any trade-offs (memory, complexity).`
};
