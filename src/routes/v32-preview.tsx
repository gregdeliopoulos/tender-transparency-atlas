import { createFileRoute } from "@tanstack/react-router";
import { useMemo } from "react";
import { V32Preview } from "@/components/v32/v32-preview";
import { createLiveV32Source } from "@/lib/v32-api";
import { getV32PublishableKey } from "@/lib/v32-config";

const TITLE = "Δοκιμαστική έκδοση v3.2 — Διαφάνεια Δημοσίων Συμβάσεων";
const DESC = "Πειραματικό αποτέλεσμα υπό όρους: δείκτες ΚΗΜΔΗΣ v3.2 για δήμους Κεντρικής Μακεδονίας.";

export const Route = createFileRoute("/v32-preview")({
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESC },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESC },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Page,
});

function Page() {
  const source = useMemo(() => {
    const key = getV32PublishableKey();
    return key ? createLiveV32Source(key) : null;
  }, []);
  return <V32Preview source={source} />;
}
