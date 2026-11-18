# ADR 0193: Last-request occupancy in the context inspector

- Status: Accepted (amended 2026-10-11: occupancy no longer adds
  `reasoningTokens`, which the reported output already contains)
- Date: 2026-09-09
- Amends: D103, D184, D244, D347, ADR 0047, ADR 0103, ADR 0184
- Related: D355, E2E-060d, US-UI-61

## Context

The inspector mixed two token scopes: remaining capacity and used/window counts
came from the newest assistant message, while turn totals and cache figures came
from the summed visual turn, so a 55k window sat beside a 377k turn total and
looked like a leak.

## Decision

Occupancy, capacity, turn total, provider usage and cache hit rate normally read
from the newest usage-bearing parent assistant message. Occupancy is
`input + output + cacheRead + cacheWrite`; `output` already includes reasoning
tokens. Completed-turn speed and the aggregate tool row still describe the
visual turn, and host rollups stay additive for billing. Neither delegate usage
nor a newer stream without totals displaces the last parent request.

### Post-compaction amendment (2026-10-23)

A successful checkpoint with a loaded boundary at or after the last request
supplies estimated occupancy until newer parent usage arrives. Prefer a valid
`tokensAfter` estimate, then `contextTokens`; if neither is usable, keep the
last-request display. For the estimated occupancy, use the checkpoint's model
when recorded, otherwise the current session model if known, then the last
request's model. The ring, heading, and used count mark estimates with `≈`;
provider rows, turn total, billing, and throughput keep their original sources.
The inspector cache accounts for estimate changes even when its transcript is
unchanged.

Adapted from [PR #700 by zhangqingkun976](https://github.com/vastsa/PI-Desktop/pull/700).
The local runtime uses the full request budget (which already counts the system
prompt and tool schemas), without adding overhead again. Rust persists the
optional estimate in checkpoint JSONL and the existing mark/event delivers it;
older records remain readable without a database or transcript schema migration.

## Consequences

- A tool-heavy turn's summed cache no longer looks like an overfilled window.
- Turn-summed cache and cost remain available to the usage plugin.
- The capacity display updates immediately after compaction without rewriting
  provider usage.

## Alternatives

- Show both totals: rejected, two numbers in a compact inspector recreate the
  contradiction.
