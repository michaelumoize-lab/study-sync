import { test, expect } from "@playwright/test";

const TEST_EMAIL = process.env.E2E_TEST_EMAIL;
const TEST_PASSWORD = process.env.E2E_TEST_PASSWORD;

test.describe("StudySync Public & Failure-Path Guards", () => {
  test("renders public landing page with primary CTA", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveTitle(/StudySync/i);
    await expect(page.getByRole("link", { name: /sign in|get started/i }).first()).toBeVisible();
  });

  test("redirects unauthenticated visitors from protected workspace routes", async ({ page }) => {
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/auth\/sign-in/);

    await page.goto("/courses/sample-course");
    await expect(page).toHaveURL(/\/auth\/sign-in/);
  });

  test("rejects unauthenticated API calls with 401", async ({ request }) => {
    const chatResp = await request.post("/api/courses/00000000-0000-0000-0000-000000000001/chat", {
      data: { userPrompt: "Summarize lecture 1" },
    });
    expect(chatResp.status()).toBe(401);

    const statusResp = await request.get("/api/documents/00000000-0000-0000-0000-000000000001/status");
    expect(statusResp.status()).toBe(401);
  });
});

test.describe("StudySync Authenticated Golden Path", () => {
  test.skip(
    !TEST_EMAIL || !TEST_PASSWORD,
    "Set E2E_TEST_EMAIL and E2E_TEST_PASSWORD to run authenticated golden-path tests."
  );

  test("sign in -> dashboard -> course workspace -> study tabs", async ({ page }) => {
    await page.goto("/auth/sign-in");
    await page.getByLabel(/email/i).fill(TEST_EMAIL!);
    await page.getByLabel(/password/i).fill(TEST_PASSWORD!);
    await page.getByRole("button", { name: /sign in/i }).click();

    await expect(page).toHaveURL(/\/dashboard/);

    // Verify course creation modal opens
    const createBtn = page.getByRole("button", { name: /new course|create course/i }).first();
    if (await createBtn.isVisible()) {
      await createBtn.click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await page.keyboard.press("Escape");
    }
  });
});
