import { autoMount } from "./auto";
import * as api from "./index";

declare global {
  interface Window {
    Loot?: typeof api;
  }
}

window.Loot = api;
// Captured now: currentScript is only set while the bundle executes.
const loader = document.currentScript;
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => autoMount(document, loader));
else autoMount(document, loader);
