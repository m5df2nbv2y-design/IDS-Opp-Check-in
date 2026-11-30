import type { RecipientOpportunity } from "@/lib/client-response";

/**
 * Fictional data for the admin-only recipient preview.
 *
 * Deliberately shaped as RecipientOpportunity — the same allowlisted payload a
 * real recipient receives — so the preview cannot accidentally demonstrate a
 * field the recipient would never be sent. One project has no creation date, so
 * the "date unavailable" state is visible rather than theoretical.
 */
export const PREVIEW_CONTACT = "Taylor Example";

export const PREVIEW_ITEMS: RecipientOpportunity[] = [
  {
    id: "fictional-meadow",
    projectName: "Meadow View Playground",
    location: "Boulder, CO",
    createdDate: "2026-02-11",
    selectedStage: null,
    selectedCloseDate: null,
    currentCloseDate: "2027-05-15",
    selectedLossReason: null,
    comment: "",
  },
  {
    id: "fictional-river",
    projectName: "River Trail Climbing Area",
    location: null,
    createdDate: null,
    selectedStage: null,
    selectedCloseDate: null,
    currentCloseDate: "2027-08-01",
    selectedLossReason: null,
    comment: "",
  },
];
