import Anthropic from "@anthropic-ai/sdk";
export const claude = new Anthropic();
export const MODELS = {
  interview: process.env.INTERVIEW_MODEL ?? "claude-sonnet-5-5",
  extract: process.env.EXTRACT_MODEL ?? "claude-haiku-5-5",
};
export const textOf = (r: Anthropic.Message) =>
  r.content.map((b) => (b.type === "text" ? b.text : "")).join("").trim();
