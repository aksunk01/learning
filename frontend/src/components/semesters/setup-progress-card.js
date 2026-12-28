const STEPS = [
  { step: 1, label: "Semester dates" },
  { step: 2, label: "Upload syllabus" },
  { step: 3, label: "Review and finish" },
];

export function SetupProgressCard({ activeStep, onStepClick, disabledSteps = [] }) {
  return (
    <div className="flex w-[280px] shrink-0 flex-col gap-[15px] rounded-[14px] border border-border bg-card p-[17px]">
      <p className="font-mono text-[11px] uppercase text-muted-foreground">Semester setup</p>
      {STEPS.map(({ step, label }) => {
        const isActive = step === activeStep;
        const isDisabled = isActive || !onStepClick || disabledSteps.includes(step);

        return (
          <button
            key={step}
            type="button"
            disabled={isDisabled}
            onClick={() => onStepClick(step)}
            className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2.5 text-left ${
              isActive ? "bg-accent" : ""
            } ${!isDisabled ? "hover:bg-accent/50 cursor-pointer" : ""} ${
              isDisabled && !isActive ? "opacity-50 cursor-not-allowed" : ""
            }`}
          >
            <span
              className={`flex items-center justify-center rounded-md px-2 py-1 font-mono text-[11px] font-semibold ${
                isActive ? "bg-background text-foreground" : "bg-muted text-muted-foreground"
              }`}
            >
              {String(step).padStart(2, "0")}
            </span>
            <p className={`text-[13px] ${isActive ? "font-bold text-foreground" : "font-medium text-foreground"}`}>
              {label}
            </p>
          </button>
        );
      })}
      <div className="h-px w-full bg-border" />
      <p className="text-[14px] font-semibold text-foreground">Semester data</p>
      <p className="text-[13px] text-muted-foreground">
        Your classes, deadlines, and grades stay associated with this semester.
      </p>
    </div>
  );
}
