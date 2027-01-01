import { QueryClient } from "@tanstack/react-query";
import { createRouter, rootRouteId } from "@tanstack/react-router";
import { describe, expect, it } from "vitest";

import { routeTree } from "@/routeTree.gen";
import { Route as indexRoute } from "@/routes/_authenticated/index";

// Match routes without running loaders or rendering: loaders may need a server or
// network the test run lacks, and jsdom never loads the stylesheets React waits on.
describe("App routing", () => {
  it("redirects the former Home to Da leggere", () => {
    const beforeLoad = indexRoute.options.beforeLoad;
    if (typeof beforeLoad !== "function") throw new Error("Missing index redirect");

    expect(() => beforeLoad(undefined as never)).toThrow(
      expect.objectContaining({ options: expect.objectContaining({ to: "/da-leggere", replace: true }) }),
    );
  });

  it("matches a page for / instead of falling back to not found", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });

    const matches = router.matchRoutes("/");

    expect(matches.at(-1)?.routeId).not.toBe(rootRouteId);
  });
});
