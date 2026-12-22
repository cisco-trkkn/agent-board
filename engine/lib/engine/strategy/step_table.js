"use strict";

// The step table: every rule of the spec-driven workflow as a row (design 2026-12-22-engine-step-table, section 8).
// Data only. table_driven.js runs it; step_rules.js holds what the names in `when`, `out` and `set` do.
//
// A row belongs to one point (`at`): one of the eight input events, or a shared point that rows go to. The rows of a
// point are tried top to bottom. A row fires when every name in `when` holds ("!name" = it does not hold; no `when` =
// always). A row that fires adds the commands of `out`, in order, and then applies the changes of `set`, in order.
// `to` is the step label of the row's one task, or of the spec. A row that touches a task and the spec, or several
// tasks, writes its labels with a change in `set` whose name starts with label_. No `when` reads a label.
// `then` says what follows: nothing (stop), "next" (go on with the rows below), or the point to go to.
//
// A shared point reads only the model and the inputs a row set for it by name (the task, the kind, the status, the
// diff, the job row, the case); it never reads the event's own fields.

const TABLE = {
  spec_started: [
    { id: "start.check", at: "spec_started", out: ["lead_tasks_skipped", "check_stale"], to: "stale_check" },
  ],

  stale_result: [
    { id: "stale.refresh", at: "stale_result", when: ["stale"], out: ["start_refresh"], to: "refreshing" },
    { id: "stale.fresh", at: "stale_result", then: "advance" },
  ],

  // Nothing is in flight: pick the next job.
  advance: [
    { id: "adv.fix_open", at: "advance", when: ["a_task_has_open_findings"], set: ["task_first_open"], then: "fix_round" },
    { id: "adv.review_held", at: "advance", when: ["held_batch_closed"], out: ["start_review_of_held"], set: ["label_held_in_review"] },
    { id: "adv.next_patch", at: "advance", when: ["next_task_self_applies"], out: ["start_self_apply_of_next"], set: ["label_next_applying", "mark_next_started"] },
    { id: "adv.next_task", at: "advance", when: ["a_task_is_not_started"], out: ["start_implement_of_next"], set: ["label_next_implementing", "mark_next_started"] },
    { id: "adv.final_review", at: "advance", when: ["every_task_passed"], out: ["state_final_review", "start_final_review"], to: "final_review" },
    { id: "adv.wait", at: "advance" },
  ],

  // A fix round of the task's open findings.
  fix_round: [
    { id: "fix.exhausted", at: "fix_round", when: ["fix_rounds_exhausted"], out: ["escalate_fix_rounds_exhausted"], set: ["label_architect"] },
    { id: "fix.round_fresh", at: "fix_round", when: ["no_session_to_resume"], out: ["start_fix_round"], set: ["mark_fresh", "label_fixing"] },
    { id: "fix.round_resume", at: "fix_round", out: ["start_fix_round_resumed"], set: ["label_fixing"] },
  ],

  check_result: [
    { id: "check.no_task", at: "check_result", when: ["!event_task_known"] },
    { id: "check.green", at: "check_result", when: ["ok"], set: ["task_of_event", "reds_zero", "diff_of_event"], then: "after_green" },
    { id: "check.red_count", at: "check_result", set: ["task_of_event", "count_red"], then: "next" },
    { id: "check.red_architect", at: "check_result", when: ["reds_at_max"], out: ["escalate_verify_red"], set: ["label_architect"] },
    { id: "check.red_fix", at: "check_result", out: ["start_fix_of_red"], to: "bouncing" },
  ],

  // The task's check is green: its first review (alone or in a batch), or the re-review of a fix.
  after_green: [
    { id: "green.re_review_small", at: "after_green", when: ["reviewed_before", "small_fix_of_mechanical_task"], out: ["start_review_mechanical"], set: ["label_in_review"] },
    { id: "green.re_review", at: "after_green", when: ["reviewed_before"], out: ["start_review_standard"], set: ["label_in_review"] },
    { id: "green.skip_review", at: "after_green", when: ["review_skip_allowed"], out: ["ledger_review_skipped"], set: ["mark_passed"], to: "passed", then: "advance" },
    { id: "green.forced_note", at: "after_green", when: ["review_skip_declared"], out: ["log_review_forced"], then: "next" },
    { id: "green.hold", at: "after_green", set: ["mark_held"], to: "held", then: "advance" },
  ],

  job_done: [
    { id: "done.read", at: "job_done", set: ["read_job"], then: "next" },
    { id: "done.ci_fix_again", at: "job_done", when: ["kind_ci_fix", "ci_fix_job_seen"] },
    { id: "done.ci_fix_seen", at: "job_done", when: ["kind_ci_fix"], set: ["remember_ci_fix_job"], then: "next" },
    { id: "done.clear_failures", at: "job_done", set: ["clear_failures"], then: "next" },
    { id: "done.verdict", at: "job_done", when: ["kind_verdict"], then: "after_verdict" },
    { id: "done.patch_no_task", at: "job_done", when: ["kind_self_apply", "!task_known"] },
    { id: "done.patch_applied", at: "job_done", when: ["kind_self_apply", "applied"], set: ["diff_of_event"], then: "after_green" },
    { id: "done.patch_failed", at: "job_done", when: ["kind_self_apply"], out: ["start_implement_after_patch"], set: ["mark_fresh", "label_implementing"] },
    { id: "done.not_worker", at: "job_done", when: ["!kind_worker"] },
    { id: "done.session", at: "job_done", when: ["task_known", "kind_implement_or_fix"], set: ["keep_session"], then: "next" },
    { id: "done.wave_job", at: "job_done", when: ["kind_fix_wave"], set: ["keep_wave_job"], then: "next" },
    { id: "done.blocked", at: "job_done", when: ["status_blocked"], out: ["escalate_blocked"], set: ["keep_concerns", "label_architect"] },
    { id: "done.fix_stats", at: "job_done", when: ["task_known", "kind_fix"], set: ["keep_fix_stats"], then: "next" },
    { id: "done.worker", at: "job_done", then: "after_worker" },
  ],

  // A worker job ended with status done.
  after_worker: [
    { id: "worker.refresh", at: "after_worker", when: ["kind_refresh"], then: "advance" },
    { id: "worker.ci_fix", at: "after_worker", when: ["kind_ci_fix"], out: ["request_integrate"], to: "integrating" },
    { id: "worker.fix_wave", at: "after_worker", when: ["kind_fix_wave"], out: ["start_re_review"], to: "re_review" },
    { id: "worker.task", at: "after_worker", when: ["task_known"], out: ["check_task"], set: ["label_checking"] },
    { id: "worker.no_task", at: "after_worker" },
  ],

  // A reviewer job ended with a verdict.
  after_verdict: [
    { id: "verdict.read", at: "after_verdict", set: ["split_findings"], then: "next" },
    { id: "review.read", at: "after_verdict", when: ["kind_review"], set: ["read_covered"], then: "next" },
    { id: "review.nobody", at: "after_verdict", when: ["kind_review", "nobody_covered"] },
    { id: "review.verdict", at: "after_verdict", when: ["kind_review"], out: ["defer_minors_to_covered"], set: ["apply_verdict", "label_verdict"], then: "advance" },
    { id: "verdict.minors", at: "after_verdict", out: ["defer_minors"], then: "next" },
    { id: "verdict.clean", at: "after_verdict", when: ["!blocking_findings"], out: ["state_integrating", "request_integrate"], to: "integrating" },
    { id: "final.findings", at: "after_verdict", when: ["kind_final_review"], out: ["start_fix_wave"], set: ["keep_wave"], to: "fix_wave" },
    { id: "rereview.residual", at: "after_verdict", out: ["escalate_residual"], set: ["keep_residual"], to: "architect" },
  ],

  job_failed: [
    { id: "failed.read", at: "job_failed", set: ["read_job", "read_retry_row"], then: "next" },
    { id: "failed.model_limit", at: "job_failed", when: ["reason_model_limit"] },
    { id: "failed.trust_dialog", at: "job_failed", when: ["reason_trust_dialog"] },
    { id: "failed.no_retry_blocked", at: "job_failed", when: ["reason_not_retried", "reason_blocked", "exhausted_to_architect"], out: ["escalate_blocked"], set: ["label_architect"] },
    { id: "failed.no_retry", at: "job_failed", when: ["reason_not_retried"] },
    { id: "failed.count", at: "job_failed", set: ["count_failure"], then: "next" },
    { id: "failed.twice", at: "job_failed", when: ["failures_at_max", "exhausted_to_architect"], out: ["escalate_failed_twice"], set: ["label_architect"] },
    { id: "failed.retry", at: "job_failed" },
  ],

  integrated: [
    { id: "merge.read", at: "integrated", set: ["keep_integrated"], then: "next" },
    { id: "merge.ci_red", at: "integrated", when: ["outcome_ci_red"], set: ["red_of_event"], then: "ci_red" },
    { id: "merge.tests_red", at: "integrated", when: ["outcome_tests_red"], out: ["escalate_tests_red"], to: "architect" },
    { id: "merge.tests_red_before", at: "integrated", when: ["outcome_tests_red_before"], out: ["park_tests_red_before"], to: "asking" },
    { id: "merge.done", at: "integrated", out: ["done_with_outcome"], to: "done" },
  ],

  // A red PR. The ask is tested before the count: a count row guarded by "fewer than 2" would make its own guard
  // false for the start row.
  ci_red: [
    { id: "ci.stale", at: "ci_red", when: ["red_round_stale"] },
    { id: "ci.read", at: "ci_red", set: ["keep_red"], then: "next" },
    { id: "ci.ask", at: "ci_red", when: ["ci_fixes_spent"], out: ["park_ci_red"], set: ["mark_round_asked"], to: "asking" },
    { id: "ci.count", at: "ci_red", set: ["count_ci_fix"], then: "next" },
    { id: "ci.fix", at: "ci_red", out: ["start_ci_fix"], to: "ci_fix" },
  ],

  architect_decision: [
    { id: "arch.read", at: "architect_decision", set: ["read_ruling"], then: "next" },
    { id: "arch.proceed", at: "architect_decision", when: ["decision_proceed"], out: ["record_ruling"], set: ["case_of_event"], then: "proceed" },
    { id: "arch.retry", at: "architect_decision", when: ["decision_retry_higher_tier"], out: ["record_ruling"], set: ["case_of_event"], then: "retry_higher" },
    { id: "arch.park", at: "architect_decision", when: ["decision_park"], out: ["record_ruling", "park_ruling"], to: "asking" },
    { id: "arch.fail_spec", at: "architect_decision", when: ["decision_fail_spec"], out: ["record_ruling", "done_failed_ruling"], to: "done" },
    { id: "arch.unknown", at: "architect_decision" },
  ],

  // Go on as if the failed step had passed. Each row first logs the parked finding as deferred.
  proceed: [
    { id: "proceed.verify_red", at: "proceed", when: ["case_verify_red", "task_known"], out: ["defer_red_text"], set: ["reds_zero", "no_diff"], then: "after_green" },
    { id: "proceed.fix_rounds", at: "proceed", when: ["case_fix_rounds_exhausted", "task_known"], out: ["defer_open_findings"], set: ["clear_open", "mark_passed"], to: "passed", then: "advance" },
    { id: "proceed.blocked", at: "proceed", when: ["case_blocked", "job_is_worker"], out: ["defer_blocked"], set: ["kind_of_job"], then: "after_worker" },
    { id: "proceed.failed_verdict", at: "proceed", when: ["case_failed_twice", "job_is_reviewer"], out: ["defer_failed_twice"], set: ["kind_of_job", "status_clean_pass"], then: "after_verdict" },
    { id: "proceed.failed_worker", at: "proceed", when: ["case_failed_twice", "job_is_worker"], out: ["defer_failed_twice"], set: ["kind_of_job"], then: "after_worker" },
    { id: "proceed.failed_other", at: "proceed", when: ["case_failed_twice", "job_known"], out: ["defer_failed_twice"] },
    { id: "proceed.residual", at: "proceed", when: ["case_residual_findings"], out: ["defer_residual", "state_integrating", "request_integrate"], set: ["clear_residual"], to: "integrating" },
    { id: "proceed.tests_red", at: "proceed", when: ["case_tests_red_after_merge"], out: ["defer_tests_red", "done_tests_red_proceed"], to: "done" },
    { id: "proceed.nothing", at: "proceed" },
  ],

  // Run the job again one tier up, once per kind and task. A refusal logs it and escalates the same case again.
  retry_higher: [
    { id: "retry.no_job", at: "retry_higher", when: ["!job_known"], out: ["refuse_no_job"], set: ["label_architect"] },
    { id: "retry.used", at: "retry_higher", when: ["higher_tier_used"], out: ["refuse_used"], set: ["label_architect"] },
    { id: "retry.top", at: "retry_higher", when: ["no_tier_above"], out: ["refuse_no_tier_above"], set: ["label_architect"] },
    { id: "retry.mark", at: "retry_higher", set: ["mark_higher_tier_used", "kind_of_job", "draft_retry"], then: "next" },
    { id: "retry.ci_fix", at: "retry_higher", when: ["kind_ci_fix"], out: ["start_ci_fix_higher"], to: "ci_fix" },
    { id: "retry.task_note", at: "retry_higher", when: ["task_known", "kind_implement_or_fix"], set: ["retry_fix_findings", "reds_zero", "raise_tier", "mark_fresh"], then: "next" },
    { id: "retry.batch_note", at: "retry_higher", when: ["kind_review", "several_covered"], set: ["retry_names_covered"], then: "next" },
    { id: "retry.wave_note", at: "retry_higher", when: ["kind_fix_wave"], set: ["retry_wave_findings"], then: "next" },
    { id: "retry.start", at: "retry_higher", out: ["start_retry"], set: ["label_retry"] },
  ],

  // The user's answer to a wait this strategy opened.
  signal: [
    { id: "signal.not_mine", at: "signal", when: ["!step_is_ours"] },
    { id: "signal.approve_integrate", at: "signal", when: ["step_integrate", "answer_approve"], out: ["request_integrate"], to: "integrating" },
    { id: "signal.ci_count", at: "signal", when: ["step_ci_red", "answer_approve"], set: ["count_ci_fix"], then: "next" },
    { id: "signal.approve_ci", at: "signal", when: ["step_ci_red", "answer_approve"], out: ["start_ci_fix"], to: "ci_fix" },
    { id: "signal.approve_architect", at: "signal", when: ["step_architect", "answer_approve"], set: ["read_step"], then: "proceed" },
    { id: "signal.deny", at: "signal", when: ["answer_deny"], out: ["done_denied"], to: "done" },
    { id: "signal.fail", at: "signal", when: ["answer_fail"], out: ["done_failed_note"], to: "done" },
    { id: "signal.other", at: "signal" },
  ],
};

module.exports = { TABLE };
