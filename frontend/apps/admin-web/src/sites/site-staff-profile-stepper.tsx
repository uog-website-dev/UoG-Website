"use client";

import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Step from "@mui/material/Step";
import StepButton from "@mui/material/StepButton";
import Stepper from "@mui/material/Stepper";
import Typography from "@mui/material/Typography";
import type { ReactNode, Ref } from "react";

import { STAFF_SECTION_SX } from "@/sites/staff-profile-utils";

export function StaffProfileStepper({
  steps,
  active,
  visited,
  busy,
  onJump,
}: {
  steps: readonly { key: string; label: string }[];
  active: number;
  visited: Set<number>;
  busy?: boolean;
  onJump: (index: number) => void;
}) {
  return (
    <Box sx={{ ...STAFF_SECTION_SX, py: { xs: 1.5, sm: 2 } }}>
      <Stepper
        nonLinear
        activeStep={active}
        alternativeLabel
        sx={{ display: { xs: "none", md: "flex" }, overflowX: "auto" }}
      >
        {steps.map((row, index) => (
          <Step key={row.key} completed={visited.has(index) && index !== active}>
            <StepButton onClick={() => onJump(index)} disabled={busy}>{row.label}</StepButton>
          </Step>
        ))}
      </Stepper>
      <Typography variant="body2" color="text.secondary" sx={{ display: { xs: "block", md: "none" } }}>
        Step {active + 1} of {steps.length}: <strong>{steps[active]!.label}</strong>
      </Typography>
    </Box>
  );
}

export function StaffProfileStepPanel({
  title,
  headingRef,
  hidden,
  children,
}: {
  title: string;
  headingRef?: Ref<HTMLHeadingElement>;
  hidden?: boolean;
  children: ReactNode;
}) {
  return (
    <Box
      component="section"
      hidden={hidden}
      aria-labelledby="staff-profile-step"
      sx={{ ...STAFF_SECTION_SX, display: hidden ? "none" : "flex" }}
    >
      {hidden ? null : (
        <Typography id="staff-profile-step" ref={headingRef} tabIndex={-1} variant="h6" component="h2" sx={{ outline: "none" }}>
          {title}
        </Typography>
      )}
      {children}
    </Box>
  );
}

export function StaffProfileStepActions({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <Box
      sx={{
        ...STAFF_SECTION_SX,
        flexDirection: "row",
        flexWrap: "wrap",
        alignItems: "center",
        gap: 1,
        position: "sticky",
        bottom: 0,
        zIndex: 2,
        py: 1.5,
        boxShadow: 3,
        "& .MuiButton-root": { flexShrink: 0, whiteSpace: "nowrap" },
      }}
    >
      {children}
    </Box>
  );
}

export function StaffProfileBackContinue({
  busy,
  active,
  last,
  onBack,
  onNext,
  nextLabel = "Continue",
}: {
  busy?: boolean;
  active: number;
  last: boolean;
  onBack: () => void;
  onNext: () => void;
  nextLabel?: string;
}) {
  return (
    <>
      <Button onClick={onBack} disabled={busy || active === 0}>Back</Button>
      <Box sx={{ flex: 1 }} />
      {last ? null : <Button variant="contained" disabled={busy} onClick={onNext}>{nextLabel}</Button>}
    </>
  );
}
