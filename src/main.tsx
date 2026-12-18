import React from "react";
import ReactDOM from "react-dom/client";

import "./assets/fonts/figtree/font.css";
import "./styles/tokens.css";
import "./styles/global.css";
import "./styles/shell.css";
import "./styles/workspace.css";
import "./styles/views.css";

import App from "./App";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
