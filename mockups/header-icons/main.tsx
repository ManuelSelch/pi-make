import { createRoot } from "react-dom/client";
import { createTheme, MantineProvider } from "@mantine/core";
import { Agentation } from "agentation";
import { seedAgentationSettings } from "../dev-toolbar/agentation-settings";
import { HeaderMockup, type Concept, type Layout } from "./HeaderMockup";
import "@mantine/core/styles.css";
import "./styles.css";
import "../dev-toolbar/embed.css";

const query = new URLSearchParams(location.search);
const concept = query.get("concept");
const state = query.get("state");
const variant: Concept = concept === "directional" || concept === "labeled" || concept === "panel-focus" || concept === "current" ? concept : "panel-local";
const layout: Layout = state === "hidden" || state === "expanded" ? state : "split";

document.body.toggleAttribute("data-dev-preview", query.get("embed") === "1");
if (import.meta.env.DEV) seedAgentationSettings();
const theme = createTheme({ defaultRadius: "md", fontFamily: "system-ui, -apple-system, sans-serif" });

createRoot(document.getElementById("root")!).render(
  <MantineProvider theme={theme} forceColorScheme="dark">
    <HeaderMockup variant={variant} initialLayout={layout} />
    {import.meta.env.DEV && <Agentation className="mockup-annotation-toolbar" />}
  </MantineProvider>,
);
