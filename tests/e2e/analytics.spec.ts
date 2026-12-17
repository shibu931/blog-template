import { E2E_ADMIN, E2E_AUTHOR, expect, newClient, signIn, test } from "./helpers";

const CHROME_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

test("the tracker counts a real reader once, ignores bots, and the dashboard shows it", async ({ browser }) => {
  test.setTimeout(180_000);
  const stamp = Date.now().toString(36);
  const title = `Tide tables ${stamp}`;
  const slug = `tide-tables-${stamp}`;

  const { context: adminCtx, page: admin } = await newClient(browser);
  await signIn(admin, E2E_ADMIN.username, E2E_ADMIN.password, "/admin");
  await admin.goto("/admin/posts/new");
  await admin.getByLabel("Title", { exact: true }).fill(title);
  await admin.getByRole("textbox", { name: "Post body" }).click();
  await admin.keyboard.type("Reading the tide tables before a walk.");
  await admin.getByRole("button", { name: "Create draft" }).click();
  await expect(admin).toHaveURL(/\/admin\/posts\/[a-f0-9]{24}$/);
  await admin.getByRole("button", { name: "Publish now" }).click();
  await admin.getByRole("dialog").getByRole("button", { name: "Publish" }).click();
  await expect(admin.getByRole("link", { name: /View live post/ })).toBeVisible();

  // A reader (a normal browser, not headless-identified) reads the article twice (reload).
  const readerCtx = await browser.newContext({ userAgent: CHROME_UA });
  const reader = await readerCtx.newPage();
  const sent = () => reader.waitForResponse((r) => r.url().endsWith("/api/collect") && r.request().method() === "POST");
  const first = sent();
  await reader.goto(`/content/${slug}`);
  await expect(reader.getByRole("heading", { name: title, level: 1 })).toBeVisible();
  expect((await first).status()).toBe(204);
  await reader.mouse.wheel(0, 600);
  const second = sent();
  await reader.reload();
  await expect(reader.getByRole("heading", { name: title, level: 1 })).toBeVisible();
  expect((await second).status()).toBe(204);
  await readerCtx.close();

  // A bot posting the same kind of event is accepted silently but not counted.
  const botEvent = {
    v: 1,
    sid: "bot-session-0001",
    events: [{ id: "bot-event-0001", type: "page_view", path: `/content/${slug}` }],
  };
  const bot = await adminCtx.request.post("/api/collect", {
    headers: { "user-agent": "curl/8.0", "content-type": "text/plain" },
    data: JSON.stringify(botEvent),
  });
  expect(bot.status()).toBe(204);
  const dnt = await adminCtx.request.post("/api/collect", {
    headers: { "user-agent": CHROME_UA, dnt: "1", "content-type": "text/plain" },
    data: JSON.stringify({
      ...botEvent,
      sid: "dnt-session-0001",
      events: [{ ...botEvent.events[0], id: "dnt-event-0001" }],
    }),
  });
  expect(dnt.status()).toBe(204);
  const invalid = await adminCtx.request.post("/api/collect", {
    headers: { "user-agent": CHROME_UA, "content-type": "text/plain" },
    data: "{not json",
  });
  expect(invalid.status()).toBe(400);

  // The dashboard shows exactly one article view for the two page loads in one session.
  await admin.goto("/admin/analytics");
  const row = admin.getByRole("row", { name: new RegExp(title) });
  await expect(row).toBeVisible();
  await expect(row.getByRole("cell").nth(1)).toHaveText("1");

  const csv = await adminCtx.request.get("/api/export/analytics?report=posts");
  expect(csv.status()).toBe(200);
  expect(csv.headers()["content-type"]).toContain("text/csv");
  expect(await csv.text()).toContain(title);

  // Authors cannot open site analytics or export it.
  const { context: authorCtx, page: author } = await newClient(browser);
  await signIn(author, E2E_AUTHOR.username, E2E_AUTHOR.password, "/admin");
  await author.goto("/admin/analytics");
  await expect(author.getByRole("heading", { name: "Page not found" })).toBeVisible();
  expect((await authorCtx.request.get("/api/export/analytics")).status()).toBe(403);
  await Promise.all([adminCtx.close(), authorCtx.close()]);
});
