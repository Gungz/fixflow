import { expect, test, type Page } from "@playwright/test";

async function stubVideoFrames(page: Page) {
  await page.route(/^https:\/\/www\.youtube-nocookie\.com\//, (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/html",
      body: "<!doctype html><title>Stubbed video frame</title>",
    }),
  );
}

function harnessUrl(scenario: string, sid: string) {
  return `/s/e2e-${sid}?scenario=${scenario}&sid=${sid}`;
}

test.beforeEach(async ({ page }) => {
  await stubVideoFrames(page);
});

test("question guidance is visible and linked to the answer buttons", async ({
  page,
}) => {
  await page.goto(harnessUrl("lamp", "guidance"));

  await expect(
    page.getByRole("heading", {
      name: "Does the lamp flicker when plugged into a different outlet?",
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "How to Check", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText(/plug a working lamp into the same outlet/i),
  ).toBeVisible();

  const yesButton = page.getByRole("button", { name: "Yes, still flickers" });
  const noButton = page.getByRole("button", { name: "No, steady" });
  await expect(yesButton).toBeVisible();
  await expect(noButton).toBeVisible();

  const describedBy = await yesButton.getAttribute("aria-describedby");
  expect(describedBy).toBeTruthy();
  const guide = page.locator(`#${describedBy!.split(" ")[0]}`);
  await expect(guide).toContainText(/plug a working lamp/i);
  await expect(
    page.getByText("Video for This Question", { exact: true }),
  ).toBeVisible({
    timeout: 5_000,
  });
});

test("branch answer changes the question, instruction, focus, and video", async ({
  page,
}) => {
  await page.goto(harnessUrl("lamp", "branch-change"));

  // Wait for the first verified step video (title from the harness fixture).
  await expect(
    page.getByTitle("How to check if an outlet is causing flickering lights"),
  ).toBeVisible({ timeout: 5_000 });
  const firstIframe = page.locator("iframe.ff-video-player");
  const firstSrc = await firstIframe.getAttribute("src");
  expect(firstSrc).toContain("outletVid1");

  await page.evaluate(
    "window.__e2eHoldBranch = true; window.__e2eHoldVideo = true;",
  );
  await page.getByRole("button", { name: "Yes, still flickers" }).click();
  await expect(
    page.getByRole("button", { name: "Yes, still flickers" }),
  ).toBeDisabled();
  await expect(page.getByRole("button", { name: "No, steady" })).toBeDisabled();
  await expect(page.getByText("Preparing next step…")).toBeVisible();
  await page.evaluate("window.__e2eReleaseBranch && window.__e2eReleaseBranch()");

  await expect(
    page.getByRole("heading", {
      name: "After firmly reseating the bulb, does the flicker stop?",
    }),
  ).toBeVisible({ timeout: 5_000 });
  await expect(
    page.getByRole("heading", {
      name: "After firmly reseating the bulb, does the flicker stop?",
    }),
  ).toBeFocused();
  await expect(
    page.getByText(/switch off the lamp, let the bulb cool/i),
  ).toBeVisible();

  await expect(
    page.getByRole("status", { name: /video for this question/i }),
  ).toBeVisible();
  await expect(page.getByText("Finding videos for this question…")).toBeVisible();
  await expect(page.locator("iframe.ff-video-player")).toHaveCount(0);

  await page.evaluate("window.__e2eReleaseVideo && window.__e2eReleaseVideo()");
  await expect(page.getByTitle("How to reseat a light bulb safely")).toBeVisible({
    timeout: 5_000,
  });
  await expect(
    page.locator('section.ff-video[role="status"]'),
  ).toHaveCount(0);

  const nextIframe = page.locator("iframe.ff-video-player");
  const nextSrc = await nextIframe.getAttribute("src");
  expect(nextSrc).toContain("bulbVid222");
  expect(nextSrc).not.toBe(firstSrc);
  await expect(page.locator(`iframe[src="${firstSrc}"]`)).toHaveCount(0);
});

test("no stale or generic video remains when the next step has no verified video", async ({
  page,
}) => {
  await page.goto(harnessUrl("no-video", "no-video"));

  await expect(
    page.getByTitle("How to check if an outlet is causing flickering lights"),
  ).toBeVisible({ timeout: 5_000 });
  await expect(page.locator("iframe.ff-video-player")).toHaveCount(1);

  await page.getByRole("button", { name: "Yes, still flickers" }).click();
  await expect(
    page.getByRole("heading", {
      name: "After firmly reseating the bulb, does the flicker stop?",
    }),
  ).toBeVisible({ timeout: 5_000 });

  await expect(
    page.getByRole("heading", { name: "How to Check", exact: true }),
  ).toBeVisible();
  await expect(page.locator("iframe.ff-video-player")).toHaveCount(0);
  await expect(page.getByText("Video for This Question")).toHaveCount(0);
  await expect(
    page.getByRole("status", { name: /video for this question/i }),
  ).toHaveCount(0);
});

test("shows a pending skeleton while the step video resolves", async ({ page }) => {
  await page.addInitScript("window.__e2eHoldVideo = true;");
  await page.goto(harnessUrl("lamp", "pending"));

  await expect(
    page.getByRole("heading", {
      name: "Does the lamp flicker when plugged into a different outlet?",
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("status", { name: /video for this question/i }),
  ).toBeVisible();
  await expect(page.getByText("Finding videos for this question…")).toBeVisible();
  await expect(page.locator("iframe.ff-video-player")).toHaveCount(0);

  await page.evaluate("window.__e2eReleaseVideo && window.__e2eReleaseVideo()");
  await expect(
    page.getByTitle("How to check if an outlet is causing flickering lights"),
  ).toBeVisible({ timeout: 5_000 });
  await expect(
    page.getByRole("status", { name: /video for this question/i }),
  ).toHaveCount(0);
});

test("safety stop shows call_pro without a question or video lookup", async ({
  page,
}) => {
  await page.goto(harnessUrl("hazard", "hazard"));

  await expect(page.getByRole("alert")).toContainText(/licensed technician/i);
  await expect(page.locator(".ff-safety-call_pro")).toBeVisible();
  await expect(page.locator("section.ff-branch")).toHaveCount(0);
  await expect(page.getByText("How to Check")).toHaveCount(0);
  await expect(page.locator("section.ff-video")).toHaveCount(0);
  await expect(
    page.getByRole("status", { name: /video for this question/i }),
  ).toHaveCount(0);
});

test("reload preserves the answered step, instruction, video, and checked tools", async ({
  page,
}) => {
  await page.goto(harnessUrl("lamp", "reload"));

  await expect(
    page.getByTitle("How to check if an outlet is causing flickering lights"),
  ).toBeVisible({ timeout: 5_000 });
  await page.getByRole("button", { name: "Yes, still flickers" }).click();
  await expect(
    page.getByRole("heading", {
      name: "After firmly reseating the bulb, does the flicker stop?",
    }),
  ).toBeVisible({ timeout: 5_000 });
  await expect(page.getByTitle("How to reseat a light bulb safely")).toBeVisible({
    timeout: 5_000,
  });

  const dryCloth = page.getByRole("checkbox", { name: "Dry cloth" });
  await dryCloth.check();
  await expect(dryCloth).toBeChecked();

  await page.reload();

  await expect(
    page.getByRole("heading", {
      name: "After firmly reseating the bulb, does the flicker stop?",
    }),
  ).toBeVisible();
  await expect(
    page.getByText(/switch off the lamp, let the bulb cool/i),
  ).toBeVisible();
  await expect(page.getByTitle("How to reseat a light bulb safely")).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Dry cloth" })).toBeChecked();
});

test("keyboard activation announces busy state and moves focus to the next question", async ({
  page,
}) => {
  await page.goto(harnessUrl("lamp", "keyboard"));
  await expect(
    page.getByTitle("How to check if an outlet is causing flickering lights"),
  ).toBeVisible({ timeout: 5_000 });
  await page.evaluate("window.__e2eHoldBranch = true;");

  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("button", { name: "Yes, still flickers" }),
  ).toBeFocused();
  await page.keyboard.press("Enter");

  await expect(page.locator("section.ff-branch")).toHaveAttribute(
    "aria-busy",
    "true",
  );
  await expect(page.getByText("Preparing next step…")).toBeVisible();
  await page.evaluate("window.__e2eReleaseBranch && window.__e2eReleaseBranch()");

  const nextHeading = page.getByRole("heading", {
    name: "After firmly reseating the bulb, does the flicker stop?",
  });
  await expect(nextHeading).toBeVisible({ timeout: 5_000 });
  await expect(nextHeading).toBeFocused();
});

test("shows two verified videos for a step when both are relevant", async ({
  page,
}) => {
  await page.goto(harnessUrl("two-videos", "two-videos"));

  await expect(
    page.getByText("Video 1 for This Question"),
  ).toBeVisible({ timeout: 5_000 });
  await expect(page.getByText("Video 2 for This Question")).toBeVisible();
  await expect(page.locator("iframe.ff-video-player")).toHaveCount(2);
  await expect(page.locator("#ff-step-video")).toHaveCount(1);
  await expect(page.locator("#ff-step-video-2")).toHaveCount(1);
  await expect(
    page.getByTitle("Outlet tester walkthrough for flickering lights"),
  ).toBeVisible();
});

test("shows a transcript-match Luxor receipt above the verified video", async ({
  page,
}) => {
  await page.goto(harnessUrl("verified-video", "verified-video"));

  await expect(
    page.getByText("Video for This Question", { exact: true }),
  ).toBeVisible({ timeout: 5_000 });
  const receipt = page.locator("figure.ff-receipt");
  await expect(receipt).toBeVisible();
  await expect(receipt).toContainText("Verified by FixFlow");
  await expect(receipt).toContainText("Outlet check shown in video");
  await expect(receipt).toContainText("sbx_transcript_123");
  await expect(page.locator("figure.ff-receipt + section.ff-video")).toHaveCount(
    1,
  );
});

test("branch failure shows an inline alert, re-enables buttons, and keeps the old board", async ({
  page,
}) => {
  await page.goto(harnessUrl("failure", "failure"));

  const firstIframe = page.getByTitle(
    "How to check if an outlet is causing flickering lights",
  );
  await expect(firstIframe).toBeVisible({ timeout: 5_000 });

  const noButton = page.getByRole("button", { name: "No, steady" });
  await noButton.click();
  await expect(page.getByRole("alert")).toContainText(
    /couldn't update the board\. try again\./i,
  );
  await expect(noButton).not.toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Yes, still flickers" }),
  ).not.toBeDisabled();
  await expect(
    page.getByRole("heading", {
      name: "Does the lamp flicker when plugged into a different outlet?",
    }),
  ).toBeVisible();
  await expect(firstIframe).toBeVisible();
});

test("fallback question offers a free-text box that steers the board", async ({
  page,
}) => {
  await page.goto(harnessUrl("fallback", "freeform"));

  await expect(
    page.getByRole("heading", {
      name: "The AI guide failed. Is it better or worse now?",
    }),
  ).toBeVisible();
  await expect(
    page.getByText(
      "Tap an answer to retry the AI guide, or type what changed in your own words.",
    ),
  ).toBeVisible();
  const textbox = page.getByLabel("Or Tell FixFlow What You See");
  await expect(textbox).toBeVisible();
  await expect(textbox).toHaveAccessibleDescription(
    /not sure which button fits/i,
  );

  await page.evaluate("window.__e2eHoldBranch = true;");
  await textbox.fill("The fan spins now, but the air is still warm.");
  await page.getByRole("button", { name: "Send to FixFlow" }).click();

  await expect(page.locator("section.ff-branch")).toHaveAttribute(
    "aria-busy",
    "true",
  );
  await expect(
    page.getByRole("button", { name: "Send to FixFlow" }),
  ).toBeDisabled();
  await expect(page.getByRole("button", { name: "Better" })).toBeDisabled();
  await expect(page.getByText("Preparing next step…")).toBeVisible();

  await page.evaluate("window.__e2eReleaseBranch && window.__e2eReleaseBranch()");
  const nextHeading = page.getByRole("heading", {
    name: "After firmly reseating the bulb, does the flicker stop?",
  });
  await expect(nextHeading).toBeVisible({ timeout: 5_000 });
  await expect(nextHeading).toBeFocused();
});

test("marking the issue solved shows feedback, persists it, and can reopen diagnosis", async ({
  page,
}) => {
  await page.goto(harnessUrl("lamp", "solved-feedback"));

  await page.getByRole("button", { name: "Yes, mark as solved" }).click();

  const heading = page.getByRole("heading", { name: "Issue solved" });
  await expect(heading).toBeVisible();
  await expect(heading).toBeFocused();
  await expect(
    page.getByText(
      "You marked this as fixed. FixFlow stopped asking questions.",
    ),
  ).toBeVisible();
  await expect(page.locator("section.ff-branch")).toHaveCount(0);

  const howToCheck = page.getByRole("button", { name: "How to Check" });
  await expect(howToCheck).toHaveAttribute("aria-pressed", "false");
  await howToCheck.click();
  await expect(howToCheck).toHaveAttribute("aria-pressed", "true");
  await page
    .getByLabel("Anything confusing or missing?")
    .fill("The steps were clear.");
  await page.getByRole("button", { name: "Send feedback" }).click();

  await expect(
    page.getByText("Thanks — feedback saved."),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Send feedback" }),
  ).toHaveCount(0);

  await page.reload();
  await expect(page.getByRole("heading", { name: "Issue solved" })).toBeVisible();
  await expect(
    page.getByText("Thanks — feedback saved."),
  ).toBeVisible();

  await page
    .getByRole("button", { name: "Not fixed after all? Continue diagnosis" })
    .click();
  await expect(
    page.getByRole("heading", {
      name: "Does the lamp flicker when plugged into a different outlet?",
    }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Yes, mark as solved" })).toBeVisible();
});

test("skipping solved feedback leaves the solved state without sending feedback", async ({
  page,
}) => {
  await page.goto(harnessUrl("lamp", "solved-skip"));

  await page.getByRole("button", { name: "Yes, mark as solved" }).click();
  await expect(page.getByRole("heading", { name: "Issue solved" })).toBeVisible();

  await page.getByRole("button", { name: "Skip" }).click();
  await expect(page.getByText("No feedback sent.")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Send feedback" }),
  ).toHaveCount(0);
});

test("free-text failure keeps the typed text and re-enables the form", async ({
  page,
}) => {
  await page.goto(harnessUrl("failure", "freeform-failure"));

  const textbox = page.getByLabel("Or Tell FixFlow What You See");
  await textbox.fill("The fan spins now, but the air is still warm.");
  await page.getByRole("button", { name: "Send to FixFlow" }).click();

  await expect(page.getByRole("alert")).toContainText(
    /couldn't update the board\. try again\./i,
  );
  await expect(textbox).toHaveValue(
    "The fan spins now, but the air is still warm.",
  );
  await expect(
    page.getByRole("button", { name: "Send to FixFlow" }),
  ).not.toBeDisabled();
});
