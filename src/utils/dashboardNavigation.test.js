import assert from "node:assert/strict";
import test from "node:test";

import {
  getDashboardNavigationDirection,
  getDashboardNavigationTarget,
} from "./dashboardNavigation.js";

const navigation = ["meals", "balance", "home", "information", "settings"]
  .map((id) => ({ id }));

const direction = (fromPath, toPath) => getDashboardNavigationDirection({
  fromPath,
  toPath,
  basePath: "/dashboard",
  navigation,
});

test("dashboard sections animate in opposite directions based on their tab order", () => {
  assert.equal(direction("/dashboard/home", "/dashboard/information"), 1);
  assert.equal(direction("/dashboard/information", "/dashboard/home"), -1);
});

test("entering a nested section reverses direction when returning to its parent", () => {
  assert.equal(direction("/dashboard/information", "/dashboard/information/all-members"), 1);
  assert.equal(direction("/dashboard/information/all-members", "/dashboard/information"), -1);
});

test("keeps an explicit manager month in the route search instead of the pathname", () => {
  assert.deepEqual(
    getDashboardNavigationTarget("/dashboard/manager/monthly-basic-overview?month=2026-12", ""),
    {
      pathname: "/dashboard/manager/monthly-basic-overview",
      search: "?month=2026-12",
      hash: "",
    }
  );
});

test("preserves the current search when the destination has no query", () => {
  assert.equal(
    getDashboardNavigationTarget("/dashboard/manager/menu", "?month=2026-12").search,
    "?month=2026-12"
  );
});
