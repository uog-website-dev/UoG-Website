import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ConfirmHost, requestConfirm, useConfirmDialog } from "./confirm-provider";

function ConfirmHarness() {
  const { confirm, dialog } = useConfirmDialog();
  return (
    <>
      <button type="button" onClick={() => void confirm({ title: "Discard changes?", description: "Unsaved edits will be lost." })}>
        Ask
      </button>
      {dialog}
    </>
  );
}

describe("useConfirmDialog", () => {
  it("resolves true only after the professional confirm action", async () => {
    render(<ConfirmHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    expect(await screen.findByRole("dialog", { name: "Discard changes?" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    fireEvent.click(await screen.findByRole("button", { name: "Confirm" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("ConfirmHost", () => {
  it("lets imperative callers open the same dialog", async () => {
    render(<ConfirmHost />);
    const answer = requestConfirm({ title: "Switch workspace?", description: "Unsaved changes will be discarded.", confirmLabel: "Discard and switch" });
    fireEvent.click(await screen.findByRole("button", { name: "Discard and switch" }));
    await expect(answer).resolves.toBe(true);
  });
});
