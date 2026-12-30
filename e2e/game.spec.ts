import { expect, test, type Browser, type Page } from "@playwright/test";

async function enter(page: Page, country: string) {
  await page.goto("/");
  await page.evaluate(() => localStorage.clear());
  await page.goto("/");
  await page.locator("#country-search").fill(country);
  await page.getByRole("option", { name: new RegExp(country) }).click();
  await page.getByRole("button", { name: "PLAY" }).click();
  await expect(page.locator("canvas")).toBeVisible({ timeout: 20_000 });
}

async function tileCenter(page: Page, col: number, row: number) {
  const canvas = page.locator("canvas");
  const box = await canvas.boundingBox();
  if (!box) throw new Error("no canvas");
  const boardAspect = 8 / 12;
  const stageAspect = box.width / box.height;
  const cellW = stageAspect < boardAspect ? box.width / 8 : Math.min(box.width / 8, box.height / 12);
  const cellH = stageAspect < boardAspect ? box.height / 12 : cellW;
  const ox = stageAspect < boardAspect ? 0 : (box.width - 8 * cellW) / 2;
  const oy = stageAspect < boardAspect ? 0 : (box.height - 12 * cellH) / 2;
  return {
    x: box.x + ox + (col + 0.5) * cellW,
    y: box.y + oy + (row + 0.5) * cellH,
  };
}

test("three teams can place, chain react, and see results", async ({ browser }: { browser: Browser }) => {
  const countries = ["United States", "Japan", "Brazil"];
  const spots: Array<[number, number]> = [
    [1, 2],
    [3, 5],
    [6, 8],
  ];
  const pages: Page[] = [];
  for (const country of countries) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await enter(page, country);
    pages.push(page);
  }

  await expect(pages[0].locator(".clock")).toHaveText(/\d\d:\d\d/, { timeout: 40_000 });
  for (let i = 0; i < pages.length; i++) {
    const spot = await tileCenter(pages[i], spots[i][0], spots[i][1]);
    await pages[i].mouse.click(spot.x, spot.y);
    await pages[i].waitForTimeout(1000);
  }

  await expect(pages[0].getByRole("dialog")).toBeVisible({ timeout: 30_000 });
  await expect(pages[0].getByRole("button", { name: "SHARE ON X" })).toBeVisible();
  await expect(pages[0].getByText(/Your country finished/)).toBeVisible();
  await expect(pages[0].getByText(/Next board in/)).toBeVisible();
  await expect(pages[1].getByRole("dialog")).toBeVisible({ timeout: 10_000 });
});

test("private board invite opens its own clock", async ({ page }) => {
  await page.goto("/more");
  await page.locator("#minutes").selectOption("2");
  await page.getByRole("button", { name: "Create invite link" }).click();
  const link = page.locator("a[href*='/b/']");
  await expect(link).toBeVisible({ timeout: 30_000 });
  const href = await link.getAttribute("href");
  expect(href).toBeTruthy();
  await page.goto(href!);
  await page.locator("#country-search").fill("Canada");
  await page.getByRole("option", { name: /Canada/ }).click();
  await page.getByRole("button", { name: "PLAY" }).click();
  await expect(page.locator("canvas")).toBeVisible({ timeout: 20_000 });
  await expect(page.locator(".clock")).toHaveText(/\d\d:\d\d/);
});
