---
description: "Smart Secretary panels for the dsh web client: a digital-employee library, a usage dashboard, and a personal app list, each registered as a global sidebar panel."
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-smart-secretary

English | [中文](README.zh.md)

## Summary

Three Smart Secretary panels sit beside the Harness's own surfaces in the Web sidebar. **Digital employees** filters, sorts, and saves the employee library and opens one record's facts and suggested prompts. **Dashboard** reports live workspace counts next to the prototype's task and category charts. **My apps** lists what this browser used or saved. The native Conversation view stays the default surface, and any panel can hand the reader back to it. The package also owns the sidebar's top-left identity: the Smart Secretary logo with its name and tagline.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

Select **Digital employees**, **Dashboard**, or **My apps** in the sidebar. Each entry opens its own main panel; selecting the entry again, or **Start Conversation** from a record, returns to the Session view, which remains the surface a fresh browser lands on. Every panel keeps its own local view state while it is open, and the shared library state survives switching panels and reloading.

### Digital employees

The search field filters by employee name and summary; the two tabs separate single employees from employee teams, the three sort buttons order the list by the recorded sequence, the prototype's popularity order, or newest first, and the category chips narrow it to one business category. A card shows the employee's initial, name, summary, category, and tags; its pin toggles the saved flag, and the card itself opens a detail dialog with the cumulative use count, category, version, update time, maintaining team, and three suggested prompts. **Use this employee** records the employee in the recency list and hands the reader back to the Conversation view.

### Dashboard

Three cards report values this browser actually knows: the workspace's Session count, the number of recently used employees, and the number of saved employees. The remaining cards are the prototype's presentation data: task volume over the last seven days as bars and as a trend line, labelled by weekday, and the category share of platform usage.

### My apps

**Recent** lists the employees this browser used, most recent first, and **Saved** lists the pinned ones, both in the order the shared store keeps. Each card repeats the employee's identity and summary, carries a pin that removes it from the saved list, and opens the Conversation view through **Open**. An empty list explains which list is empty and offers a control that opens the Digital employees panel.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

### Registration

Each panel is a keyed entry in the `main` slot plus one `sidebar.panellist` list entry, both registered through `ctx.slots.inject()`, so the entries follow late slot declaration, locale changes, and teardown. The sidebar id, the main key, and the layout selection are one value per panel: the panel face calls `ctx.layout.selectPanel` with the panel's own id, or with `null` to return to the Session view. The plugin requires the `slots`, `layout`, and `locale` services and registers one dictionary namespace, so the sidebar captions and all panel copy follow the active language. One more inject registers the `sidebar.brand.mark` and `sidebar.brand.name` occupants as a pair, at a priority below the generic official mark: the Smart Secretary identity is this build's product, so it shadows a generic occupant of the same cell while still yielding to a lower rank.

### The shared library state

One store handle is created in the assembly point, and the single instance it mints is handed to every seat through the business face rather than mounted as a store seat, so the recency and saved lists are one account rather than four. The state is a pair of id lists persisted under `dsh.smart-secretary.library.v1`, written only through the two declared actions: saving toggles membership, and remembering an employee moves it to the head of the recency list and trims that list to its limit. The face carries a bound selector hook, so a change in one panel is visible in the others. The workbench Hero reads the same instance: it occupies a `session-maybe` cell, which renders before a blank Session has an id, and a scoped store seat cannot resolve without one.

### Presentation data

The employee library and both charts are the prototype's own dataset, carried as data: names, summaries, categories, and tags are business records, and everything that reads as chrome comes from the dictionary. The brand mark is the package's only image, and it is not a bundle input: the component renders the shell's public URL `/smart-secretary/brand-logo.png`, so the client bundle still carries no image pipeline of its own.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

These pages cover the shell the panels plug into and the data they read.

- [ui-sidebar](../ui-sidebar/README.md) — the panel list these entries register into.
- [ui-layout](../ui-layout/README.md) — the keyed `main` slot the panels occupy and the selection the panel face drives.
- [ui-slots](../ui-slots/README.md) — the slot registration contract, the composed props, and the store seat.
- [ui-session](../ui-session/README.md) — the standard session hooks the Dashboard reads.
- [store](../store/README.md) — the store handle, actions, and persistence this plugin shares across panels.
- [ui-primitives](../ui-primitives/README.md) — the buttons, input, and modal the panels render.
- [locale](../locale/README.md) — the dictionary registry the panel copy is installed into.

-----

<a id="model-experience"></a>
## Model Experience

None, as the package is a browser-side presentation of bundled demo panels; it registers nothing model-facing.

#### KV Cache effect

None; this package neither assembles nor sends a provider request.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

These limits define what the panels are today; they are current package constraints.

- **The panels show bundled data** — the employee library and both charts are the prototype's dataset. Nothing is read from a Host service, so a panel never reflects the real platform's records.
- **Only the three Dashboard numbers are live** — the Session count and the two library counts come from this browser; task volume and category share do not.
- **The library is this browser's** — the recency and saved lists live in `localStorage` under one key, so another browser, another profile, or a cleared storage starts empty, and no server holds them.
- **No login surface** — the prototype's login page is not carried over; the panels assume the profile the shell already authenticated.
- **The brand mark ships with the shell, not the plugin** — the sidebar logo is `apps/web/public/smart-secretary/brand-logo.png`, served from the built shell at an absolute URL. A plugin-only rebuild leaves the mark broken until the shell is rebuilt.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>

**Runtime invariant:** No companion is published. The package owns the global panels and one persisted browser-local store; it registers no host service and adds no model-facing contribution.