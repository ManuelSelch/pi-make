import { createRoot } from "react-dom/client";
import { createTheme, MantineProvider } from "@mantine/core";
import { Agentation } from "agentation";
import { seedAgentationSettings } from "../dev-toolbar/agentation-settings";
import { ServerPickerMockup } from "./ServerPickerMockup";
import "@mantine/core/styles.css";
import "./styles.css";
import "../dev-toolbar/embed.css";

const params = new URLSearchParams(location.search);
document.body.toggleAttribute("data-dev-preview", params.get("embed") === "1");
if (import.meta.env.DEV) seedAgentationSettings();

const theme = createTheme({ primaryColor: "blue", defaultRadius: "sm", fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif' });

createRoot(document.getElementById("root")!).render(
  <MantineProvider theme={theme} forceColorScheme="dark">
    <ServerPickerMockup empty={params.get("state") === "empty"} />
    {import.meta.env.DEV && <Agentation className="mockup-annotation-toolbar" />}
  </MantineProvider>,
);
