import { useState, type ReactNode } from "react";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import {
  useNotify,
  type CreateParams,
  type CreateResult,
  type DataProvider,
} from "ra-core";
import { toast } from "sonner";

import { StoryWrapper } from "@/test/StoryWrapper";
import { ImportPage } from "../misc/ImportPage";

const ROW_COUNT = 80;

const csv = [
  "first_name,last_name",
  ...Array.from({ length: ROW_COUNT }, (_, index) => `Ada${index},Lovelace`),
].join("\n");

let createDelay = 200;
let createdCount = 0;
let attemptCount = 0;
let inFlightCount = 0;
let isRowRejected = (_data?: Record<string, unknown>): boolean => false;

const NotifyTrigger = () => {
  const notify = useNotify();
  return (
    <button onClick={() => notify("Contact updated", { type: "success" })}>
      notify
    </button>
  );
};

const UnmountableImportControls = () => {
  const [isMounted, setIsMounted] = useState(true);
  return (
    <>
      <button onClick={() => setIsMounted(false)}>unmount contact list</button>
      {isMounted ? <ImportPage /> : <p>contact list unmounted</p>}
    </>
  );
};

const createContact = async (
  _resource: string,
  params: CreateParams,
): Promise<CreateResult> => {
  inFlightCount += 1;
  await new Promise((resolve) => setTimeout(resolve, createDelay));
  inFlightCount -= 1;
  attemptCount += 1;
  if (isRowRejected(params.data)) {
    throw new Error("The backend refused this row");
  }
  createdCount += 1;
  return { data: { ...params.data, id: createdCount } };
};

const ImportHarness = ({ children }: { children?: ReactNode }) => (
  <StoryWrapper
    dataProvider={{ create: createContact as DataProvider["create"] }}
  >
    {children ?? (
      <>
        <ImportPage />
        <NotifyTrigger />
      </>
    )}
  </StoryWrapper>
);

type Screen = Awaited<ReturnType<typeof render>>;

const selectCsvFile = async (content = csv) => {
  await expect
    .poll(() => document.querySelector('input[type="file"]'))
    .toBeTruthy();
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
  await page
    .elementLocator(input)
    .upload(new File([content], "contacts.csv", { type: "text/csv" }));
};

const importButton = (screen: Screen) =>
  screen.getByRole("button", { name: /^import$/i });

const startImport = async (screen: Screen) => {
  await selectCsvFile();
  await expect.element(importButton(screen)).toBeEnabled();
  await importButton(screen).click();
  await expect
    .element(screen.getByText(/Import in progress/))
    .toBeInTheDocument();
};

const finishRemainingBatchesFast = () => {
  createDelay = 0;
};

const getToasterPositions = () =>
  Array.from(document.querySelectorAll("[data-sonner-toaster]")).map(
    (toaster) => ({
      position: `${toaster.getAttribute("data-y-position")}-${toaster.getAttribute("data-x-position")}`,
      text: (toaster as HTMLElement).innerText,
    }),
  );

const readProgressSnackbar = () => {
  const bar = document.querySelector<HTMLElement>('[data-slot="progress"]');
  if (!bar) throw new Error("The progress snackbar has no progress bar");
  const [, importCount, rowCount, errorCount] =
    /Imported (\d+) \/ (\d+) records, with (\d+) errors/.exec(
      bar.parentElement?.innerText ?? "",
    ) ?? [];
  return {
    value: Number(bar.getAttribute("aria-valuenow")),
    importCount: Number(importCount),
    rowCount: Number(rowCount),
    errorCount: Number(errorCount),
  };
};

const dispatchBeforeUnload = () => {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event;
};

beforeEach(() => {
  createDelay = 200;
  createdCount = 0;
  attemptCount = 0;
  inFlightCount = 0;
  isRowRejected = () => false;
});

afterEach(() => {
  toast.dismiss();
});

