const { describe, test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright-core");

const deps = process.env.TEST_DEPS || path.resolve("node_modules");
const mock = path.resolve("tests/mock.jsx");
const bundle = require("esbuild").buildSync({
  entryPoints: ["tests/fixture.jsx"],
  write: false,
  bundle: true,
  jsx: "automatic",
  define: { global: "globalThis", "process.env.NODE_ENV": '"production"' },
  alias: {
    sdk: path.resolve("node_modules/@getpaseo/plugin/dist/client"),
    "react-native": deps + "/react-native-web",
    "@getpaseo/plugin/client/ui": mock,
    "@getpaseo/plugin/client": mock,
    "@getpaseo/plugin": mock,
    react: deps + "/react",
    "react-dom": deps + "/react-dom",
    zod: deps + "/zod",
  },
}).outputFiles[0].text;

let browser;

const rowOf = (page, name) =>
  page
    .getByRole("treeitem")
    .filter({ has: page.getByLabel(name, { exact: true }) });

async function openFixture({
  viewport,
  hasTouch = false,
  timeout = 10000,
  background = "#2e3440",
  setup,
} = {}) {
  const page = await browser.newPage({
    ...(viewport ? { viewport } : {}),
    ...(hasTouch ? { hasTouch: true } : {}),
  });
  page.setDefaultTimeout(timeout);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setContent(
    `<style>:where(:focus){outline:none}body{background:${background};margin:0}#root{display:flex;height:100vh;flex-direction:column}</style><div id="root"></div>`,
  );
  if (setup) await setup(page);
  await page.addScriptTag({ content: bundle });
  return { page, errors };
}

async function phoneTools(phone) {
  const touch = (name) => phone.getByLabel(name, { exact: true });
  const dialog = phone.getByRole("dialog");
  const menuButton = (name) =>
    dialog.getByRole("button", { name, exact: true });
  const cdp = await phone.context().newCDPSession(phone);

  async function hold(name) {
    await touch(name).scrollIntoViewIfNeeded();
    const { x, y, width, height } = await touch(name).boundingBox();
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: x + width / 2, y: y + height / 2 }],
    });
    await dialog.waitFor();
    await phone.evaluate(() =>
      document.addEventListener("touchend", (e) => e.preventDefault(), {
        passive: false,
        once: true,
      }),
    );
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await dialog.waitFor();
  }

  return { dialog, menuButton, hold };
}

