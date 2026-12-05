# Generated code -- DO NOT EDIT BY HAND (normally)

This directory is normally fully generated and overwritten by the Convex
CLI (`npx convex dev` or `npx convex codegen`) based on `convex/schema.ts`
and the function files in `convex/`.

**Why these files are checked in here instead of being absent:** generating
them for real requires an authenticated Convex deployment, which this
take-home's build environment doesn't have (that's Harry's own free Convex
account to create). These four files were hand-written to exactly match
Convex's standard codegen output shape for this schema/function set, purely
so `npx tsc --noEmit` and editor type-checking work before you've run
`npx convex dev` for the first time.

**The first time you run `npx convex dev` against your own Convex project,
it will regenerate and overwrite these files automatically** -- that's
expected and correct; from then on, let the CLI own this directory.
