import { createFileRoute, redirect } from "@tanstack/react-router";

// Keep existing bookmarks and the installed app's start URL working.
export const Route = createFileRoute("/_authenticated/")({
  beforeLoad: () => {
    throw redirect({ to: "/da-leggere", replace: true, statusCode: 301 });
  },
});
