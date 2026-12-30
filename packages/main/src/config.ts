import { resolveDataRoot } from "@ai-zen/agents-sdk";

/** Shared data root (AI_ZEN_DIR wins; otherwise ~/.ai-zen). */
export const AI_ZEN_DIR = resolveDataRoot();
