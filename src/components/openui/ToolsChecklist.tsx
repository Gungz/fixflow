"use client";

import { defineComponent } from "@openuidev/react-lang";
import { useId, useState } from "react";
import { z } from "zod";
import { useBoardActions } from "./context";
import { SourceFooter } from "./SourceFooter";

export function ToolsChecklistView({ items }: { items: string[] }) {
  const actions = useBoardActions();
  const [localChecked, setLocalChecked] = useState<string[]>([]);
  const baseId = useId();
  const checked = actions ? actions.checkedTools : localChecked;

  function toggle(tool: string) {
    if (actions?.onToggleTool) {
      actions.onToggleTool(tool);
      return;
    }
    setLocalChecked((previous) =>
      previous.includes(tool)
        ? previous.filter((item) => item !== tool)
        : [...previous, tool],
    );
  }

  return (
    <fieldset className="ff-tools">
      <legend>Tools &amp; parts</legend>
      {items.length === 0 ? (
        <p className="ff-tools-empty">No tools or parts needed.</p>
      ) : (
        <ul>
          {items.map((item, index) => {
            const id = `${baseId}-tool-${index}`;
            return (
              <li key={`${item}-${index}`}>
                <label className="ff-tool-row" htmlFor={id}>
                  <input
                    id={id}
                    type="checkbox"
                    checked={checked.includes(item)}
                    onChange={() => toggle(item)}
                  />
                  <span>{item}</span>
                </label>
              </li>
            );
          })}
        </ul>
      )}
      <SourceFooter role="step" provenance={actions?.provenance} />
    </fieldset>
  );
}

export const ToolsChecklist = defineComponent({
  name: "ToolsChecklist",
  description:
    "Checklist of tools or parts needed for the repair. Checked items persist in the session.",
  props: z.object({
    items: z.array(z.string()),
  }),
  component: ({ props }) => <ToolsChecklistView items={props.items} />,
});
