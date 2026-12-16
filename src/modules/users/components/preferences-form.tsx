"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { setEditorModeAction } from "../actions";
import type { EditorModePreference } from "../schemas";

export function PreferencesForm({ editorMode }: { editorMode: EditorModePreference }) {
  const [mode, setMode] = useState(editorMode);
  const [pending, start] = useTransition();
  return (
    <div className="flex max-w-md flex-col gap-6">
      <Field>
        <FieldLabel htmlFor="pref-editor-mode">Editor</FieldLabel>
        <Select
          value={mode}
          disabled={pending}
          onValueChange={(next) =>
            start(async () => {
              const value = next as EditorModePreference;
              const res = await setEditorModeAction({ mode: value });
              if (!res.ok) return void toast.error(res.error.message);
              setMode(value);
              toast.success("Preference saved.");
            })
          }
        >
          <SelectTrigger id="pref-editor-mode">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="simple">Simple — essential formatting</SelectItem>
            <SelectItem value="advanced">Advanced — blocks, code, tables, embeds</SelectItem>
          </SelectContent>
        </Select>
        <FieldDescription>
          Which editor opens when you write a post. You can switch inside the editor too.
        </FieldDescription>
      </Field>
    </div>
  );
}
