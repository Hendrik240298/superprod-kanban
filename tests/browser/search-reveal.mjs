// Real-host smoke test. Use an unmodified web build and a disposable Chromium profile.
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

const base = process.env.SP_WEB_URL?.replace(/\/$/, "");
assert.ok(base, "Set SP_WEB_URL to an unmodified Super Productivity web build");
const zip = process.env.SP_KANBAN_ZIP ||
  fileURLToPath(new URL("../../dist/project-kanban.zip", import.meta.url));
const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE || "playwright"
);
const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH,
  args: ["--no-sandbox"],
});

try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 900 },
    locale: "en-US",
    serviceWorkers: "block",
    ignoreHTTPSErrors: process.env.SP_TEST_IGNORE_HTTPS_ERRORS === "1",
  });
  page.setDefaultTimeout(8_000);
  await page.addInitScript(() => {
    if (window !== window.top) return;
    for (
      const key of [
        "ONBOARDING_PRESET_DONE",
        "ONBOARDING_HINTS_DONE",
        "IS_SHOW_TOUR",
        "EXAMPLE_TASKS_CREATED",
      ]
    ) localStorage.setItem(`SUP_${key}`, "true");
  });
  await page.goto(`${base}/#/config`, { waitUntil: "domcontentloaded" });
  const version = (await page.getByText(/Super Productivity \d+\.\d+/).first()
    .innerText()).match(/Super Productivity [\d.]+(?:WB)?/)[0];
  await page.getByRole("tab", { name: "Plugins", exact: true }).click();
  const manager = page.locator("plugin-management");
  await manager.waitFor();
  const community = manager.getByRole("tab", { name: "Community" });
  if (await community.isVisible()) await community.click();
  await manager.locator('input[type="file"]').setInputFiles(zip);
  const consent = page.locator("dialog-confirm");
  const plugin = manager.locator('mat-card, [data-plugin-id="project-kanban"]')
    .filter({
      hasText:
        "A tag-based Kanban view inside each Super Productivity project.",
    });
  await consent.or(plugin).first().waitFor();
  if (await consent.isVisible()) {
    await consent.getByRole("button", { name: /Confirm|Install/i }).click();
  }
  const toggle = plugin.getByRole("switch");
  if (!await toggle.isChecked()) await toggle.click();

  const projectName = "Search Reveal QA";
  await page.locator("button").filter({ hasText: "Projects" }).first().hover();
  await page.locator('[data-nav-btn="add-project"]').click();
  const dialog = page.getByRole("dialog", { name: "Create Project" });
  await dialog.getByRole("textbox", { name: "Project Name" }).fill(projectName);
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  const projectLink = page.getByRole("menuitem", { name: projectName });
  await projectLink.waitFor();
  const view = page.locator("plugin-work-context-header-btns button").filter({
    hasText: "view_kanban",
  });
  if (!await view.isVisible()) await projectLink.click();
  await view.click();

  const iframe = "iframe[data-plugin-iframe]";
  const board = page.frameLocator(iframe);
  const add = board.locator(".task-add-input").first();
  const title = "Search QA needle";
  const card = board.locator(".card").filter({ hasText: title });
  for (const task of ["Search QA neighbor", title]) {
    await add.fill(task);
    await add.press("Enter");
    await board.locator(".card-title").getByText(task, { exact: true })
      .waitFor();
  }

  async function search() {
    await page.locator('a[href="#/search"]').click();
    await page.locator(iframe).waitFor({ state: "detached" });
    await page.getByRole("textbox", {
      name: "Search for tasks, notes, projects or tags",
    }).fill(title);
    await page.locator(".search-results").getByText(title, { exact: true })
      .click();
    await page.waitForURL(/focusItem=.*isFromSearch=true/);
  }

  // Do not call locator.focus() on the target: the route handoff must do it.
  for (let attempt = 0; attempt < 2; attempt++) {
    await search();
    await card.waitFor();
    try {
      await board.locator(".card:focus").filter({ hasText: title }).waitFor();
    } catch (error) {
      const state = await card.evaluate((node) => ({
        current: document.activeElement?.tagName,
        outer: window.parent.document.activeElement?.tagName,
        taskId: node.dataset.taskId,
      }));
      throw new Error(
        `Search jump ${attempt + 1} at ${page.url()}: ${JSON.stringify(state)}`,
        { cause: error },
      );
    }
    assert.equal(
      await card.evaluate((node) => getComputedStyle(node).outlineStyle),
      "solid",
    );
    await page.keyboard.press("e");
    const edit = card.locator(".card-title-input:focus");
    assert.equal(await edit.inputValue(), title);
    await page.keyboard.press("Escape");
    await board.locator(".card:focus").filter({ hasText: title }).waitFor();
  }
  console.log(
    `PASS ${version}: two real search jumps focus the card and accept e immediately`,
  );

  await view.click();
  await page.locator(iframe).waitFor({ state: "detached" });
  await search();
  await page.locator("task:focus").filter({ hasText: title }).waitFor();
  assert.equal(await page.locator(iframe).count(), 0);
  console.log(`PASS ${version}: native search-to-List focus still works`);
} finally {
  await browser.close();
}
