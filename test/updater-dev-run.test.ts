import { describe, expect, it } from "bun:test";

import { updateLauncher } from "@/lib/updater";

describe("Updater: Dev Mode Bootstrapper Handoff", () => {
  it("simulates bootstrapper handoff in dev mode without exiting", async () => {
    const mockRelease = {
      version: "v2.0.1",
      title: "Test Release",
      url: "https://github.com",
      downloadUrl: "https://example.com/release.zip",
    };

    const phases: string[] = [];
    const result = await updateLauncher(mockRelease, {
      onProgress: (p) => {
        phases.push(p.phase);
      },
    });

    expect(result.success).toBe(true);
    expect(result.isDev).toBe(true);
    expect(phases).toContain("applying");
    expect(phases).toContain("completed");
  });
});
