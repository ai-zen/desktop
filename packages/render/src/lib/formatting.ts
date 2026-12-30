import type { AgentNS } from "@ai-zen/agents-core";

export const MAX_ASSET_BYTES = 4 * 1024 * 1024;

export interface AssetSectionView {
  asset_id: string;
  label?: string;
  width?: number;
  height?: number;
}

export function assetSectionsOf(
  content: AgentNS.MessageContent | undefined,
): AssetSectionView[] {
  if (content === undefined || content === null || typeof content === "string") return [];
  const out: AssetSectionView[] = [];
  for (const section of content) {
    if (section.type !== "asset") continue;
    const asset_id = typeof section.asset_id === "string" ? section.asset_id : "";
    const item: AssetSectionView = { asset_id };
    if (typeof section.label === "string" && section.label !== "") item.label = section.label;
    if (typeof section.width === "number" && typeof section.height === "number") {
      item.width = section.width;
      item.height = section.height;
    }
    out.push(item);
  }
  return out;
}

export function withAssetSections(
  text: string,
  assetIds: readonly string[],
): string | AgentNS.MessageContentSection[] {
  if (assetIds.length === 0) return text;
  const sections: AgentNS.MessageContentSection[] = [];
  if (text !== "") sections.push({ type: "text", text });
  for (const asset_id of assetIds) sections.push({ type: "asset", asset_id });
  return sections;
}

export function assetDataUrl(mime: string, base64: string): string {
  return `data:${mime};base64,${base64}`;
}
