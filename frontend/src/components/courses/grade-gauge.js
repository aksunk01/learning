const RADIUS = 40;
const STROKE_WIDTH = 8;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

const GRADE_TIERS = [
  { min: 90, letter: (p) => (p >= 97 ? "A+" : p >= 93 ? "A" : "A−"), color: "#6545a8", tint: "rgba(101,69,168,0.1)" },
  { min: 80, letter: (p) => (p >= 87 ? "B+" : p >= 83 ? "B" : "B−"), color: "#08658f", tint: "rgba(8,101,143,0.1)" },
  { min: 70, letter: (p) => (p >= 77 ? "C+" : p >= 73 ? "C" : "C−"), color: "#08776d", tint: "rgba(8,119,109,0.1)" },
  { min: 60, letter: (p) => (p >= 67 ? "D+" : p >= 63 ? "D" : "D−"), color: "#b45309", tint: "rgba(180,83,9,0.1)" },
  { min: 0, letter: () => "F", color: "#b91c1c", tint: "rgba(185,28,28,0.1)" },
];

export function gradeTier(percent) {
  return GRADE_TIERS.find((tier) => percent >= tier.min) ?? GRADE_TIERS[GRADE_TIERS.length - 1];
}

export function GradeGauge({ percent, size = 96, hideLabel = false }) {
  const clamped = Math.max(0, Math.min(100, percent));
  const offset = CIRCUMFERENCE * (1 - clamped / 100);
  const tier = gradeTier(clamped);

  return (
    <div
      className="relative shrink-0"
      style={{ width: size, height: size }}
      role="img"
      aria-label={`Current grade: ${clamped.toFixed(1)} percent`}
    >
      <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
        <circle cx="50" cy="50" r={RADIUS} strokeWidth={STROKE_WIDTH} fill="none" className="stroke-muted" />
        <circle
          cx="50"
          cy="50"
          r={RADIUS}
          strokeWidth={STROKE_WIDTH}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={CIRCUMFERENCE}
          strokeDashoffset={offset}
          stroke={tier.color}
          className="transition-[stroke-dashoffset] duration-500"
        />
      </svg>
      {!hideLabel && (
        <div className="absolute inset-0 flex items-center justify-center">
          <span className="text-xl font-semibold">{clamped.toFixed(0)}%</span>
        </div>
      )}
    </div>
  );
}