// Every test owns its page, so they can share one browser.
describe("Workspace Tree browser suite", { concurrency: 2 }, () => {
  before(async () => {
    if (!process.env.BROWSER) {
      throw new Error(
        "Set BROWSER to a Chromium/Brave executable (for example BROWSER=/usr/bin/brave-browser).",
      );
    }
    browser = await chromium.launch({
      executablePath: process.env.BROWSER,
      headless: true,
      args: ["--disable-background-networking"],
    });
  });

  after(async () => {
    await browser?.close();
  });

  test("project plus names an empty workspace and keeps native workspace setup", async () => {
    const { page, errors } = await openFixture({
      viewport: { width: 340, height: 700 },
      setup: (p) =>
        p.evaluate(() => {
          window.saved = { labels: { Q: "Lab" }, closed: ["Q"] };
        }),
    });
    try {
      const button = (name) => page.getByLabel(name, { exact: true });
      await button("New workspace in Lab").click();
      await button("Set up a worktree instead").click();
      assert.deepEqual(await page.evaluate(() => window.openedProject), {
        key: "Q",
        hostId: "host",
        id: "Q",
        kind: "project",
      });
      await button("Expand Lab").waitFor();
      assert.equal(await page.getByRole("dialog").count(), 0);
      await button("New workspace in Projects").click();
      await button("Create workspace").click();
      await page.getByText("Enter a workspace name.").waitFor();
      await button("Name").fill("  Recurring  ");
      await button("Create workspace").click();
      assert.deepEqual(await page.evaluate(() => window.folder), [
        "P",
        { title: "Recurring" },
      ]);
      assert.deepEqual(await page.evaluate(() => window.created), []);
      assert.deepEqual(errors, []);
    } finally {
      await page.close();
    }
  });

  test("a provider child appears before opening and reuses its native tab", async () => {
    const { page, errors } = await openFixture({
      setup: (page) => page.evaluate(() => {
        window.spawned = { 0: [{ id: "child", title: "Spawned", status: "completed" }] };
      }),
    });
    const get = (name) => page.getByLabel(name, { exact: true });
    try {
      await get("Expand First").click();
      assert.equal(await rowOf(page, "Spawned").getAttribute("aria-level"), "4");
      await get("Spawned").click();
      assert.deepEqual(await page.evaluate(() => window.openedChild), {
        panelId: "paseo/subagent",
        params: { parentAgentId: "0", subagentId: "child" },
      });
      await get("Spawned").click();
      assert.equal(await get("Spawned").count(), 1);
      assert.deepEqual(errors, []);
    } finally {
      await page.close();
    }
  });

  test("late subagents appear after the parent settles without opening a tab", async () => {
    const { page, errors } = await openFixture();
    const get = (name) => page.getByLabel(name, { exact: true });
    try {
      await get("First").click();
      await page.evaluate(() => {
        window.testingRunning = true;
        window.work(0, "running");
      });
      await page.waitForFunction(() => window.checkedRunning);
      await page.evaluate(() => {
        window.checkedRunning = false;
        window.work(0, "idle");
      });
      await page.waitForFunction(() => window.checkedRunning);
      await page.evaluate(() => {
        window.spawned = { 0: [{ id: "late", title: "Late review", status: "completed" }] };
      });
      await get("Expand First").click({ timeout: 6500 });
      assert.equal(await rowOf(page, "Late review").getAttribute("aria-level"), "4");
      assert.equal(await page.evaluate(() => window.openedChild), undefined);
      assert.deepEqual(errors, []);
    } finally {
      await page.close();
    }
  });

  test("selecting an idle chat refreshes its provider children", async () => {
    const { page, errors } = await openFixture();
    const get = (name) => page.getByLabel(name, { exact: true });
    try {
      await get("Second").click();
      await page.evaluate(() => {
        window.spawned = { 0: [{ id: "review", title: "Review", status: "completed" }] };
      });
      await get("First").click();
      await get("Expand First").click();
      await get("Review").waitFor();
      assert.deepEqual(errors, []);
    } finally {
      await page.close();
    }
  });

  test("Repos panels stay out of chat rows with files and terminals enabled", async () => {
    const { page, errors } = await openFixture({
      setup: (p) => p.evaluate(() => {
        window.saved = { showOtherTabs: true, expandedFiles: ["w0"] };
      }),
    });
    const get = (name) => page.getByLabel(name, { exact: true });
    try {
      await get("First").waitFor();
      await page.evaluate(() => {
        for (const [panelId, title] of [
          ["paseo-repos/repos", "Repos"],
          ["paseo-repos/review", "Repo diff"],
          ["paseo/terminal", "Shell"],
        ]) window.layouts.Alpha.publish({ id: panelId, panelId, title, params: {} });
      });
      await get("Shell").waitFor();
      await get("README.md").waitFor();
      assert.equal(await get("Repos").count(), 0);
      assert.equal(await get("Repo diff").count(), 0);
      assert.equal(await page.evaluate(() => window.layouts.Alpha.get().tabs.length), 5);
      assert.deepEqual(errors, []);
    } finally {
      await page.close();
    }
  });

  test("a child spawned during a running turn appears without a tab", async () => {
    const { page, errors } = await openFixture();
    const get = (name) => page.getByLabel(name, { exact: true });
    try {
      await get("First").waitFor();
      await page.evaluate(() => {
        window.testingRunning = true;
        window.work(0, "running");
      });
      await page.waitForFunction(() => window.checkedRunning);
      await page.evaluate(() => {
        window.spawned = { 0: [{ id: "late", title: "Late child", status: "running" }] };
      });
      await get("Expand First").click();
      await get("Late child").waitFor();
      assert.equal(await page.evaluate(() => window.openedChild), undefined);
      await page.evaluate(() => {
        window.spawned = {};
        window.work(0, "idle");
      });
      await get("Late child").waitFor({ state: "detached" });
      assert.deepEqual(errors, []);
    } finally {
      await page.close();
    }
  });

  test("workspaces toggle, drags keep positions and folded children expose prompts", async () => {
    const { page, errors } = await openFixture();
    const get = (name) => page.getByLabel(name, { exact: true });
    try {
      await get("Alpha").click();
      assert.equal(await get("First").count(), 0);
      await get("Alpha").click();
      await get("First").waitFor();
      const dataTransfer = await page.evaluateHandle(() => new DataTransfer());
      await get("First").dispatchEvent("dragstart", { dataTransfer });
      await page.evaluate(() => window.child());
      await get("Second").waitFor();
      assert.equal(await get("Expand First").count(), 0);
      await get("First").dispatchEvent("dragend", { dataTransfer });
      await get("Expand First").waitFor();
      assert.equal(await get("Second").count(), 0);
      await rowOf(page, "First").getByLabel("Permission needed").waitFor();
      await get("Expand First").click();
      await get("Second").waitFor();
      assert.equal(await rowOf(page, "Second").getAttribute("aria-level"), "4");
      assert.deepEqual(errors, []);
    } finally {
      await page.close();
    }
  });

  for (const layout of ["desktop", "compactWeb", "phone"]) {
    test(
      layout + " aligns chats with and without an expand arrow",
      async () => {
        const { page, errors } = await openFixture({
          viewport: { width: 320, height: 640 },
          setup: (p) => p.evaluate((mode) => (window[mode] = true), layout),
        });
        const get = (name) => page.getByLabel(name, { exact: true });
        const left = async (name) => (await get(name).boundingBox()).x;
        try {
          await get("First").waitFor();
          const start = await left("First");
          await page.evaluate(() => window.child());
          await get("Expand First").waitFor();
          assert.equal(await left("First"), start);
          assert.equal(await left("Third"), start);
          const arrow = await get("Expand First").boundingBox();
          assert.ok(arrow.x >= 0 && arrow.x + arrow.width <= start);
          await get("Expand First").click();
          await get("Second").waitFor();
          assert.equal(await left("First"), start);
          assert.ok((await left("Second")) > start);
          await get("Collapse First").click();
          assert.equal(await left("First"), start);
          assert.deepEqual(errors, []);
        } finally {
          await page.close();
        }
      },
    );
  }

  test("wide touch browsers use finger-sized rows and long-press actions", async () => {
    const { page, errors } = await openFixture({
      viewport: { width: 1024, height: 768 },
      hasTouch: true,
    });
    try {
      const { hold, menuButton } = await phoneTools(page);
      const row = await page.getByLabel("First", { exact: true }).boundingBox();
      assert.ok(row.height >= 44 && row.width >= 44);
      assert.equal(await page.locator('[draggable="true"]').count(), 0);
      await hold("First");
      await menuButton("Rename").waitFor();
      assert.deepEqual(errors, []);
    } finally {
      await page.close();
    }
  });

  for (const mode of ["phone", "compactWeb"]) {
    test(
      mode + " swipe reveals Archive and still needs confirmation",
      async () => {
        const { page, errors } = await openFixture({
          viewport: { width: 340, height: 740 },
          hasTouch: true,
          setup: (p) =>
            p.evaluate((mode) => {
              window[mode] = true;
            }, mode),
        });
        const get = (name) => page.getByLabel(name, { exact: true });
        const cdp = await page.context().newCDPSession(page);
        async function swipe(name, dx, dy = 0, x = 109, cancel = false) {
          const rect = await get(name).boundingBox();
          const y = Math.floor(rect.y + rect.height / 2);
          const touch = (type, touchPoints) =>
            cdp.send("Input.dispatchTouchEvent", { type, touchPoints });
          await touch("touchStart", [{ x, y }]);
          for (let step = 1; step <= 5; step++)
            await touch("touchMove", [
              { x: x + (dx * step) / 5, y: y + (dy * step) / 5 },
            ]);
          await touch(cancel ? "touchCancel" : "touchEnd", []);
        }
        try {
          await get("Second").waitFor();
          for (const args of [
            [-80],
            [100, 0, 16],
            [36],
            [50, 90],
            [100, 0, 109, true],
          ]) {
            await swipe("Second", ...args);
            await get("Archive Second").waitFor({ state: "hidden" });
          }
          assert.deepEqual(await page.evaluate(() => window.archived), []);
          const before = await get("Second").boundingBox();
          const menu = await get("Open menu for Second").boundingBox();
          await swipe("First", 98, 16);
          await get("Archive First").waitFor();
          await swipe("Second", 110, -14);
          await get("Archive First").waitFor({ state: "hidden" });
          await get("Archive Second").waitFor();
          assert.deepEqual(await get("Second").boundingBox(), {
            ...before,
            x: before.x + 12,
          });
          assert.equal(await get("Open menu for Second").count(), 0);
          assert.equal(await get("Dismiss archive for Second").count(), 0);
          const archive = get("Archive Second");
          const icon = archive.locator('[data-icon="Archive"]');
          assert.equal(await icon.getAttribute("data-size"), "22");
          assert.equal(await icon.getAttribute("data-color"), "#db932e");
          const badge = await icon.evaluate((el) => {
            const style = getComputedStyle(el.parentElement);
            return [style.width, style.height, style.borderRadius];
          });
          assert.deepEqual(badge, ["36px", "36px", "8px"]);
          const target = await archive.boundingBox();
          assert.equal(target.width, 44);
          assert.equal(target.height, 44);
          assert.ok(target.x + target.width <= before.x);
          // Paseo listens for pointerdown outside the tree on mobile web.
          if (mode === "compactWeb") {
            await page.evaluate(() => {
              window.panelStarts = 0;
              document.body.addEventListener(
                "pointerdown",
                () => window.panelStarts++,
              );
            });
          }
          await swipe("Second", -165, 7, 230);
          await get("Archive Second").waitFor({ state: "hidden" });
          await get("Open menu for Second").waitFor();
          assert.deepEqual(await get("Second").boundingBox(), before);
          if (mode === "compactWeb") {
            assert.equal(await page.evaluate(() => window.panelStarts), 0);
            await swipe("Second", -165, 7, 230);
            assert.equal(await page.evaluate(() => window.panelStarts), 1);
          }
          assert.deepEqual(
            await get("Open menu for Second").boundingBox(),
            menu,
          );
          await swipe("Second", 100);
          await archive.waitFor();
          await get("Second").tap();
          await archive.waitFor({ state: "hidden" });
          if (mode === "compactWeb") {
            await swipe("Second", 100);
            await archive.waitFor();
            await page.touchscreen.tap(menu.x + 22, menu.y + 22);
            await archive.waitFor({ state: "hidden" });
          }
          await swipe("Second", 110);
          await get("Archive Second").waitFor();
          assert.deepEqual(
            await page.evaluate(() => [
              window.archived,
              window.openedAgent ?? null,
            ]),
            [[], null],
          );
          await get("Archive Second").tap();
          await get("Confirm archive").waitFor();
          await get("Cancel").tap();
          assert.deepEqual(await page.evaluate(() => window.archived), []);
          await get("Archive Second").waitFor({ state: "hidden" });
          await swipe("Second", 150);
          await get("Archive Second").tap();
          await get("Confirm archive").tap();
          await page.waitForFunction(() => window.archived.length === 1);
          assert.deepEqual(await page.evaluate(() => window.archived), ["1"]);
          assert.deepEqual(errors, []);
        } finally {
          await page.close();
        }
      },
    );
  }

  for (const mode of ["phone", "desktop"]) {
    test(
      mode +
        " distinguishes project creation from new chat in the chosen workspace",
      async () => {
        const { page, errors } = await openFixture({
          viewport: { width: 340, height: 740 },
          hasTouch: mode === "phone",
          setup: (p) =>
            p.evaluate((mode) => {
              window[mode] = true;
            }, mode),
        });
        const get = (name) => page.getByLabel(name, { exact: true });
        try {
          const project = get("New workspace in Projects"),
            workspace = get("New chat in Beta");
          await project.locator('[data-icon="FolderPlus"]').waitFor();
          await workspace.locator('[data-icon="MessageSquarePlus"]').waitFor();
          if (mode === "phone") await workspace.tap();
          else await workspace.click();
          await page.getByText("New chat in Beta", { exact: true }).waitFor();
          await get("Astra").click();
          await page.waitForFunction(() => window.openedAgent === "3");
          assert.deepEqual(
            await page.evaluate(() => [
              window.created.length,
              window.created[0].id,
              window.opened,
            ]),
            [1, "Beta", "Beta"],
          );
          assert.deepEqual(errors, []);
        } finally {
          await page.close();
        }
      },
    );
  }
  test("shows a note in a chat's history", async () => {
    const { page, errors } = await openFixture({
      setup: (p) =>
        p.evaluate(() => (window.noteData = { text: "Send it again" })),
    });
    try {
      await page.getByText("Send it again", { exact: true }).waitFor();
      assert.deepEqual(errors, []);
    } finally {
      await page.close();
    }
  });

  function scenario(name, options, run) {
    test(name, async () => {
      const { page, errors } = await openFixture({
        viewport: { width: 340, height: 760 },
        setup: (p) =>
          p.evaluate((options) => Object.assign(window, options), options),
      });
      const get = (name) => page.getByLabel(name, { exact: true });
      const menu = async (name) => get(name).click({ button: "right" });
      try {
        await run(page, get, menu);
        assert.deepEqual(errors, []);
      } finally {
        await page.close();
      }
    });
  }

  scenario(
    "settings save immediately, ignore old switches and share the icon picker",
    {
      host_titles: { aiEnabled: true, enabled: true },
      saved: { alerts: false, counts: false, showFilesAndChanges: true },
    },
    async (page, get, menu) => {
      await get("New reply").waitFor();
      assert.equal(await get("Chat needs attention").count(), 0);
      await get("Collapse Alpha").click();
      await get("Chat needs attention").first().waitFor();
      await get("Expand Alpha").click();
      await menu("First");
      await get("Rename with AI").waitFor();
      await page.keyboard.press("Escape");
      await get("Workspace Tree settings").click();
      await get("Sidebar on this device").waitFor();
      await get("Icons and colors").waitFor();
      assert.equal(await page.getByRole("switch").count(), 2);
      await get("Name new chats with AI").click();
      assert.equal(
        await page.evaluate(() => window.host_titles.enabled),
        false,
      );
      await get("Show files and terminals in sidebar").click();
      assert.equal(await get("Customize Copilot").count(), 0);
      await get("Customize Codex").click();
      assert.equal(await get("Use default").count(), 0);
      await get("Use Star").click();
      await page.waitForFunction(
        () => window.saved.icons["provider:codex"] === "Star",
      );
      assert.deepEqual(await page.evaluate(() => window.saved.tones), {});
      await get("Color Coral").click();
      await page.waitForFunction(
        () => window.saved.tones["provider:codex"] === "claude",
      );
      await get("Use default").click();
      await page.keyboard.press("Escape");
      await get("Back").click();
      await get("Files").waitFor();
      assert.equal(await get("README.md").count(), 0);
      await get("Files").click();
      await get("README.md").waitFor();
      await menu("Projects");
      await get("Icon and color").click();
      await get("Color Lavender").click();
      await page.keyboard.press("Escape");
      await rowOf(page, "Projects")
        .locator('[data-project-icon="P"]')
        .waitFor();
      await menu("Second");
      await get("Icon and color").click();
      await get("Use Bot").click();
      assert.deepEqual(await page.evaluate(() => window.saved.tones), {
        P: "pi",
      });
      await get("Upload image").setInputFiles({
        name: "badge.svg",
        mimeType: "image/svg+xml",
        buffer: Buffer.from(
          '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><circle r="8"/></svg>',
        ),
      });
      await page.waitForFunction(() =>
        window.saved.icons.a1?.startsWith("data:image/png;base64,"),
      );
    },
  );

  for (const layout of ["desktop", "compactWeb", "phone"]) {
    scenario(
      layout + " aligns Files with chats and indents its contents",
      { [layout]: true, saved: { showOtherTabs: true, expandedFiles: ["w0"] } },
      async (page, get) => {
        const left = async (name) => (await get(name).boundingBox()).x;
        const start = await left("First");
        assert.equal(await left("Files"), start);
        assert.equal(
          (await left("README.md")) - start,
          layout === "desktop" ? 22 : 16,
        );
        assert.equal(await page.evaluate(() => document.body.scrollWidth), 340);
      },
    );
  }

  scenario(
    "closing Explorer removes its retained New tab from the tree and count",
    { saved: { showOtherTabs: true } },
    async (page, get) => {
      await get("First").waitFor();
      const workspace = rowOf(page, "Alpha").first();
      const before = await workspace.innerText();
      const showExplorer = (open) => page.evaluate((visible) => {
        const panes = [{ id: "main", kind: "main" }];
        if (visible) panes.push({ id: "side", kind: "explorer" });
        window.layouts.Alpha.setPanes(panes);
      }, open);
      await showExplorer(true);
      await page.evaluate(() => window.layouts.Alpha.publish({
        id: "empty", panelId: "paseo/new_tab", title: "New tab",
        paneId: "side", params: {},
      }));
      await get("New tab").waitFor();
      assert.notEqual(await workspace.innerText(), before);
      await showExplorer(false);
      await get("New tab").waitFor({ state: "detached" });
      assert.equal(await workspace.innerText(), before);
      await showExplorer(true);
      await get("New tab").waitFor();
    },
  );

  scenario(
    "Files follows chats, persists by workspace and only reorders file tabs",
    { saved: { showOtherTabs: true } },
    async (page, get, menu) => {
      const top = async (name) => (await get(name).boundingBox()).y;
      const files = rowOf(page, "Files").first();
      await get("Files").waitFor();
      assert.equal(await files.getAttribute("aria-expanded"), "false");
      assert.equal(
        await files.locator('[data-icon="ChevronRight"]').count(),
        0,
      );
      await get("Files").locator('[data-icon="ChevronDown"]').waitFor();
      assert.ok((await top("Files")) > (await top("First")));
      assert.equal(await get("README.md").count(), 0);
      await files.focus();
      await page.keyboard.press("ArrowRight");
      await get("README.md").waitFor();
      await page.keyboard.press("ArrowRight");
      const readme = rowOf(page, "README.md");
      assert.equal(await readme.getAttribute("aria-level"), "4");
      assert.ok(await readme.evaluate((el) => el === document.activeElement));
      await page.keyboard.press("ArrowLeft");
      assert.ok(await files.evaluate((el) => el === document.activeElement));
      await page.evaluate(() => {
        const file = (id) => ({
          id,
          title: id,
          panelId: "paseo/file",
          params: { path: id },
        });
        window.layouts.Alpha.publish(file("extra.md"));
        window.layouts.Beta.publish(file("other.md"));
      });
      await files.getByText("· 2", { exact: true }).waitFor();
      await get("Files").nth(1).waitFor();
      assert.equal(await files.getAttribute("aria-expanded"), "true");
      assert.equal(await get("other.md").count(), 0);
      await menu("extra.md");
      assert.equal(await get("Move down").count(), 0);
      await get("Move up").click();
      await page.waitForFunction(() => window.saved.tabOrder.w0?.length === 2);
      await page.evaluate(() => window.remount());
      await get("extra.md").waitFor();
      assert.ok((await top("extra.md")) < (await top("README.md")));
      assert.equal(await get("other.md").count(), 0);
      await get("extra.md").click();
      assert.deepEqual(
        await page.evaluate(() => [window.focused, window.opened]),
        ["extra.md", "Alpha"],
      );
      const order = () => page.evaluate(() => window.saved.tabOrder.w0);
      const before = await order();
      await get("First").dragTo(get("README.md"));
      await get("extra.md").dragTo(get("First"));
      assert.deepEqual(await order(), before);
      await get("README.md").dragTo(get("extra.md"), {
        targetPosition: { x: 12, y: 2 },
      });
      await page.waitForFunction(
        () => window.saved.tabOrder.w0[0] === '["w0","read"]',
      );
      await files.locator('[data-icon="ChevronUp"]').click();
      assert.equal(await files.getAttribute("aria-selected"), "true");
      assert.equal(await get("extra.md").count(), 0);
      await page.evaluate(() => {
        window.layouts.Alpha.removeTab("read");
        window.layouts.Alpha.removeTab("extra.md");
        window.layouts.Beta.removeTab("other.md");
      });
      await get("Files").waitFor({ state: "detached" });
      await get("First").waitFor();
    },
  );

  scenario(
    "phone Files toggles by label and count and leaves the terminal visible",
    { phone: true, saved: { showOtherTabs: true } },
    async (page, get) => {
      await get("Shell").waitFor();
      assert.equal(await get("README.md").count(), 0);
      assert.ok((await get("Files").boundingBox()).height >= 44);
      await get("Files").click();
      await get("README.md").waitFor();
      await get("Files").getByText("· 1", { exact: true }).click();
      assert.equal(await get("README.md").count(), 0);
      await get("Shell").waitFor();
      await get("First").waitFor();
    },
  );

  scenario(
    "file actions copy the full path and reveal the exact tab",
    { saved: { showOtherTabs: true, expandedFiles: ["w0"] } },
    async (page, get, menu) => {
      await menu("README.md");
      await get("Copy path").click();
      assert.equal(
        await page.evaluate(() => window.copied),
        "/home/Alpha/README.md",
      );
      await menu("README.md");
      await get("Reveal in Explorer").click();
      assert.deepEqual(
        await page.evaluate(() => [
          window.opened,
          window.explorer,
          window.revealedFile,
        ]),
        [
          "Alpha",
          "Alpha",
          [
            "Alpha",
            { panelId: "paseo/files", params: { reveal: "README.md" } },
            { placement: { type: "explorer" } },
          ],
        ],
      );
      await menu("First");
      assert.equal(await get("Close file").count(), 0);
    },
  );

  for (const phone of [false, true]) {
    scenario(
      (phone ? "touch" : "desktop") +
        " file menu offers close without delete or trash",
      { phone, saved: { showOtherTabs: true, expandedFiles: ["w0"] } },
      async (page, get, menu) => {
        if (phone) await get("Open menu for README.md").click();
        else await menu("README.md");
        await get("Close file").waitFor();
        assert.equal(await page.getByText(/delete|trash/i).count(), 0);
        await get("Close file").click();
        await get("Files").waitFor({ state: "detached" });
        assert.deepEqual(await page.evaluate(() => window.closedFile), [
          "Alpha",
          "read",
        ]);
        await get("First").waitFor();
      },
    );
  }

  scenario(
    "closing a modified file respects Paseo keeping the tab open",
    { saved: { showOtherTabs: true, expandedFiles: ["w0"] } },
    async (page, get, menu) => {
      await page.evaluate(() => {
        window.layouts.Alpha.get().tabs.find((t) => t.id === "read").modified =
          true;
      });
      await menu("README.md");
      await get("Close file").click();
      assert.deepEqual(await page.evaluate(() => window.closedFile), [
        "Alpha",
        "read",
      ]);
      await get("README.md").waitFor();
    },
  );

  scenario(
    "touch rows expose a menu and confirm idle chat archive",
    { phone: true },
    async (page, get) => {
      for (const name of ["Projects", "Alpha", "First"]) {
        const button = get("Open menu for " + name);
        const rect = await button.boundingBox();
        assert.ok(rect.height >= 44 && rect.width >= 44);
      }
      await get("Open menu for First").click();
      await get("Archive").click();
      assert.deepEqual(await page.evaluate(() => window.archived), []);
      await get("Confirm archive").click();
      await page.waitForFunction(() => window.archived.length === 1);
    },
  );
  for (const opened of [false, true]) {
    scenario(
      "right-click archive targets only a finished " + (opened ? "open" : "unopened") + " subagent",
      { spawned: { 0: [
        { id: "done", title: "Spawned", status: "completed" },
        { id: "busy", title: "Sibling", status: "running" },
      ] } },
      async (page, get, menu) => {
        await get("Expand First").click();
        if (opened) await get("Spawned").click();
        await menu("Spawned");
        await get("Archive").click();
        await get("Spawned").waitFor({ state: "detached" });
        assert.deepEqual(await page.evaluate(() => window.childArchive), {
          host: "host", parent: "0", child: "done",
        });
        await menu("Sibling");
        await get("Archive").click();
        await page.getByText(/Wait for this subagent/).waitFor();
        await get("Sibling").waitFor();
        await get("First").waitFor();
        assert.deepEqual(await page.evaluate(() => window.archived), []);
      },
    );
  }
  scenario(
    "desktop confirms active chats and archives idle chats directly",
    {},
    async (page, get, menu) => {
      await page.waitForFunction(() => typeof window.promptFor === "function");
      for (const state of ["running", "permission", "queued", "child"]) {
        await page.evaluate((state) => {
          window.work(0, state === "running" ? "running" : "idle");
          window.promptFor(0, state === "permission");
          window.queued = state === "queued";
          if (state === "child") window.child();
        }, state);
        if (state === "running") {
          await get("First").hover();
          await get("Archive First").click();
        } else {
          await menu("First");
          await get("Archive").click();
        }
        await get("Confirm archive").waitFor();
        await page.keyboard.press("Escape");
        assert.deepEqual(await page.evaluate(() => window.archived), []);
      }
      await menu("Third");
      await get("Archive").click();
      await page.waitForFunction(() => window.archived[0] === "2");
    },
  );
  scenario(
    "workspace archive never starts automatic moves",
    { pending: true },
    async (page, get, menu) => {
      await menu("Alpha");
      await get("Archive").click();
      await get("Confirm archive").click();
      await page.getByText(/Wait for unfinished moves/).waitFor();
      assert.deepEqual(
        await page.evaluate(() => [
          window.moveCalls.length,
          window.workspaceArchiveCalls,
        ]),
        [0, 0],
      );
    },
  );
  scenario(
    "remote rename only saves a label on this device",
    { multiHost: true },
    async (page, get, menu) => {
      await menu("Second");
      await get("Rename").click();
      await page.getByText(/on this device only/).waitFor();
      await get("Name").fill("Local");
      await get("Save").click();
      await get("Local").waitFor();
      assert.deepEqual(
        await page.evaluate(() => [
          window.saved.labels.a1,
          !!window.renamedChat,
        ]),
        ["Local", false],
      );
    },
  );
  scenario(
    "title preferences ignore the retired model and apply to unsupported chats only after opt-in",
    {
      unsupportedProvider: true,
      host_titles: {
        enabled: false,
        aiEnabled: true,
        paseoModel: "codex/gpt-test",
      },
    },
    async (page, get, menu) => {
      await get("Workspace Tree settings").click();
      const primary = get("Primary model");
      const fallback = get("Fallback model");
      assert.equal(await primary.inputValue(), "chat");
      assert.equal(await fallback.inputValue(), "none");
      await fallback.selectOption("pi/deepseek/deepseek-flash");
      assert.equal(
        await page.evaluate(() => window.host_titles.enabled),
        false,
      );
      await get("Back").click();
      await menu("Second");
      await get("Rename with AI").click();
      await page.getByText(/Pi · deepseek\/deepseek-flash/).waitFor();
      await get("Suggest title").click();
      await get("Name").waitFor();
      assert.deepEqual(await page.evaluate(() => window.sentTargets), [
        "pi/deepseek/deepseek-flash",
      ]);
      await get("Cancel").click();
      await get("Workspace Tree settings").click();
      await primary.selectOption("pi/deepseek/deepseek-flash");
      assert.equal(await fallback.inputValue(), "none");
      await primary.selectOption("chat");
      assert.equal(
        await page.evaluate(() => window.host_titles.paseoModel),
        "codex/gpt-test",
      );
    },
  );
  scenario(
    "manual AI review names both destinations and Cancel sends no request",
    {
      host_titles: {
        primaryTitle: "codex/gpt-test",
        fallbackTitle: "pi/deepseek/deepseek-flash",
      },
    },
    async (page, get, menu) => {
      await menu("First");
      await get("Rename with AI").click();
      await page
        .getByText(/Codex .*gpt-test.*usage limit.*deepseek-flash/)
        .waitFor();
      await get("Cancel").click();
      assert.equal(await page.evaluate(() => window.suggestions || 0), 0);
    },
  );
  scenario(
    "AI disclosure can be dismissed before any chat excerpts are sent",
    {},
    async (page, get, menu) => {
      await menu("Second");
      await get("Rename with AI").click();
      await page.getByText(/Codex .*set up on this host/).waitFor();
      await get("Cancel").click();
      assert.equal(await page.evaluate(() => window.suggestions || 0), 0);
    },
  );
  scenario(
    "unverified hosts and unsupported providers omit unavailable actions",
    { unsupportedHost: true, unsupportedProvider: true },
    async (page, get, menu) => {
      await menu("Second");
      await get("Rename").waitFor();
      assert.equal(await get("Rename with AI").count(), 0);
      assert.equal(await get("Move to workspace…").count(), 0);
    },
  );
  scenario(
    "AI naming only applies an explicitly confirmed and editable suggestion",
    {},
    async (page, get, menu) => {
      await menu("Second");
      await get("Rename with AI").click();
      await get("Suggest title").click();
      await get("Name").waitFor();
      assert.equal(await get("Name").inputValue(), "Garden planning");
      assert.equal(await page.evaluate(() => !!window.renamedChat), false);
      await get("Cancel").click();
      assert.equal(await page.evaluate(() => !!window.renamedChat), false);
      await menu("Second");
      await get("Rename with AI").click();
      await get("Suggest title").click();
      await get("Name").fill("Garden irrigation");
      await page.getByRole("button", { name: "Rename", exact: true }).click();
      await get("Garden irrigation").waitFor();
      assert.equal(await page.evaluate(() => window.expectedTitle), "Second");
    },
  );
  scenario(
    "late AI suggestion cannot change a dismissed dialog",
    { holdSuggestion: true },
    async (page, get, menu) => {
      await menu("Second");
      await get("Rename with AI").click();
      await get("Suggest title").click();
      await page.waitForFunction(() => !!window.finishSuggestion);
      await get("Cancel").click();
      await page.evaluate(() => window.finishSuggestion());
      await menu("Second");
      await get("Rename").click();
      assert.equal(await get("Name").inputValue(), "Second");
      assert.equal(await page.evaluate(() => !!window.renamedChat), false);
    },
  );
  scenario(
    "AI suggestion refuses a concurrent rename",
    { staleTitle: true },
    async (page, get, menu) => {
      await menu("Second");
      await get("Rename with AI").click();
      await get("Suggest title").click();
      await page.getByRole("button", { name: "Rename", exact: true }).click();
      await page.getByText(/Reopen the chat/).waitFor();
      assert.equal(await page.evaluate(() => !!window.renamedChat), false);
    },
  );
  scenario(
    "an unavailable model keeps manual rename available",
    { failSuggestion: true },
    async (page, get, menu) => {
      await menu("Second");
      await get("Rename with AI").click();
      await get("Suggest title").click();
      await page.getByText("Model unavailable.").waitFor();
      await get("Rename manually").click();
      assert.equal(await get("Name").inputValue(), "Second");
    },
  );
  scenario(
    "a fitting existing title needs no save",
    {},
    async (page, get, menu) => {
      await page.evaluate(
        () =>
          (window.suggestTitle = async () => ({
            current: "Second",
            suggestion: "Second",
          })),
      );
      await menu("Second");
      await get("Rename with AI").click();
      await get("Suggest title").click();
      await page.getByText(/current name still fits/).waitFor();
      assert.equal(await get("Name").inputValue(), "Second");
      assert.equal(
        await page
          .getByRole("button", { name: "Rename", exact: true })
          .isDisabled(),
        true,
      );
      await get("Cancel").click();
      assert.equal(await page.evaluate(() => !!window.renamedChat), false);
    },
  );
  scenario(
    "pending chat rename cannot be edited or dismissed",
    { holdRename: true },
    async (page, get, menu) => {
      await menu("Second");
      await get("Rename").click();
      await get("Name").fill("Review");
      await get("Save").click();
      await page.waitForFunction(() => !!window.finishRename);
      await page.keyboard.press("Escape");
      assert.equal(await get("Name").isEditable(), false);
      assert.equal(await get("Cancel").count(), 0);
      await page.evaluate(() => window.finishRename());
      await get("Review").waitFor();
    },
  );
  scenario(
    "empty projects and no-profile creation have a visible next action",
    { emptyProject: true, noProfiles: true },
    async (page, get) => {
      await get("New workspace in Empty").waitFor();
      await get("New chat in Alpha").click();
      await get("Open workspace").click();
      assert.equal(await page.evaluate(() => window.opened), "Alpha");
    },
  );
  scenario("profile creates and opens a blank chat", {}, async (page, get) => {
    await get("New chat in Alpha").click();
    await get("Astra").click();
    await page.waitForFunction(() => window.openedAgent === "3");
    assert.equal(
      await page.evaluate(() => window.created[0].request.config.provider),
      "codex/gpt-6.3-astra",
    );
  });
  scenario(
    "stale shortcuts prevent writes, copies and archive",
    {
      saved: {
        links: [
          {
            source: "w1",
            tab: "tab1",
            dest: "w2",
            parked: { id: "tab1", pane: "main" },
          },
        ],
      },
    },
    async (page, get) => {
      await page.getByText(/unfinished shortcuts/).waitFor();
      assert.equal(await get("Beta").count(), 0);
      assert.deepEqual(
        await page.evaluate(() => [
          window.writes,
          window.saved.links[0].parked.pane,
          window.moveCalls.length,
        ]),
        [0, "main", 0],
      );
    },
  );
  scenario(
    "a disappearing source releases the frozen tree",
    {},
    async (page, get) => {
      const dataTransfer = await page.evaluateHandle(() => new DataTransfer());
      await get("First").dispatchEvent("dragstart", { dataTransfer });
      await page.evaluate(() => window.disappear());
      await get("Alpha").waitFor({ state: "detached" });
      await get("Beta").hover();
      await get("Open menu for Beta").waitFor();
    },
  );
  scenario(
    "discard explains what will be lost and allows cancel",
    { failSave: true },
    async (page, get) => {
      await get("Collapse Alpha").click();
      await get("Discard unsaved changes").click();
      await page.getByText(/Completed chat moves/).waitFor();
      await get("Cancel").click();
      await get("Retry").click();
      await page.waitForFunction(() => window.saved.closed.includes("w0"));
    },
  );
  scenario(
    "busy and offline moves keep original ownership and create no shortcut",
    { saved: { allowChatMoves: true } },
    async (page, get) => {
      await page.evaluate(() => window.work(1, "running"));
      await get("Second").dragTo(get("Gamma"));
      await page.getByText(/Second is still running/).waitFor();
      await page.evaluate(() => (window.moveOffline = true));
      await get("Second").dragTo(get("Gamma"));
      await page.getByText(/Lost the connection/).waitFor();
      assert.deepEqual(
        await page.evaluate(() => [
          window.owner(1),
          window.saved.links,
          window.saved.moves,
          window.saved.cleanup,
        ]),
        ["Beta", [], [], []],
      );
    },
  );
  scenario(
    "menu, hover and reply changes keep other rows stable",
    {},
    async (page, get, menu) => {
      await page.waitForFunction(() => typeof window.promptFor === "function");
      const start = await get("Second").boundingBox();
      const renders = await page.evaluate(() => window.projectRenders);
      await get("Second").hover();
      await get("Archive Second").waitFor();
      assert.deepEqual(await get("Second").boundingBox(), start);
      await menu("Second");
      await get("Copy chat ID").click();
      assert.equal(await page.evaluate(() => window.copied), "1");
      await page.evaluate(() => window.promptFor(1, true));
      await get("Permission needed").first().waitFor();
      assert.equal(await page.evaluate(() => window.projectRenders), renders);
    },
  );
  scenario(
    "pin, order and unpin use the native workspace",
    {},
    async (page, get, menu) => {
      await menu("Beta");
      await get("Pin to top").click();
      assert.ok(
        (await get("Beta").boundingBox()).y <
          (await get("Alpha").boundingBox()).y,
      );
      await menu("Beta");
      await get("Unpin").click();
      await menu("Beta");
      await get("Move up").click();
      await page.waitForFunction(
        () => window.host_organization?.order.P[0] === "w1",
      );
    },
  );
  describe("real moves", () => {
    const openMoves = async (options = {}) => {
      const { page, errors } = await openFixture({
        viewport: { width: 360, height: 800 },
        setup: (p) =>
          p.evaluate(() => {
            window.saved = { allowChatMoves: true };
          }),
        ...options,
      });
      const find = (name) => page.getByLabel(name, { exact: true });
      await find("Alpha").waitFor();
      await page.evaluate(() => window.clearReply());
      return {
        page,
        find,
        drag: (name, to, y = 6) =>
          find(name).dragTo(find(to), { targetPosition: { x: 12, y } }),
        above: async (first, second) =>
          (await find(first).boundingBox()).y <
          (await find(second).boundingBox()).y,
        clean: () =>
          page.waitForFunction(
            () =>
              !window.saved.links.length &&
              !window.saved.moves.length &&
              !window.saved.cleanup.length,
          ),
        close: async () => {
          await page.close();
          assert.deepEqual(errors, []);
        },
      };
    };

    test("first drop asks before moving and Cancel sends no request", async () => {
      const { page, find, drag, close } = await openMoves({ setup: undefined });
      await drag("Second", "Third", 2);
      await page.getByText(/Queued messages can be lost/).waitFor();
      await find("Cancel").click();
      assert.equal(await page.evaluate(() => window.moveCalls.length), 0);
      assert.equal(
        await page.evaluate(() => !!window.saved.allowChatMoves),
        false,
      );
      await drag("Second", "Gamma");
      await find("Allow and move").click();
      await page.waitForFunction(
        () => window.owner(1) === "Gamma" && window.saved.allowChatMoves,
      );
      await find("Undo move").click();
      await page.waitForFunction(() => window.owner(1) === "Beta");
      assert.equal(await page.evaluate(() => window.moveCalls.length), 2);
      await close();
    });

    test("an idle chat changes workspace, keeps its place and can go back", async () => {
      const { page, find, drag, above, clean, close } = await openMoves();
      await page.evaluate(() => (window.holdMove = true));
      await drag("Second", "Third", 2);
      await page.getByText("Moving", { exact: true }).waitFor();
      // Paseo lists no such chat right now, but its row stays in the new place.
      await page.waitForFunction(() => window.owner(1) === null);
      assert.equal(await above("Gamma", "Second"), true);
      const moving = rowOf(page, "Second");
      assert.equal(await moving.getAttribute("aria-disabled"), "true");
      assert.equal(
        await moving.evaluate((row) => !!row.closest('[draggable="true"]')),
        false,
      );
      await drag("Second", "Alpha");
      assert.equal(await page.evaluate(() => window.moveCalls.length), 1);
      assert.equal(await above("Gamma", "Second"), true);

      await page.evaluate(() => window.finishMove());
      await page.waitForFunction(() => window.owner(1) === "Gamma");
      await page
        .getByText("Moving", { exact: true })
        .waitFor({ state: "detached" });
      await clean();
      assert.equal(await above("Second", "Third"), true);
      assert.deepEqual(
        await page.evaluate(() => [
          window.moveCalls,
          window.saved.tabOrder.w2,
          window.views("Gamma"),
        ]),
        [
          [{ host: "host", agent: "1", source: "Beta", dest: "Gamma" }],
          ['["w2","agent-ref:a1"]', '["w2","agent-ref:a2"]'],
          0,
        ],
      );

      await page.evaluate(() => (window.holdMove = false));
      await find("Undo move").click();
      await page.waitForFunction(() => window.owner(1) === "Beta");
      await clean();
      await close();
    });

    test("a conflicting window edit survives a move with no manual retry", async () => {
      const { page, find, drag, close } = await openMoves();
      await page.evaluate(() => {
        window.conflicts = 1;
        window.holdReload = true;
      });
      await drag("Second", "Third", 2);
      await page.waitForFunction(() => Boolean(window.publishReload));
      await find("Collapse Alpha").click();
      assert.equal(await page.evaluate(() => window.writes), 1);
      await page.evaluate(() => window.publishReload());
      await page.waitForFunction(
        () =>
          window.owner(1) === "Gamma" &&
          window.saved.closed.includes("w0") &&
          window.saved.tabOrder.w2?.[0] === '["w2","agent-ref:a1"]',
      );
      assert.deepEqual(
        await page.evaluate(() => [
          window.reloads,
          window.saved.size,
          window.moveCalls.length,
        ]),
        [1, 1, 1],
      );
      assert.equal(await find("Retry").count(), 0);
      await close();
    });

    test("a second conflict stops and leaves manual retry available", async () => {
      const { page, find, close } = await openMoves();
      await page.evaluate(() => (window.conflicts = 2));
      await find("Collapse Alpha").click();
      await page.waitForFunction(() => window.writes === 2);
      await find("Retry").waitFor();
      assert.deepEqual(
        await page.evaluate(() => [window.reloads, window.writes]),
        [1, 2],
      );
      await find("Retry").click();
      await page.waitForFunction(() => window.saved.closed.includes("w0"));
      assert.equal(await page.evaluate(() => window.saved.size), 2);
      await close();
    });

    test("a sidebar save failure cannot hold a confirmed move open", async () => {
      const { page, find, drag, close } = await openMoves();
      await find("Second").click();
      await page.evaluate(() => {
        window.opened = window.openedAgent = null;
        window.failSave = true;
        window.holdMove = true;
      });
      await drag("Second", "Third", 2);
      const moving = page.getByText("Moving", { exact: true });
      await moving.waitFor();
      await page.evaluate(() => window.finishMove());
      await page.waitForFunction(() => window.owner(1) === "Gamma");
      await moving.waitFor({ state: "detached", timeout: 1000 });
      await page.waitForFunction(
        () => window.openedAgent === "1" && window.opened === "Gamma",
      );
      await find("Retry").click();
      await page.waitForFunction(
        () => window.saved.tabOrder.w2?.[0] === '["w2","agent-ref:a1"]',
      );
      assert.equal(await page.evaluate(() => window.moveCalls.length), 1);
      await close();
    });

    test("follows the open chat to its new workspace", async () => {
      const { page, find, drag, close } = await openMoves();
      await find("Second").click();
      await page.evaluate(() => (window.opened = window.openedAgent = null));
      await drag("Second", "Gamma");
      await page.waitForFunction(
        () => window.openedAgent === "1" && window.opened === "Gamma",
      );
      await page.evaluate(() => (window.opened = null));
      await drag("First", "Beta");
      await page.waitForFunction(() => window.owner(0) === "Beta");
      await page.waitForTimeout(100);
      assert.equal(await page.evaluate(() => window.opened), null);
      await close();
    });

    test("a failed move leaves the chat where it was and says so", async () => {
      const { page, drag, above, clean, close } = await openMoves();
      await page.evaluate(() => (window.failMove = true));
      await drag("Second", "Gamma");
      await page.getByText(/Second\. Paseo could not/).waitFor();
      assert.equal(await page.evaluate(() => window.owner(1)), "Beta");
      assert.equal(await above("Second", "Gamma"), true);
      await page.waitForFunction(
        () => !window.saved.tabOrder.w2?.includes('["w1","agent-ref:a1"]'),
      );
      await clean();
      await close();
    });

    test("the phone says where a chat went and can send it back", async () => {
      const { page, clean, close } = await openMoves({
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        setup: (p) =>
          p.evaluate(() => {
            window.phone = true;
          }),
      });
      const { menuButton, hold } = await phoneTools(page);
      await hold("Second");
      await menuButton("Move to workspace…").click();
      await menuButton("Gamma").click();
      await menuButton("Allow and move").click();
      await page.getByText("Moved to Gamma", { exact: true }).waitFor();
      assert.equal(await page.evaluate(() => window.owner(1)), "Gamma");
      await page.getByRole("button", { name: "Undo move" }).click();
      await page.waitForFunction(() => window.owner(1) === "Beta");
      await page.getByText("Moved to Beta", { exact: true }).waitFor();
      await clean();
      await close();
    });
  });

  test("remote host guard blocks moves without layouts", async () => {
    const { page: remote, errors } = await openFixture({
      setup: (p) => p.evaluate(() => (window.multiHost = true)),
    });
    try {
      await remote
        .getByLabel("Second", { exact: true })
        .dragTo(remote.getByLabel("Gamma", { exact: true }), {
          timeout: 3000,
        });
      await remote.getByText(/No move was saved/).waitFor({ timeout: 2000 });
      assert.deepEqual(await remote.evaluate(() => window.saved.links), []);
      assert.deepEqual(errors, []);
    } finally {
      await remote.close();
    }
  });

  test("menus and dialogs survive unrelated scrolling and give focus back", async () => {
    const { page, errors } = await openFixture({
      viewport: { width: 285, height: 200 },
      setup: (p) =>
        p.evaluate(() => {
          const other = document.createElement("div");
          other.id = "other";
          other.style.cssText =
            "position:fixed;right:0;top:0;width:40px;height:40px;overflow:auto;z-index:-1";
          other.innerHTML = '<div style="height:900px"></div>';
          document.body.append(other);
        }),
    });
    try {
      const get = (name) => page.getByLabel(name, { exact: true });
      const menu = page.locator("[popover]:popover-open");
      const scrollOther = async (top) => {
        await page.evaluate(
          (y) => (document.getElementById("other").scrollTop = y),
          top,
        );
        await page.waitForTimeout(80);
      };
      const focused = () =>
        page.evaluate(() => document.activeElement.getAttribute("role"));

      // The menu itself scrolls in this short window.
      await rowOf(page, "Alpha").focus();
      await page.keyboard.press("Shift+F10");
      await menu.waitFor();
      await scrollOther(300);
      await page.keyboard.press("End");
      await get("Archive").evaluate((el) => {
        const item = el.getBoundingClientRect();
        if (item.top < 0 || item.bottom > innerHeight)
          throw Error("Archive is clipped");
      });
      await menu.evaluate((el) => (el.scrollTop = 20));
      await page.waitForTimeout(80);
      assert.equal(await menu.count(), 1);
      await rowOf(page, "Alpha").evaluate((el) => {
        let parent = el.parentElement;
        while (parent.scrollHeight <= parent.clientHeight)
          parent = parent.parentElement;
        parent.scrollTop = 30;
      });
      await menu.waitFor({ state: "detached" });
      assert.equal(await focused(), "treeitem");

      // Choosing an item with the keyboard returns to the row.
      await page.keyboard.press("Shift+F10");
      await menu.waitFor();
      assert.equal(await focused(), "menuitem");
      await page.keyboard.press("End");
      await page.keyboard.press("ArrowUp");
      await page.keyboard.press("ArrowUp");
      const highlight = await get("Copy path").evaluate(
        (el) => getComputedStyle(el).backgroundColor,
      );
      assert.notEqual(highlight, "rgba(0, 0, 0, 0)");
      await page.keyboard.press("Enter");
      await menu.waitFor({ state: "detached" });
      assert.equal(await page.evaluate(() => window.copied), "/home/Alpha");
      assert.equal(await focused(), "treeitem");

      // A half-typed name survives scrolling, a right-click and a drag.
      await page.keyboard.press("Shift+F10");
      await get("Rename").click();
      await get("Name").fill("half typed");
      await scrollOther(0);
      await get("Name").click({ button: "right" });
      await get("Name").dispatchEvent("dragstart");
      await get("Name").press("ArrowDown");
      assert.equal(await menu.count(), 0);
      assert.equal(await get("Name").inputValue(), "half typed");
      await page.keyboard.press("Escape");
      await get("Name").waitFor({ state: "detached" });
      assert.equal(await focused(), "treeitem");
      assert.deepEqual(errors, []);
    } finally {
      await page.close();
    }
  });

  test("the tree has one Tab stop and arrow keys keep the focused row in view", async () => {
    const { page, errors } = await openFixture({
      viewport: { width: 300, height: 170 },
    });
    try {
      await page.getByLabel("Alpha", { exact: true }).waitFor();
      const stops = () =>
        page
          .getByRole("treeitem")
          .evaluateAll((rows) => rows.filter((r) => r.tabIndex === 0).length);
      const state = () =>
        page.evaluate(() => {
          const el = document.activeElement;
          const { top, bottom } = el.getBoundingClientRect();
          return {
            level: el.getAttribute("aria-level"),
            // Paseo removes the browser outline, so the row draws its own,
            // on the filled view: a fill would cover its parent's outline.
            visible:
              top >= 0 &&
              bottom <= innerHeight &&
              getComputedStyle(el.firstElementChild).outlineStyle === "solid",
          };
        });
      assert.equal(await stops(), 1);
      await page.getByRole("treeitem").first().focus();
      const count = await page.getByRole("treeitem").count();
      for (const key of ["ArrowDown", "ArrowUp"]) {
        for (let i = 1; i < count; i++) {
          await page.keyboard.press(key);
          assert.equal((await state()).visible, true, key + " " + i);
          assert.equal(await stops(), 1);
        }
      }
      await page.keyboard.press("End");
      assert.equal((await state()).level, "3");
      await page.keyboard.press("ArrowLeft");
      assert.equal((await state()).level, "2");
      await page.keyboard.press("ArrowLeft");
      await page.keyboard.press("ArrowLeft");
      assert.equal((await state()).level, "1");
      // Removing the focused row hands the Tab stop back.
      await page.keyboard.press("Home");
      await page.keyboard.press("ArrowDown");
      await page.getByLabel("Collapse Projects", { exact: true }).click();
      assert.equal(await stops(), 1);
      assert.deepEqual(errors, []);
    } finally {
      await page.close();
    }
  });

  test("renames a workspace in Paseo and keeps older device labels separate", async () => {
    const { page, errors } = await openFixture({
      setup: (p) =>
        p.evaluate(() => {
          window.saved = { labels: { w0: "Old label" } };
        }),
    });
    try {
      const get = (name) => page.getByLabel(name, { exact: true });
      const rename = async (from) => {
        await get(from).click({ button: "right" });
        await get("Rename").click();
      };
      // Dropping the device label must not touch the name in Paseo.
      await rename("Old label");
      await get("Restore original name").click();
      await get("Alpha").waitFor();
      assert.deepEqual(await page.evaluate(() => window.titles), []);

      await page.evaluate(() => (window.rejectTitle = true));
      await rename("Alpha");
      await get("Name").fill("Release work");
      await get("Save").click();
      await page.getByText("Host disconnected").waitFor();
      assert.equal(await get("Name").inputValue(), "Release work");
      await page.evaluate(() => (window.rejectTitle = false));
      await get("Save").click();
      await get("Release work").waitFor();
      await get("Name").waitFor({ state: "detached" });

      await rename("Release work");
      assert.equal(await get("Restore original name").count(), 0);
      await get("Name").fill("");
      await get("Save").click();
      await get("Alpha").waitFor();
      assert.deepEqual(await page.evaluate(() => window.titles), [
        ["Alpha", "Release work"],
        ["Alpha", null],
      ]);
      assert.deepEqual(await page.evaluate(() => window.saved.labels), {});
      assert.deepEqual(errors, []);
    } finally {
      await page.close();
    }
  });

  test("narrow web layouts use the touch sheet, and connecting hosts show loading", async () => {
    const narrow = await openFixture({
      viewport: { width: 380, height: 700 },
      setup: (p) => p.evaluate(() => (window.compactWeb = true)),
    });
    const connecting = await openFixture({
      setup: (p) => p.evaluate(() => (window.hostStatus = "connecting")),
    });
    const offline = await openFixture({
      setup: (p) => p.evaluate(() => (window.hostStatus = "offline")),
    });
    try {
      await narrow.page
        .getByLabel("First", { exact: true })
        .click({ button: "right" });
      const rename = narrow.page
        .getByRole("dialog")
        .getByRole("button", { name: "Rename", exact: true });
      assert.ok((await rename.boundingBox()).height >= 44);
      assert.equal(await narrow.page.locator("[popover]").count(), 0);
      await rename.click();
      const field = narrow.page.getByLabel("Name", { exact: true });
      assert.ok((await field.boundingBox()).height >= 44);

      await connecting.page.getByRole("progressbar").waitFor();
      await offline.page
        .getByText(
          "This host is offline. Your workspaces return when it reconnects.",
        )
        .waitFor();
      for (const { errors } of [narrow, connecting, offline]) {
        assert.deepEqual(errors, []);
      }
    } finally {
      for (const { page } of [narrow, connecting, offline]) await page.close();
    }
  });

  test("invalid stored settings offers Reset settings recovery", async () => {
    const { page, errors } = await openFixture({
      setup: (p) => p.evaluate(() => (window.invalidSettings = true)),
    });
    try {
      await page.getByText(/settings on this device can.t be read/).waitFor();
      await page.getByLabel("Reset settings", { exact: true }).click();
      await page.getByLabel("Reset", { exact: true }).click();
      await page.getByLabel("Alpha", { exact: true }).waitFor();
      assert.deepEqual(errors, []);
    } finally {
      await page.close();
    }
  });
});
