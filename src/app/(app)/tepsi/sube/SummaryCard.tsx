import { formatEur } from "@/lib/utils";

const CARD_TONE = {
  green: { bar: "#1f6b4a", soft: "#e7f3ec", ink: "#143d2b" },
  gold: { bar: "#9a6412", soft: "#fbf3df", ink: "#5c3b08" },
  rose: { bar: "#6b3a4e", soft: "#f7eef2", ink: "#6b3a4e" },
  blue: { bar: "#1d4e89", soft: "#e7f0f8", ink: "#163a66" },
  total: { bar: "#143d2b", soft: "#1f6b4a", ink: "#ffffff" },
} as const;

export function SummaryCard({
  label,
  value,
  emphasize,
  tone = "blue",
}: {
  label: string;
  value: number;
  emphasize?: boolean;
  tone?: keyof typeof CARD_TONE;
}) {
  const colors = CARD_TONE[emphasize ? "total" : tone];
  return (
    <div
      className="rounded-lg border border-black px-3 py-3"
      style={{
        background: colors.soft,
        color: colors.ink,
      }}
    >
      <div
        className="mb-1 h-1 w-8 rounded-full"
        style={{ background: colors.bar }}
      />
      <div className="text-xs">{label}</div>
      <div
        className={`mt-1 text-lg font-medium tabular-nums ${
          emphasize && value < 0 ? "text-red-200" : ""
        }`}
      >
        {formatEur(value)}
      </div>
    </div>
  );
}
