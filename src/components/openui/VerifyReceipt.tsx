"use client";

import { defineComponent } from "@openuidev/react-lang";
import { z } from "zod";
import { useBoardActions } from "./context";
import { SourceFooter } from "./SourceFooter";

export function VerifyReceiptView({
  label,
  value,
  sandboxId,
}: {
  label: string;
  value: string | number;
  sandboxId: string;
}) {
  const actions = useBoardActions();
  return (
    <figure className="ff-receipt">
      <figcaption>
        <span className="ff-receipt-check" aria-hidden="true">
          ✓
        </span>
        Verified by FixFlow
      </figcaption>
      <div className="ff-receipt-row">
        <span>{label}</span>
        <strong>{String(value)}</strong>
      </div>
      <code className="ff-receipt-sandbox" translate="no">
        {sandboxId}
      </code>
      <SourceFooter role="receipt" provenance={actions?.provenance} />
    </figure>
  );
}

export const VerifyReceipt = defineComponent({
  name: "VerifyReceipt",
  description:
    "Proof card for a value verified by FixFlow. Show the exact verified value and real sandboxId; never invent a sandboxId.",
  props: z.object({
    label: z.string(),
    value: z.union([z.string(), z.number()]),
    sandboxId: z.string(),
  }),
  component: ({ props }) => (
    <VerifyReceiptView
      label={props.label}
      value={props.value}
      sandboxId={props.sandboxId}
    />
  ),
});
