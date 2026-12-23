"use client";

import { useSyncExternalStore } from "react";
import { THEME_KEY } from "@/lib/theme";
import { Segmented } from "./ui/controls";

type Theme = "system" | "light" | "dark";

const subscribe = (cb: () => void) => {
  const o = new MutationObserver(cb);
  o.observe(document.documentElement, { attributeFilter: ["data-theme"] });
  return () => o.disconnect();
};

export function ThemePicker() {
  const theme = useSyncExternalStore<Theme>(subscribe, () => (document.documentElement.dataset.theme as Theme) ?? "system", () => "system");
  return (
    <Segmented
      label="Theme" name="theme" value={theme} options={[["system", "System"], ["light", "Light"], ["dark", "Dark"]]}
      onChange={(t) => {
        if (t === "system") delete document.documentElement.dataset.theme;
        else document.documentElement.dataset.theme = t;
        try {
          localStorage.setItem(THEME_KEY, t);
        } catch {} // storage blocked: the choice lasts until the page is closed
      }}
    />
  );
}
