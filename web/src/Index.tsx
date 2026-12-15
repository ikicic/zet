import "./MapLibreCompatibility";
import { createRoot } from "preact/compat/client";
import App from "./App";

const container = document.getElementById("root");
if (!container) throw new Error("Failed to find the root element");
createRoot(container).render(<App />);
