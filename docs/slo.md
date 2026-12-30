# Proposed service objectives

These targets are proposals for the owner. There is no verified source of visitor
events in this repository. Do not report the targets as measured availability.

## Measurement

For each journey, divide good events by all valid attempts in a rolling 30-day
window. Measure at the public HTTP boundary. Include failures, timeouts and
attempts still pending after ten seconds. Exclude synthetic probes, automation
and requests for unrelated paths. F3 includes unknown paths that return a missing-page response. No observations means unknown. Report browser
and command-line results separately.

| Journey | Valid attempt | Good event | Proposed target |
| --- | --- | --- | --- |
| F1 | A visitor requests the home page or either linked CV | Within ten seconds the requested HTML, text session or PDF arrives with the correct media type and a successful status, or a valid cached response is revalidated | 99.9% |
| F2 · HTML delivery | A visitor requests the interactive HTML | The terminal document is delivered or revalidated within ten seconds | 99.9% |
| F3 | A visitor requests a missing path or receives a server error | The corresponding error status and recovery page arrive within ten seconds | 99% |

F2 measures delivery only. The site does not send typed commands or contacts
to a collector. The browser suite checks the resulting behavior separately.
F3 measures delivery of a useful recovery page. It does not erase the failed
request from the other journeys.

## Budget and recovery

The allowed bad fraction is one minus the target. When it is exhausted,
the owner pauses feature releases, prioritizes recovery and decides when to
resume after reviewing the rolling window and the incident.
Use the [recovery guide](../GUIDE.md#release-and-recovery).

The daily production job is a synthetic check. Review the most recent completed
run and investigate a missing run as well as a failure. The certificate horizon
is 21 days. A failed check needs owner follow-up. The workflow alone cannot
prove delivery of an alert, ticket creation, continuous coverage or visitor SLIs.
