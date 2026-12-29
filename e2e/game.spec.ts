import { expect, test, type Browser, type Page } from "@playwright/test";

async function enter(page: Page, country: string) {
  await page.goto("/");
  await page.evaluate(() => localStorage.clear());
  await page.goto("/");
  await page.locator("#country-search").fill(country);
  await page.getByRole("option", { name: new RegExp(country) }).click();
  await page.getByRole("button", { name: "ENTER THE BOARD" }).click();
  await expect(page.locator("canvas")).toBeVisible({ timeout: 20_000 });
  const howto = page.getByRole("button", { name: "GOT IT" });
  await expect(howto).toBeVisible({ timeout: 10_000 });
  await howto.click();
  await expect(howto).toHaveCount(0);
}

async function placeAt(page: Page, dx: number, dy: number) {
  const canvas = page.locator("canvas");
  const box = await canvas.boundingBox();
  if (!box) throw new Error("no canvas");
  await canvas.click({ position: { x: box.width / 2 + dx, y: box.height / 2 + dy } });
}

test("three teams can place, watch detonation, and see results", async ({ browser }: { browser: Browser }) => {
  const countries = ["US", "JP", "BR"];
  const pages: Page[] = [];
  for (const country of countries) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await enter(page, country);
    pages.push(page);
  }

  // Wait until a countdown is underway so placements are legal.
  await expect(pages[0].locator(".clock")).toHaveText(/\d\d:\d\d|BOOM|RESULTS/, { timeout: 40_000 });
  for (let i = 0; i < pages.length; i++) {
    await expect(pages[i].getByText("UNTIL DETONATION")).toBeVisible({ timeout: 45_000 });
    await placeAt(pages[i], (i - 1) * 28, (i - 1) * 18);
  }

  await expect(pages[0].getByText("CHAIN REACTION")).toBeVisible({ timeout: 30_000 });
  await expect(pages[1].getByText("CHAIN REACTION")).toBeVisible({ timeout: 5_000 });
  await expect(pages[2].getByText("CHAIN REACTION")).toBeVisible({ timeout: 5_000 });

  await expect(pages[0].getByRole("dialog")).toBeVisible({ timeout: 30_000 });
  await expect(pages[0].getByRole("button", { name: "SHARE ON X" })).toBeVisible();
  await expect(pages[0].getByText("YOUR LONGEST CHAIN")).toBeVisible();
  await expect(pages[1].getByRole("dialog")).toBeVisible({ timeout: 10_000 });
});

test("private board invite opens its own clock", async ({ page }) => {
  await page.goto("/");
  await page.locator("#minutes").selectOption("2");
  await page.getByRole("button", { name: "CREATE INVITE LINK" }).click();
  const link = page.locator("a[href*='/b/']");
  await expect(link).toBeVisible({ timeout: 15_000 });
  const href = await link.getAttribute("href");
  expect(href).toBeTruthy();
  await page.goto(href!);
  await page.locator("#country-search").fill("Canada");
  await page.getByRole("option", { name: /Canada/ }).click();
  await page.getByRole("button", { name: "ENTER THE BOARD" }).click();
  const howto = page.getByRole("button", { name: "GOT IT" });
  await expect(howto).toBeVisible({ timeout: 10_000 });
  await howto.click();
  await expect(page.getByText("PRIVATE")).toBeVisible();
});
