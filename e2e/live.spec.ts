import { expect, test } from "@playwright/test";

test.describe("Live smoke (opt-in)", () => {
  test.skip(
    !process.env.E2E_LIVE,
    "Set E2E_LIVE=1 to run the live smoke against https://fixflow-teal.vercel.app",
  );

  test("live app serves a board and landing form", async ({ page }) => {
    await page.goto("https://fixflow-teal.vercel.app/");
    await expect(
      page.getByRole("button", { name: /start diagnosis/i }),
    ).toBeVisible();

    await page.goto(
      "https://fixflow-teal.vercel.app/s/daikin-ac-blinking-e4-802q",
    );
    await expect(page.locator(".fixflow-board")).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.locator(".ff-safety")).toBeVisible();
    await expect(page.getByTestId("board-fallback")).toHaveCount(0);
  });
});
