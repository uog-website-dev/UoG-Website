import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { AssistantMarkdown } from "./public-assistant-markdown";

it("renders bold text and a list, and ignores unsafe links", () => {
  render(<AssistantMarkdown text={"**Campus desk**\n- Weekdays\n[Bad](javascript:alert(1))"} />);
  expect(screen.getByText("Campus desk").tagName).toBe("STRONG");
  expect(screen.getByText("Weekdays")).toBeTruthy();
  expect(screen.queryByRole("link")).toBeNull();
  expect(screen.getByText("[Bad](javascript:alert(1))")).toBeTruthy();
});
