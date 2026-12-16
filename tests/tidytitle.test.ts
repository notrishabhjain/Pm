import { describe, expect, it } from "vitest";
import { needsTidy, stripFront, tidyTitle } from "../src/lib/tidyTitle";

describe("task headings, the way TaskMind writes them", () => {
  it("takes the greeting and the asking off the front", () => {
    expect(tidyTitle("Hi Rishabh, can you please send me the revised quote by Friday??").title).toBe("Send me the revised quote by Friday");
    expect(tidyTitle("hey RJ can you send the PO", 80, ["RJ", "Rishabh"]).title).toBe("Send the PO");
  });
  it("leaves a clean heading alone", () => {
    for (const t of ["Send the revised quote to Priya", "Asha to send revised quote", "Pay 25,000 to Sharma Ji"]) {
      expect(tidyTitle(t)).toEqual({ title: t, changed: false });
    }
  });
  it("strips modal fronts and trailing please", () => {
    expect(tidyTitle("please share the deployment status asap please").title).toBe("Share the deployment status asap");
    expect(tidyTitle("kindly confirm the venue.").title).toBe("Confirm the venue");
    expect(stripFront("hey bro, could you just check the PO")).toBe("check the PO");
  });
  it("uses the asking clause after thanks", () => {
    expect(tidyTitle("Thanks for the deck, please also share the excel").title).toBe("Share the excel");
  });
  it("keeps only the first line and cuts long ones at a word", () => {
    expect(tidyTitle("Review the vendor contract\nLegal wants comments by Thursday").title).toBe("Review the vendor contract");
    const long = tidyTitle("Prepare the quarterly business review deck covering revenue, churn, hiring plan, and the roadmap for the next two quarters in detail").title;
    expect(long.length).toBeLessThanOrEqual(81);
    expect(long.endsWith("…")).toBe(true);
  });
  it("offers a tidy heading only for chatty ones", () => {
    expect(needsTidy("Send the deck")).toBe(false);
    expect(needsTidy("hi, can you send the deck??")).toBe(true);
    expect(needsTidy("x".repeat(120))).toBe(true);
    expect(needsTidy("")).toBe(false);
  });
});