describe("data import", () => {
  it("reports progress in a snackbar and notifies when the import ends", async () => {
    const screen = await render(<ImportHarness />);

    await startImport(screen);

    await expect
      .element(screen.getByText(new RegExp(`/ ${ROW_COUNT} records`)))
      .toBeInTheDocument();

    finishRemainingBatchesFast();

    await expect
      .element(
        screen.getByText(
          `Import complete. Imported ${ROW_COUNT} records, with 0 errors`,
        ),
      )
      .toBeInTheDocument();
    await expect
      .element(screen.getByText(/Import in progress/))
      .not.toBeInTheDocument();
  });

  it("prevents starting a second import while one is running", async () => {
    const screen = await render(<ImportHarness />);

    await startImport(screen);

    await expect.element(importButton(screen)).toBeDisabled();

    finishRemainingBatchesFast();

    await expect
      .element(screen.getByText(/Import complete/))
      .toBeInTheDocument();
    await expect.element(importButton(screen)).toBeEnabled();
  });

  it("asks the browser to confirm leaving the page only while the import runs", async () => {
    const screen = await render(<ImportHarness />);

    expect(dispatchBeforeUnload().defaultPrevented).toBe(false);

    await startImport(screen);

    expect(dispatchBeforeUnload().defaultPrevented).toBe(true);

    finishRemainingBatchesFast();

    await expect
      .element(screen.getByText(/Import complete/))
      .toBeInTheDocument();

    expect(dispatchBeforeUnload().defaultPrevented).toBe(false);
  });

  it("keeps the progress snackbar in its own stack when another notification pops up", async () => {
    const screen = await render(<ImportHarness />);

    await startImport(screen);

    await screen.getByRole("button", { name: "notify" }).click();
    await expect.element(screen.getByText("Contact updated")).toBeVisible();

    const positions = getToasterPositions();
    const progressStack = positions.find((stack) =>
      /Import in progress/.test(stack.text),
    );
    const notificationStack = positions.find((stack) =>
      /Contact updated/.test(stack.text),
    );

    expect(progressStack?.position).toBe("bottom-right");
    expect(notificationStack?.position).toBe("bottom-center");
    expect(progressStack).not.toBe(notificationStack);

    finishRemainingBatchesFast();
    await expect
      .element(screen.getByText(/Import complete/))
      .toBeInTheDocument();
  });

  it("keeps importing after the subtree holding the import button unmounts", async () => {
    const screen = await render(
      <ImportHarness>
        <UnmountableImportControls />
      </ImportHarness>,
    );

    await startImport(screen);

    await screen.getByRole("button", { name: "unmount contact list" }).click();
    await expect
      .element(screen.getByText("contact list unmounted"))
      .toBeVisible();
    await expect.element(importButton(screen)).not.toBeInTheDocument();

    await expect
      .element(screen.getByText(/Import in progress/))
      .toBeInTheDocument();

    finishRemainingBatchesFast();

    await expect
      .element(
        screen.getByText(
          `Import complete. Imported ${ROW_COUNT} records, with 0 errors`,
        ),
      )
      .toBeInTheDocument();
    expect(createdCount).toBe(ROW_COUNT);
  });

  it("keeps the import button disabled until a file is selected", async () => {
    const screen = await render(<ImportHarness />);

    await expect.element(importButton(screen)).toBeDisabled();

    await selectCsvFile();

    await expect.element(importButton(screen)).toBeEnabled();
  });

  it("stops the import from the progress snackbar and reports what landed", async () => {
    // At the default pace the 8 batches land in under 2 seconds, which a busy
    // CI runner can spend before the stop button is clickable: the import then
    // completes on its own and the test times out. Slow each batch down so the
    // import cannot finish first.
    createDelay = 2000;
    const screen = await render(<ImportHarness />);

    await startImport(screen);

    await screen.getByRole("button", { name: /stop import/i }).click();

    await expect
      .element(screen.getByText(/Import in progress/))
      .not.toBeInTheDocument();

    // Stopping does not cancel the batch already in flight: let it settle so
    // its rows cannot land between the two counts compared below.
    await expect.poll(() => inFlightCount).toBe(0);
    const createdWhenStopped = createdCount;
    expect(createdWhenStopped).toBeLessThan(ROW_COUNT);

    await expect
      .element(screen.getByText(/^Import stopped\./))
      .toBeInTheDocument();
    await expect
      .element(screen.getByText(/Import complete/))
      .not.toBeInTheDocument();
    expect(createdCount).toBe(createdWhenStopped);
  });

  it("counts the rejected rows in the progress bar", async () => {
    isRowRejected = () => attemptCount % 2 === 0;
    const screen = await render(<ImportHarness />);

    await startImport(screen);

    await expect
      .element(screen.getByText(/with [1-9]\d* errors/))
      .toBeInTheDocument();

    const progress = readProgressSnackbar();
    expect(progress.errorCount).toBeGreaterThan(0);
    expect(progress.value).toBeCloseTo(
      ((progress.importCount + progress.errorCount) / progress.rowCount) * 100,
    );

    finishRemainingBatchesFast();

    await expect
      .element(screen.getByText(/Import complete/))
      .toBeInTheDocument();
  });

  it("lists each refused row with its reason, imports the others, and keeps the count equal to the list", async () => {
    isRowRejected = (data) => data?.first_name === "Bad";
    createDelay = 0;
    const screen = await render(<ImportHarness />);

    await selectCsvFile(
      [
        "first_name,last_name",
        "Ada,One",
        "Bad,Two",
        "Ada,Three",
        "Bad,Four",
        "Ada,Five",
      ].join("\n"),
    );
    await expect.element(importButton(screen)).toBeEnabled();
    await importButton(screen).click();

    await expect
      .element(screen.getByText("3 records imported, 2 rows failed."))
      .toBeInTheDocument();
    const items = Array.from(document.querySelectorAll("[role=dialog] li"));
    expect(items.map((item) => item.textContent)).toEqual([
      "Row 2 — Refused (The backend refused this row)",
      "Row 4 — Refused (The backend refused this row)",
    ]);
    expect(createdCount).toBe(3);
  });

  it("numbers refused rows by their place in the whole file, not in their batch", async () => {
    isRowRejected = (data) => data?.first_name === "Bad";
    createDelay = 0;
    const screen = await render(<ImportHarness />);

    // Batches hold 10 rows: rows 12 and 25 sit in the second and third batch
    const rows = Array.from({ length: 25 }, (_, index) =>
      index + 1 === 12 || index + 1 === 25 ? "Bad,Row" : `Ada${index},Row`,
    );
    await selectCsvFile(["first_name,last_name", ...rows].join("\n"));
    await expect.element(importButton(screen)).toBeEnabled();
    await importButton(screen).click();

    await expect
      .element(screen.getByText("23 records imported, 2 rows failed."))
      .toBeInTheDocument();
    const items = Array.from(document.querySelectorAll("[role=dialog] li"));
    expect(items.map((item) => item.textContent)).toEqual([
      "Row 12 — Refused (The backend refused this row)",
      "Row 25 — Refused (The backend refused this row)",
    ]);
  });

  it("caps the listed errors at 500 and says how many more there are", async () => {
    isRowRejected = () => true;
    createDelay = 0;
    const screen = await render(<ImportHarness />);

    await selectCsvFile(
      [
        "first_name,last_name",
        ...Array.from({ length: 520 }, (_, index) => `Ada${index},Lovelace`),
      ].join("\n"),
    );
    await expect.element(importButton(screen)).toBeEnabled();
    await importButton(screen).click();

    await expect
      .element(screen.getByText("…and 20 more not listed"))
      .toBeInTheDocument();
    expect(document.querySelectorAll("[role=dialog] li")).toHaveLength(500);
    await expect
      .element(screen.getByText("0 records imported, 520 rows failed."))
      .toBeInTheDocument();
  });

  it("shows no error report when every row imports", async () => {
    createDelay = 0;
    const screen = await render(<ImportHarness />);

    await startImport(screen);

    await expect
      .element(screen.getByText(/Import complete/))
      .toBeInTheDocument();
    expect(document.querySelector("[role=dialog]")).toBeNull();
  });
});
