import { createRoot } from "react-dom/client";
import { createTheme, MantineProvider } from "@mantine/core";
import { Agentation } from "agentation";
import { seedAgentationSettings } from "../dev-toolbar/agentation-settings";
import { QuickOpenMockup } from "./QuickOpenMockup";
import "@mantine/core/styles.css";
import "../dev-toolbar/embed.css";

const params = new URLSearchParams(location.search);
document.body.toggleAttribute("data-dev-preview", params.get("embed") === "1");
if (import.meta.env.DEV) seedAgentationSettings();
const theme = createTheme({ primaryColor: "blue", defaultRadius: "sm", fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif' });

createRoot(document.getElementById("root")!).render(
  <MantineProvider theme={theme} forceColorScheme="dark">
    <QuickOpenMockup hasSkills={params.get("state") !== "no-skills"} />
    {import.meta.env.DEV && <Agentation className="mockup-annotation-toolbar" />}
  </MantineProvider>,
);
