import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./index.css";
import { useWorkspaceStore } from "./stores/useWorkspaceStore";

window.matchMedia("(prefers-color-scheme: light)").addEventListener("change", () => {
  useWorkspaceStore.getState().refreshSystemTheme();
});

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
