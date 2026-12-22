# engine-c2

The queue run by the engine (`pcee-engine`) after S1 and S2, judged by K2 on the user's attention instead of on tokens
(design: `docs/superpowers/specs/2026-12-20-k2-effectiveness-measure-design.md`). Target: at most 1.0 add-one ratio of
interventions per merged spec against the baseline (`interventions_per_spec`). Guardrail: cost per difficulty point at
most 1.5x the baseline's (`cost_per_point`). Veto: failed specs, post-merge fixes, fix waves. `engine-c1` stays as it was.

Membership comes from the lead's `--config engine-c2` flag on `metrics batch start` only. The lead writes the date it
first used the flag in `since` below; the code does not read it.

```json:config
{"id": "engine-c2", "baseline": false, "targets": [{"metric": "interventions_per_spec", "max": 1.0}, {"metric": "cost_per_point", "max": 1.5, "guardrail": true}], "veto": ["failed_specs", "post_fixes", "fix_waves"], "since": null}
```
