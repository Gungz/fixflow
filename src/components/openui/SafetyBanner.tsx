"use client";

import { defineComponent } from "@openuidev/react-lang";
import { z } from "zod";
import { useBoardActions } from "./context";
import { SourceFooter } from "./SourceFooter";

export const safetyLevelSchema = z.enum(["safe", "caution", "call_pro"]);
export type SafetyLevel = z.infer<typeof safetyLevelSchema>;

export function SafetyBannerView({
  level,
  message,
}: {
  level: SafetyLevel;
  message: string;
}) {
  const actions = useBoardActions();
  const heading =
    level === "call_pro"
      ? "Stop — call a licensed technician"
      : level === "caution"
        ? "Caution"
        : "Safe check";

  return (
    <section
      role={level === "call_pro" ? "alert" : "status"}
      data-level={level}
      className={`ff-safety ff-safety-${level}`}
    >
      <strong>{heading}</strong>
      <p>{message}</p>
      {level === "call_pro" ? (
        <p>Do not continue DIY steps. Contact a licensed professional.</p>
      ) : null}
      <SourceFooter role="safety" provenance={actions?.provenance} />
    </section>
  );
}

export const SafetyBanner = defineComponent({
  name: "SafetyBanner",
  description:
    'Top safety strip shown first. level is "safe", "caution", or "call_pro". Use "call_pro" for mains electrical, gas, or structural hazards.',
  props: z.object({
    level: safetyLevelSchema,
    message: z.string(),
  }),
  component: ({ props }) => (
    <SafetyBannerView level={props.level} message={props.message} />
  ),
});
