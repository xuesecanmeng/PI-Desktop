# ADR 0184: Dock the context usage inspector in the composer toolbar

- Status: Accepted (amended by D355 / ADR 0193, including its post-compaction amendment)
- Date: 2026-09-08
- Related: D103, D184, D244, D297, D347, D355, ADR 0047, ADR 0103, E2E-060d, US-UI-61

## Context

The compact context inspector (ADR 0047, ADR 0103) hung under the newest assistant turn,
so checking remaining capacity meant finding that row again after the transcript
scrolled.

## Decision

One inspector renders immediately left of the model × reasoning chip in the
composer toolbar, hidden until the active session has parent usage. Its ring and
heading follow the used/remaining display preference. The trigger omits the
redundant `Context` label, opens by click or keyboard, and controls a
viewport-aware body portal that dismisses on outside click or Escape. The
compact popover has a floating-layer edge and no inner section rules (D297).

D355 gives the inspector last-request token figures and visual-turn speed and
tool totals. A later stream without usage or a delegate's usage cannot take over
the ring; compaction splits overflow retries rather than summing both attempts.
The original move changed only the renderer. The [post-compaction amendment](0193-last-request-context-occupancy.md#post-compaction-amendment-2026-10-23)
allows checkpoint metadata to update capacity without changing provider usage.
Assistant meta keeps its optional model badge and usage-less throughput fallback,
but no longer hosts the inspector.

## Consequences

- Remaining capacity stays reachable while composing, while historical turns lose their
  per-row inspector.
- Only one surface shows the numbers, so the authoritative copy is no longer ambiguous.

## Alternatives

- Keep the row inspector and add a composer entry: two surfaces with the same numbers.
- Inner hairlines between popover sections: D297 keeps an outer edge on floating layers.
