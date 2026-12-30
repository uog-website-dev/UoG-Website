import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { EMPTY_SITE, PublicSiteBrandingProvider } from "@uog/ui";
import { PublicWhoWhoApply } from "./public-whoswho-apply";

vi.mock("@/public-menus", () => ({ usePublicBreadcrumbTitle: () => undefined }));
vi.mock("@/public-whoswho-sheet", () => ({
  WhoApplicationSheet: () => null,
  printWhoApplication: () => undefined,
}));

function renderApply() {
  return render(
    <PublicSiteBrandingProvider site={{ ...EMPTY_SITE, id: 102, name: "Addis Ababa University", displayName: "Addis Ababa University", modules: { ...EMPTY_SITE.modules, whoswho: true } }}>
      <PublicWhoWhoApply />
    </PublicSiteBrandingProvider>,
  );
}

function continueStep() {
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
}

describe("PublicWhoWhoApply", () => {
  it("keeps every award and publication after several rows are added", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    renderApply();
    expect(screen.getByRole("progressbar", {name:"Application progress"}).getAttribute("aria-valuetext")).toMatch(/^Step 1 of /);

    fireEvent.change(screen.getByLabelText("First name"), { target: { value: "Hana" } });
    continueStep();
    expect(document.activeElement?.tagName).toBe("H2");
    fireEvent.change(screen.getByRole("textbox", { name: /Email/ }), { target: { value: "hana@example.test" } });
    continueStep();
    continueStep();
    continueStep();
    fireEvent.change(screen.getByRole("textbox", { name: /Short biography/ }), { target: { value: "Short biography." } });
    fireEvent.change(screen.getByRole("textbox", { name: /^Biography/ }), { target: { value: "Full biography." } });
    continueStep();

    fireEvent.click(screen.getByRole("button", { name: "Add publication" }));
    fireEvent.click(screen.getByRole("button", { name: "Add publication" }));
    fireEvent.click(screen.getByRole("button", { name: "Add award" }));
    fireEvent.click(screen.getByRole("button", { name: "Add award" }));

    const descriptions = screen.getAllByLabelText("Description");
    fireEvent.change(descriptions[2]!, { target: { value: "Third publication kept in full." } });
    fireEvent.change(screen.getAllByLabelText("Award title")[2]!, { target: { value: "Teaching award" } });
    fireEvent.change(descriptions[5]!, { target: { value: "Third award kept in full." } });

    expect(screen.getByText("Publication 3")).toBeTruthy();
    expect(screen.getByText("Award 3")).toBeTruthy();
    expect(screen.getByDisplayValue("Third publication kept in full.")).toBeTruthy();
    expect(screen.getByDisplayValue("Third award kept in full.")).toBeTruthy();
    expect(screen.getByDisplayValue("Teaching award")).toBeTruthy();
    expect(spy.mock.calls.some((call) => String(call[0]).includes("Maximum update depth"))).toBe(false);
    spy.mockRestore();
  });

  it("keeps the application number when an upload fails and retries only the remaining files", async () => {
    const calls: { url: string; body: BodyInit | null | undefined }[] = [];
    let failSecondUpload = true;
    let uploads = 0;
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, body: init?.body });
      if (url.includes("/applications/draft/")) {
        return new Response(JSON.stringify({ reference_number: "UOG-WW-2026-000001", access_token: "tok-1", status: "DRAFT", documents: [] }), { status: 201 });
      }
      uploads += 1;
      if (failSecondUpload && uploads === 2) {
        return new Response(JSON.stringify({ file: ["Each document must be 3 MB or smaller."] }), { status: 400 });
      }
      const form = init?.body as FormData;
      const file = form.get("file") as File;
      return new Response(JSON.stringify({ id: String(uploads), original_filename: file.name, document_type: "cv", document_type_label: "CV" }), { status: 201 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const { container } = renderApply();

    fireEvent.change(screen.getByLabelText("First name"), { target: { value: "Hana" } });
    continueStep();
    fireEvent.change(screen.getByRole("textbox", { name: /Email/ }), { target: { value: "hana@example.test" } });
    continueStep();
    continueStep();
    continueStep();
    fireEvent.change(screen.getByRole("textbox", { name: /Short biography/ }), { target: { value: "Short biography." } });
    fireEvent.change(screen.getByRole("textbox", { name: /^Biography/ }), { target: { value: "Full biography." } });
    continueStep();
    continueStep();
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(["a"], "first.pdf", { type: "application/pdf" })] } });
    fireEvent.change(input, { target: { files: [new File(["b"], "second.pdf", { type: "application/pdf" })] } });
    continueStep();

    await screen.findByText(/second\.pdf: /);
    failSecondUpload = false;
    const before = calls.length;
    continueStep();
    await waitFor(() => expect(screen.queryByText(/second\.pdf: /)).toBeNull());
    await waitFor(() => expect(calls.length).toBe(before + 2));

    const retry = calls.slice(before);
    const draftBody = JSON.parse(String(retry[0]!.body));
    expect(retry[0]!.url).toContain("/applications/draft/");
    expect(draftBody.reference_number).toBe("UOG-WW-2026-000001");
    expect(draftBody.access_token).toBe("tok-1");
    expect(((retry[1]!.body as FormData).get("file") as File).name).toBe("second.pdf");
    vi.unstubAllGlobals();
  });
});
