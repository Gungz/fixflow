"use client";

import { defineComponent } from "@openuidev/react-lang";
import { z } from "zod";

export function VerifyReceiptView({
  label,
  value,
  sandboxId,
}: {
  label: string;
  value: string | number;
  sandboxId: string;
}) {
  return (
    <figure className="ff-receipt">
      <figcaption>Verified in Luxor Sandbox</figcaption>
      <div className="ff-receipt-row">
        <span>{label}</span>
        <strong>{String(value)}</strong>
      </div>
      <code className="ff-receipt-sandbox">{sandboxId}</code>
    </figure>
  );
}

export const VerifyReceipt = defineComponent({
  name: "VerifyReceipt",
  description:
    "Proof card for a value computed in Luxor Sandbox. Show the exact verified value and real sandboxId; never invent a sandboxId.",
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
