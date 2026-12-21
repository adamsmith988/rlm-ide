import type { PlanAction, PlanTodoStatus } from "@rlm/contracts";
import { ICheck } from "../ui/icons";

export const PLAN_ACTION_LABEL: Record<PlanAction, string> = {
  draft: "Build",
  build: "Build",
  building: "Building…",
  continue: "Continue",
  rebuild: "Rebuild",
  done: "Completed",
};

export const PLAN_ACTION_TITLE: Record<PlanAction, string> = {
  draft: "This plan is still a draft. In Plan mode it has to become ready (plan.ready) before Build.",
  build: "Build this plan",
  building: "This plan is being built",
  continue: "The last build stopped before every todo was done. The model is told where it stopped and continues from there.",
  rebuild: "The plan changed since the last build. Building again follows the current plan.",
  done: "Every todo in this plan is done.",
};

/** The three working states of a plan step: not started, in progress, done. Cancelled stays struck through beside it. */
export function PlanTodoMark({ status }: { status: PlanTodoStatus }) {
  if (status === "completed") {
    return (
      <span className="plan-mark plan-mark-done" data-testid="plan-mark" data-status={status} title="Done">
        <ICheck size={10} />
      </span>
    );
  }
  if (status === "in_progress") {
    return <span className="plan-mark plan-mark-work" data-testid="plan-mark" data-status={status} title="In progress" />;
  }
  if (status === "cancelled") {
    return (
      <span className="plan-mark plan-mark-cancel" data-testid="plan-mark" data-status={status} title="Cancelled">
        –
      </span>
    );
  }
  return <span className="plan-mark" data-testid="plan-mark" data-status={status} title="Not done" />;
}
