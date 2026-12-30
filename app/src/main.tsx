import React from "react";
import ReactDOM from "react-dom/client";
import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/500.css";
import "@fontsource/ibm-plex-sans/600.css";
import "@fontsource/ibm-plex-sans/700.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "@fontsource/dseg7-classic/700.css";
import "./styles/index.css";
import { App } from "./App";
import { AuthProvider } from "./contexts/AuthContext";
import GlassBackdrop from "./components/glass/GlassBackdrop";

// Tras un deploy, una pestaña abierta pide archivos que ya no existen: recarga para tomar la versión nueva.
window.addEventListener("vite:preloadError", () => window.location.reload());

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <GlassBackdrop />
    <AuthProvider>
      <App />
    </AuthProvider>
  </React.StrictMode>,
);
