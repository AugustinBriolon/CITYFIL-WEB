import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildAccountSummary } from "@tests/fixtures/account-summary";

import { launchMetrics } from "@/lib/account/launch-metrics";

import { AdminConsole, type AdminConsoleProps } from "./admin-console";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const ada = buildAccountSummary({ id: "aaaaaaaa-0000-4000-8000-000000000000", displayName: "Ada", runCount: 3 });
const bob = buildAccountSummary({
  id: "bbbbbbbb-0000-4000-8000-000000000000",
  displayName: "Bob",
  visibility: "public",
  stravaConnected: false,
  runCount: 7,
});

function renderConsole(overrides: Partial<AdminConsoleProps> = {}) {
  const props: AdminConsoleProps = {
    accounts: [ada, bob],
    signalsByAccount: {},
    launchMetrics: launchMetrics([], new Date("2026-11-12T12:00:00Z")),
    storeTaps: [],
    streetReports: [],
    reviewStreetReportAction: vi.fn().mockResolvedValue({ status: "success", message: "ok" }),
    setVisibilityAction: vi.fn().mockResolvedValue({ status: "success", message: "ok" }),
    setRankingStatusAction: vi.fn().mockResolvedValue({ status: "success", message: "ok" }),
    revokeSessionsAction: vi.fn().mockResolvedValue({ status: "success", message: "ok" }),
    syncAction: vi.fn().mockResolvedValue({ status: "success", syncedRuns: 0 }),
    deleteAction: vi.fn().mockResolvedValue({ status: "success", message: "Account deleted" }),
    signOutAction: vi.fn(),
    ...overrides,
  };
  render(<AdminConsole {...props} />);
  return props;
}

describe("AdminConsole", () => {
  // The fixtures' last sync is dated: pin "now" next to it so it never turns stale as the calendar moves on.
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-12T12:00:00Z"));
  });
  afterAll(() => vi.useRealTimers());

  it("shows fleet totals", () => {
    renderConsole();
    const totals = screen.getAllByRole("definition").map((cell) => cell.textContent);
    // Accounts, Public, Runs, Need attention (Bob has no Strava link); the launch grid follows.
    expect(totals.slice(0, 4)).toEqual(["2", "1", "10", "1"]);
  });

  it("keeps each runner's health and totals in the row itself, where a phone hides the columns", () => {
    const cleo = buildAccountSummary({ displayName: "Cleo", activityAccessDenied: true, runCount: 0 });
    renderConsole({ accounts: [cleo] });
    const row = screen.getByRole("button", { name: /Cleo/ });
    // Once for the phone line under the name, once for the wide table's column.
    expect(within(row).getAllByText("No activity access")).toHaveLength(2);
    expect(within(row).getByText(/0 runs/)).toBeInTheDocument();
  });

  it("shows launch retention as a share of the runners old enough to measure", () => {
    const now = new Date("2026-11-12T12:00:00Z");
    const joined = new Date("2026-11-01T12:00:00Z");
    renderConsole({
      launchMetrics: launchMetrics(
        [
          { joinedAt: joined, runCount: 4, runDatesSinceJoining: [new Date("2026-11-03T08:00:00Z")] },
          { joinedAt: joined, runCount: 0, runDatesSinceJoining: [] },
        ],
        now,
      ),
    });

    const launch = within(screen.getByRole("region", { name: "Launch" }));
    expect(launch.getAllByRole("definition").map((cell) => cell.textContent)).toEqual([
      "0",
      "50% · 1/2",
      "50% · 1/2",
      "—",
    ]);
    expect(launch.getAllByRole("row")).toHaveLength(9);
  });

  it("filters accounts as the admin types", async () => {
    renderConsole();
    await userEvent.type(screen.getByRole("searchbox", { name: "Search accounts" }), "bo");

    await waitFor(() => expect(screen.queryByRole("button", { name: /^Ada/ })).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: /^Bob/ })).toBeInTheDocument();
    expect(screen.getByText("1 of 2 accounts")).toBeInTheDocument();
  });

  it("says in the list which runner is out of rankings", () => {
    renderConsole({ accounts: [buildAccountSummary({ ...ada, rankingStatus: "held" }), bob] });

    expect(screen.getByRole("button", { name: /^Ada/ })).toHaveTextContent("held out of rankings");
    expect(screen.getByRole("button", { name: /^Bob/ })).not.toHaveTextContent("out of rankings");
  });

  it("marks the runner whose history does not look like running, and says why once opened", async () => {
    renderConsole({ signalsByAccount: { [ada.id]: ["11 runs traced within 1 m of the street centre line"] } });

    expect(screen.getByRole("button", { name: /^Ada/ })).toHaveTextContent("1 signal");
    expect(screen.getByRole("button", { name: /^Bob/ })).not.toHaveTextContent("signal");

    await userEvent.click(screen.getByRole("button", { name: /^Ada/ }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("11 runs traced within 1 m of the street centre line")).toBeInTheDocument();
  });

  it("opens an account and acts on it", async () => {
    const props = renderConsole();
    await userEvent.click(screen.getByRole("button", { name: /^Ada/ }));
    const dialog = await screen.findByRole("dialog");

    await userEvent.click(within(dialog).getByRole("radio", { name: "Public" }));
    expect(props.setVisibilityAction).toHaveBeenCalledWith(ada.id, "public");

    await userEvent.click(within(dialog).getByRole("radio", { name: "Held" }));
    await waitFor(() => expect(props.setRankingStatusAction).toHaveBeenCalledWith(ada.id, "held"));

    await userEvent.click(within(dialog).getByRole("button", { name: "Force sync" }));
    await waitFor(() => expect(props.syncAction).toHaveBeenCalledWith(ada.id));

    await userEvent.click(within(dialog).getByRole("button", { name: "Sign out everywhere" }));
    await waitFor(() => expect(props.revokeSessionsAction).toHaveBeenCalledWith(ada.id));
  });

  it("cannot sync an account without Strava", async () => {
    renderConsole();
    await userEvent.click(screen.getByRole("button", { name: /^Bob/ }));
    expect(within(await screen.findByRole("dialog")).getByRole("button", { name: "Force sync" })).toBeDisabled();
  });

  it("only deletes after the display name is typed", async () => {
    const props = renderConsole();
    await userEvent.click(screen.getByRole("button", { name: /^Ada/ }));
    const dialog = await screen.findByRole("dialog");
    const deleteButton = within(dialog).getByRole("button", { name: "Delete" });

    expect(deleteButton).toBeDisabled();
    await userEvent.type(within(dialog).getByRole("textbox", { name: /to confirm/ }), "Ada");
    await userEvent.click(deleteButton);

    await waitFor(() => expect(props.deleteAction).toHaveBeenCalledWith(ada.id));
  });
});
