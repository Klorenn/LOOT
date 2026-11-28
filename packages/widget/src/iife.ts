import { autoMount } from "./auto";
import * as api from "./index";

declare global {
  interface Window {
    Loot?: typeof api;
  }
}

window.Loot = api;
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => autoMount());
else autoMount();
