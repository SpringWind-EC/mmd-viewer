import { readFile } from "node:fs/promises";
import { z } from "zod";
import { responseSchema, type contextSchema } from "./choreography.js";
import { generatedProgramSchema } from "./plan-schema.js";

const promptFiles = {
  motion: new URL("../../public/MotionPrompt.txt", import.meta.url),
  legacy: new URL("../../public/OperatorPrompt.txt", import.meta.url),
  plan: new URL("../../public/MotionPlanPrompt.txt", import.meta.url),
  bones: new URL("../../public/ControlBones.txt", import.meta.url),
};

// Use the server's operator definitions for OpenAI Structured Outputs. Runtime
// validation still checks timing, joint conflicts and rig-specific limits.
function strictSchema(schema: z.ZodType) {
  const result = z.toJSONSchema(schema, {
    override({ jsonSchema: node }) {
      // Each operator has a distinct literal "type", so anyOf is unambiguous.
      if (node.oneOf) {
        node.anyOf = node.oneOf;
        delete node.oneOf;
      }
      // Finger joint tuples contain three numbers. Strict mode uses homogeneous arrays.
      if (node.prefixItems) {
        node.items = { type: "number" };
        node.minItems = node.maxItems = node.prefixItems.length;
        delete node.prefixItems;
      }
      if (node.properties) {
        const required = new Set(node.required);
        node.additionalProperties = false;
        node.required = Object.keys(node.properties);
        for (const [key, value] of Object.entries(node.properties)) {
          if (!required.has(key) && typeof value !== "boolean") {
            node.properties[key] = { anyOf: [...(value.anyOf ?? [value]), { type: "null" }] };
          }
        }
      }
    },
  });
  delete result.$schema;
  return result;
}
export const motionProgramResponseSchema = strictSchema(generatedProgramSchema);
export const choreographyResponseSchema = strictSchema(responseSchema);
export class ProviderError extends Error {}
export type GenerationOptions = { prior?: z.infer<typeof contextSchema> };

// Raw motion uses a sparse map with different bone names at each keyframe.
// Validate that dynamic shape locally, including the rig's allowed bone names.
function parseRawMotion(text: string, boneText: string) {
  const bone = z.enum(boneText.split(/\s+/).filter(Boolean));
  const quaternion = z
    .tuple([z.number(), z.number(), z.number(), z.number()])
    .refine((q) => Math.hypot(...q) > 0);
  const position = z.tuple([z.number(), z.number(), z.number()]);
  const motion = z
    .object({
      duration: z.number().positive().max(3),
      loop: z.boolean().optional(),
      holdFinalPose: z.boolean().optional(),
      keyframes: z
        .array(
          z.object({
            time: z.number().nonnegative(),
            bones: z.partialRecord(bone, quaternion),
            positions: z.partialRecord(bone, position).optional(),
          }),
        )
        .min(2)
        .max(10),
    })
    .parse(JSON.parse(text));
  if (motion.keyframes.some((frame) => frame.time > motion.duration)) {
    throw new Error("Raw motion exceeds its duration.");
  }
  return JSON.stringify(motion);
}

const responseEnvelope = z.object({
  status: z.literal("completed"),
  output: z.array(
    z.object({
      type: z.string(),
      content: z.array(z.object({ type: z.string(), text: z.string().optional() })).optional(),
    }),
  ),
});

export async function generateWithOpenAI(
  kind: "motion" | "plan",
  prompt: string,
  options?: GenerationOptions,
): Promise<string> {
  const key = process.env.OPENAI_API_KEY?.trim();
  if (!key) throw new Error("OPENAI_API_KEY is not configured");

  const [template, bones] = await Promise.all([
    readFile(promptFiles[kind === "plan" && !options ? "legacy" : kind], "utf8"),
    kind === "motion" ? readFile(promptFiles.bones, "utf8") : Promise.resolve(""),
  ]);
  const format =
    kind === "plan"
      ? {
          type: "json_schema",
          name: options ? "choreography" : "motion_program",
          strict: true,
          schema: options ? choreographyResponseSchema : motionProgramResponseSchema,
        }
      : { type: "json_object" };

  // One bounded request per explicit generation. Never retry a billable call.
  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    signal: AbortSignal.timeout(90_000),
    body: JSON.stringify({
      model: process.env.OPENAI_MODEL?.trim() || "gpt-6-luna",
      store: false,
      reasoning: { effort: "low" },
      max_output_tokens: kind === "plan" ? 4096 : 8192,
      instructions: template.replaceAll("${boneText}", bones),
      input: options?.prior ? JSON.stringify({ prior: options.prior, request: prompt }) : prompt,
      text: { format },
    }),
  });
  if (!response.ok)
    throw new ProviderError(
      response.status === 429
        ? "Provider limit reached. Wait and retry or use Manual JSON."
        : response.status === 401 || response.status === 403
          ? "Provider authentication failed. Check the server API settings."
          : "Provider request failed (HTTP " +
            response.status +
            "). Check the configured model and try a shorter request.",
    );

  const { output } = responseEnvelope.parse(await response.json());
  const parts = output.flatMap((item) => (item.type === "message" ? (item.content ?? []) : []));
  if (parts.length !== 1 || parts[0].type !== "output_text" || !parts[0].text) {
    throw new ProviderError("The provider declined or returned no motion. Rephrase or use Manual JSON.");
  }
  const text = parts[0].text;
  if (kind === "motion") return parseRawMotion(text, bones);

  // Convert strict-mode null placeholders back to omitted optional fields.
  // The API route validates the resulting program before returning it.
  try {
    return JSON.stringify(JSON.parse(text, (_key, value) => (value === null ? undefined : value)));
  } catch {
    throw new ProviderError("Malformed JSON from the provider. Try a shorter request or use Manual JSON.");
  }
}
