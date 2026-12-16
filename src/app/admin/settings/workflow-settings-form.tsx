"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, FieldContent, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import { updateWorkflowSettingsAction } from "@/modules/settings/actions";

export function WorkflowSettingsForm(initial: { requireReview: boolean; publishOnApprove: boolean }) {
  const [requireReview, setRequireReview] = useState(initial.requireReview);
  const [publishOnApprove, setPublishOnApprove] = useState(initial.publishOnApprove);
  const [isPending, startTransition] = useTransition();
  const router = useRouter();
  const reviewId = useId();
  const approveId = useId();
  const unchanged = requireReview === initial.requireReview && publishOnApprove === initial.publishOnApprove;

  const save = () =>
    startTransition(async () => {
      const result = await updateWorkflowSettingsAction({ requireReview, publishOnApprove });
      if (!result.ok) return void toast.error(result.error.message);
      toast.success("Settings saved.");
      router.refresh();
    });

  return (
    <div className="flex flex-col gap-4">
      <Field orientation="horizontal">
        <Switch id={reviewId} checked={requireReview} onCheckedChange={setRequireReview} />
        <FieldContent>
          <FieldLabel htmlFor={reviewId}>Require review</FieldLabel>
          <FieldDescription>
            Authors submit posts and a moderator approves them before they can be published. When off, authors publish
            their own posts directly. Roles with “Publish own posts without review” always can.
          </FieldDescription>
        </FieldContent>
      </Field>
      <Field orientation="horizontal">
        <Switch id={approveId} checked={publishOnApprove} onCheckedChange={setPublishOnApprove} />
        <FieldContent>
          <FieldLabel htmlFor={approveId}>Publish on approval</FieldLabel>
          <FieldDescription>
            Approving a submission publishes it at once. When off, the author or an editor publishes or schedules it
            after approval.
          </FieldDescription>
        </FieldContent>
      </Field>
      <Button onClick={save} disabled={isPending || unchanged} className="self-start">
        {isPending ? "Saving…" : "Save"}
      </Button>
    </div>
  );
}
