import React from "react";
import ReactDOM from "react-dom/client";

import "./styles/tokens.css";
import "./styles/global.css";
import "./styles/shell.css";
import "./styles/workspace.css";
import "./styles/views.css";

import App from "./App";

if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) {
  document.documentElement.dataset.nativeGlass = "true";
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
