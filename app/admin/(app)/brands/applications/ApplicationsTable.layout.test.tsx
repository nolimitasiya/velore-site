// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";

vi.mock("./StatusSelect", () => ({ default: () => null }));
vi.mock("./ApplicationNotesButton", () => ({ default: () => null }));
vi.mock("./OnboardButton", () => ({ default: () => null }));

import ApplicationsTable from "./ApplicationsTable";

afterEach(cleanup);

describe("Brand applications table layout", () => {
  it("preserves all thirteen columns and matches the scroll track to their total width", () => {
    render(React.createElement(ApplicationsTable, { items: [] }));
    const table = screen.getByRole("table");
    const headings = within(table).getAllByRole("columnheader");
    expect(headings.map((heading) => heading.textContent?.trim())).toEqual([
      "Contact", "Email", "Phone", "Website", "Social", "Source", "Campaign",
      "Content", "Status", "Created", "Stage", "Onboarding", "Notes",
    ]);
    const columns = Array.from(table.querySelectorAll("colgroup > col")) as HTMLElement[];
    expect(columns).toHaveLength(13);
    expect(columns.reduce((sum, col) => sum + Number.parseFloat(col.style.width), 0)).toBe(2360);
    expect(table.classList.contains("table-fixed")).toBe(true);
    expect(table.classList.contains("min-w-[2360px]")).toBe(true);
    expect(table.style.overflowWrap).toBe("anywhere");
    const top = screen.getByRole("region", { name: "Brand applications horizontal scrollbar" });
    expect(top.firstElementChild?.classList.contains("min-w-[2360px]")).toBe(true);
  });

  it("synchronises horizontal scrolling in both directions", () => {
    render(React.createElement(ApplicationsTable, { items: [] }));
    const top = screen.getByRole("region", { name: "Brand applications horizontal scrollbar" });
    const bottom = screen.getByRole("region", { name: "Brand applications table" });
    top.scrollLeft = 400;
    fireEvent.scroll(top);
    expect(bottom.scrollLeft).toBe(400);
    bottom.scrollLeft = 780;
    fireEvent.scroll(bottom);
    expect(top.scrollLeft).toBe(780);
  });

  it("keeps both scroll regions keyboard focusable and the empty message across all columns", () => {
    render(React.createElement(ApplicationsTable, { items: [] }));
    const top = screen.getByRole("region", { name: "Brand applications horizontal scrollbar" });
    const bottom = screen.getByRole("region", { name: "Brand applications table" });
    expect(top.tabIndex).toBe(0);
    expect(bottom.tabIndex).toBe(0);
    expect(top.classList.contains("min-w-0")).toBe(true);
    expect(bottom.classList.contains("min-w-0")).toBe(true);
    const empty = screen.getByRole("cell", { name: "No applications found." });
    expect(empty.getAttribute("colspan")).toBe("13");
    expect(empty.classList.contains("text-left")).toBe(true);
  });
});
