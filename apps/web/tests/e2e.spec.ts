import { expect, test } from "@playwright/test";
import path from "path";

const SCREENSHOT_DIR = process.env.VERILENS_SCREENSHOT_DIR || "test-results/screenshots";

test("full VeriLens studio workflow across all 5 screens", async ({ page }) => {
  // 1. Screen 1: Workspace, 3-step guide strip, Help modal & Demo Gallery
  await page.goto("/", { waitUntil: "networkidle" });
  await expect(page.getByText("Check if a photo or video is real or AI-altered")).toBeVisible();
  await expect(page.getByTestId("welcome-steps-strip")).toBeVisible();
  await expect(page.getByTestId("demo-card-authentic_camera_photo")).toBeVisible();
  await expect(page.getByTestId("demo-card-flux_ai_portrait")).toBeVisible();
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, "screen1_workspace_ux.png"), fullPage: true });

  // Verify "How to use" modal opens & closes cleanly
  await page.getByTestId("open-guide-button").click();
  await expect(page.getByTestId("quick-guide-modal")).toBeVisible();
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, "screen1_guide_modal.png"), fullPage: true });
  await page.getByRole("button", { name: /Got it, let's start/i }).click();
  await expect(page.getByTestId("quick-guide-modal")).toBeHidden();

  // 2. Run Flux AI Portrait demo -> SSE stepper -> Screen 2: Image Forensic Inspector
  await page
    .getByTestId("demo-card-flux_ai_portrait")
    .getByRole("button", { name: /Run Forensic Inspection/i })
    .click();

  await page.waitForURL(/\/analysis\/vl_/, { timeout: 20_000 });
  await expect(page.getByTestId("image-inspector")).toBeVisible();
  await expect(page.getByTestId("verdict-gauge")).toBeVisible();
  await expect(page.getByText("Executive Forensic Reasoning")).toBeVisible();
  await page.waitForTimeout(950); // Allow Framer Motion radial gauge sweep to finish cleanly
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, "screen2_image_inspector_ux.png"), fullPage: true });

  // Test Image Inspector interactive tabs
  await page.getByRole("button", { name: /ELA \(Edits\)/i }).click();
  await page.getByRole("button", { name: "2D FFT" }).click();
  await page.getByRole("button", { name: /Split Compare/i }).click();

  // 3. Return to Workspace and run Deepfake Face-Swap Video demo -> Screen 3: Video Forensic Studio
  await page.goto("/");
  await page
    .getByTestId("demo-card-faceswap_interview_clip")
    .getByRole("button", { name: /Run Forensic Inspection/i })
    .click();

  await page.waitForURL(/\/analysis\/vl_/, { timeout: 25_000 });
  await expect(page.getByTestId("video-studio")).toBeVisible();
  await expect(page.getByText(/Temporal Anomaly Timeline/i)).toBeVisible();
  await expect(page.getByText(/Detected Faces/i)).toBeVisible();
  await page.waitForTimeout(950);
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, "screen3_video_studio_ux.png"), fullPage: true });

  // 4. Screen 4: Case History & Side-by-Side Comparison + Batch Queue
  await page.goto("/history");
  await expect(page.getByText("Case History & Side-by-Side Comparison")).toBeVisible();
  const checkboxes = page.locator('tbody input[type="checkbox"]');
  await expect(checkboxes.first()).toBeVisible({ timeout: 10_000 });
  const count = await checkboxes.count();
  expect(count).toBeGreaterThanOrEqual(2);
  await checkboxes.nth(0).check();
  await checkboxes.nth(1).check();
  const cmpPanel = page.getByTestId("comparison-panel");
  await expect(cmpPanel).toBeVisible();
  await expect(cmpPanel.getByText(/flux_ai_portrait\.png/i)).toBeVisible({ timeout: 10_000 });
  await expect(cmpPanel.getByText(/faceswap_interview_clip/i)).toBeVisible({ timeout: 10_000 });
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, "screen4_history_compare.png"), fullPage: true });

  await page.goto("/batch");
  await expect(page.getByText("Batch Forensic Queue")).toBeVisible();
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, "screen4_batch_queue.png"), fullPage: true });

  // 5. Screen 5: Model Observatory & Calibration Console
  await page.goto("/models");
  await expect(page.getByText("Model Observatory & Calibration Console")).toBeVisible();
  await expect(page.getByText("SigLIP2 + DINOv2 LoRA Ensemble")).toBeVisible();
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, "screen5_model_observatory.png"), fullPage: true });
});
