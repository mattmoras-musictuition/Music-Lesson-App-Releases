// ============================================================
// NotLoadedBanner.js — interim red strip shown for the whole session when
// the app did not fully load (v2.50.0). Overlays the top edge and lets
// clicks through, like the DEV MODE strip, so no page layout shifts.
// ============================================================

import React from "react";

export const NOT_LOADED_TEXT =
  "Not fully loaded — the app couldn't reach the database when it started. Nothing you change will be saved. Quit and reopen once you're online.";

export function NotLoadedBanner({ fullyLoaded, offsetTop = 0 }) {
  if (fullyLoaded) return null;
  return (
    <div role="alert" style={{ position: "fixed", top: offsetTop, left: 0, right: 0, zIndex: 99998, background: "#B91C1C", color: "#fff", textAlign: "center", fontSize: 13, fontWeight: 700, lineHeight: 1.35, padding: "5px 84px", fontFamily: "'DM Sans', sans-serif", pointerEvents: "none" }}>
      {NOT_LOADED_TEXT}
    </div>
  );
}
