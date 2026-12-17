"use client";

import { useId, useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { createReportAction } from "../actions";

const REASONS = [
  { value: "spam", label: "Spam or advertising" },
  { value: "abuse", label: "Abusive or harassing" },
  { value: "duplicate", label: "Copied from somewhere else" },
  { value: "misinformation", label: "Misleading or false" },
  { value: "copyright", label: "Copyright problem" },
  { value: "other", label: "Something else" },
] as const;

type Reason = (typeof REASONS)[number]["value"];

/** Lets a signed-in reader flag an article or comment for the moderators. */
export function ReportButton({
  subjectType,
  subjectId,
  label = "Report",
}: {
  subjectType: "post" | "comment";
  subjectId: string;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<Reason>("spam");
  const [details, setDetails] = useState("");
  const [pending, start] = useTransition();
  const uid = useId();

  const submit = () =>
    start(async () => {
      const res = await createReportAction({ subjectType, subjectId, reason, details });
      if (!res.ok) return void toast.error(res.error.message);
      toast.success(res.data.created ? "Thanks — a moderator will take a look." : "You already reported this.");
      setOpen(false);
      setDetails("");
    });

  return (
    <>
      <Button type="button" size="xs" variant="ghost" onClick={() => setOpen(true)}>
        {label}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Report this {subjectType === "post" ? "article" : "comment"}</DialogTitle>
            <DialogDescription>Moderators review every report. The author is not told who reported.</DialogDescription>
          </DialogHeader>
          <fieldset className="flex flex-col gap-2">
            <legend className="sr-only">Reason</legend>
            {REASONS.map((r) => (
              <label key={r.value} className="flex items-center gap-2 text-sm">
                <input
                  type="radio"
                  name={`${uid}-reason`}
                  value={r.value}
                  checked={reason === r.value}
                  onChange={() => setReason(r.value)}
                />
                {r.label}
              </label>
            ))}
          </fieldset>
          <Textarea
            aria-label="Details (optional)"
            placeholder="Details (optional)"
            maxLength={1000}
            value={details}
            onChange={(e) => setDetails(e.target.value)}
          />
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="button" onClick={submit} disabled={pending}>
              {pending ? "Sending…" : "Send report"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
