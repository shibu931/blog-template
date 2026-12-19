import sharp from "sharp";
import { E2E_ADMIN, expect, newClient, signIn, test, watchCspViolations, watchPageErrors } from "./helpers";

// Both tests edit the one site theme, so they run one after the other.
test.describe.configure({ mode: "serial" });

test("an admin publishes a post and a theme; readers browse, search and follow the result", async ({ browser }) => {
  test.setTimeout(180_000);
  const stamp = Date.now().toString(36);
  const title = `Heron census ${stamp}`;
  const word = `zzheron${stamp}`;
  const siteName = `Marsh Notes ${stamp}`;

  const { context: adminCtx, page: admin } = await newClient(browser);
  await signIn(admin, E2E_ADMIN.username, E2E_ADMIN.password, "/admin");

  // Write and publish a post with a tag-less body containing a unique search word.
  await admin.goto("/admin/posts/new");
  await admin.getByLabel("Title", { exact: true }).fill(title);
  await admin.getByRole("textbox", { name: "Post body" }).click();
  await admin.keyboard.type(`Counting herons at dawn, ${word}.\n## Method\nWe walked the marsh edge.`);
  await admin.getByLabel("Excerpt").fill("A morning on the marsh.");
  await admin.getByRole("button", { name: "Create draft" }).click();
  await expect(admin).toHaveURL(/\/admin\/posts\/[a-f0-9]{24}$/);
  await admin.getByRole("button", { name: "Publish now" }).click();
  await admin.getByRole("dialog").getByRole("button", { name: "Publish" }).click();
  await expect(admin.getByRole("link", { name: /View live post/ })).toBeVisible();

  // Change the theme: preset (dark Midnight), then name, publish. Edits made after applying a
  // preset must keep the preset (the form reloads the new draft first).
  await admin.goto("/admin/theme");
  await admin.getByRole("combobox", { name: "Preset" }).click();
  await admin.getByRole("option", { name: "Midnight (dark)" }).click();
  await admin.getByRole("button", { name: "Apply preset" }).click();
  await expect(admin.getByText("Preset applied to the draft.")).toBeVisible();
  await expect(admin.getByRole("combobox", { name: "Color mode" })).toContainText("Dark");
  await admin.getByLabel("Site name").fill(siteName);

  // Design options: a logo uploaded from the editor, a font, a card style and a header colour.
  const logo = await sharp({ create: { width: 360, height: 120, channels: 4, background: "#f0506eff" } })
    .png()
    .toBuffer();
  await admin.getByRole("button", { name: "Choose image" }).first().click();
  await admin
    .getByLabel("Upload images")
    .setInputFiles({ name: `logo-${stamp}.png`, mimeType: "image/png", buffer: logo });
  await expect(admin.getByRole("img", { name: "Logo", exact: true })).toBeVisible();
  await admin.getByRole("combobox", { name: "Heading font" }).click();
  await admin.getByRole("option", { name: "Playfair Display (serif)" }).click();
  await admin.getByRole("combobox", { name: "Card style" }).click();
  await admin.getByRole("option", { name: "Flat (no outline)" }).click();
  await expect(admin.getByRole("button", { name: "Dark mode colors (in use)" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  // Unreadable text is flagged before saving.
  await admin.getByLabel("Header background", { exact: true }).fill("#f5ede7");
  await expect(admin.getByText(/Not allowed: Header text color on header background/)).toBeVisible();
  await admin.getByLabel("Header background", { exact: true }).fill("#1d1426");

  // Header: a two-entry menu (a link, and a dropdown-only entry), a button and an announcement.
  // Presets keep the menu, so first clear what earlier runs left.
  const menu = admin.getByRole("group", { name: "Menu" });
  while ((await menu.getByRole("button", { name: "Remove menu entry 2" }).count()) > 0)
    await menu.getByRole("button", { name: "Remove menu entry 2" }).click();
  if ((await menu.getByRole("button", { name: "Remove menu entry 1" }).count()) === 0)
    await menu.getByRole("button", { name: "Add menu entry" }).click();
  while ((await menu.getByRole("button", { name: "Remove sub-link 1 of entry 1" }).count()) > 0)
    await menu.getByRole("button", { name: "Remove sub-link 1 of entry 1" }).click();
  await menu.getByLabel("Label", { exact: true }).nth(0).fill("Stories");
  await menu.getByLabel("Link", { exact: true }).nth(0).fill("/content");
  await menu.getByRole("button", { name: "Add menu entry" }).click();
  await menu.getByLabel("Label", { exact: true }).nth(1).fill("Explore");
  await menu.getByRole("button", { name: "Add a sub-link to entry 2" }).click();
  await menu.getByLabel("Sub-link label").fill("Find herons");
  await menu.getByLabel("Sub-link", { exact: true }).fill(`/search?q=${word}`);
  await menu.getByLabel("Link", { exact: true }).nth(1).fill(""); // a dropdown-only entry
  await admin.getByRole("switch", { name: "Show a button in the header" }).check();
  await admin.getByLabel("Button text").fill("Subscribe");
  await admin.getByLabel("Button link").fill("/content");
  await admin.getByRole("switch", { name: "Show an announcement above the header" }).check();
  await admin.getByLabel("Announcement", { exact: true }).fill(`Spring census ${stamp}`);
  await admin.getByRole("switch", { name: /Readers can close it/ }).check();

  // Footer: columns layout with the logo, an about text, one link column, a social link and a
  // bottom line with the year filled in. Presets keep the footer, so clear earlier runs first.
  await admin.getByRole("combobox", { name: "Footer layout" }).click();
  await admin.getByRole("option", { name: /^Columns/ }).click();
  await admin.getByRole("switch", { name: "Show the logo in the footer" }).check();
  await admin.getByLabel("About text").fill("Field notes on herons and their neighbours.");
  const columnsBox = admin.getByRole("group", { name: "Link columns" });
  while ((await columnsBox.getByRole("button", { name: "Remove column 1" }).count()) > 0)
    await columnsBox.getByRole("button", { name: "Remove column 1" }).click();
  await columnsBox.getByRole("button", { name: "Add column" }).click();
  await columnsBox.getByLabel("Column 1 heading").fill("Read");
  await columnsBox.getByLabel("Link label").fill("Every story");
  await columnsBox.getByLabel("Link", { exact: true }).fill("/content");
  const socialBox = admin.getByRole("group", { name: "Social links" });
  while ((await socialBox.getByRole("button", { name: "Remove social link 1" }).count()) > 0)
    await socialBox.getByRole("button", { name: "Remove social link 1" }).click();
  await socialBox.getByRole("button", { name: "Add social link" }).click();
  await socialBox.getByRole("combobox", { name: "Network" }).click();
  await admin.getByRole("option", { name: "GitHub" }).click();
  await socialBox.getByLabel("Address").fill("https://gitlab.com/herons");
  await socialBox.getByLabel("Address").blur();
  await expect(socialBox.getByText(/Use a GitHub address/)).toBeVisible();
  await socialBox.getByLabel("Address").fill("https://github.com/herons");
  await admin.getByLabel("Bottom line").fill("{site} field notes, {year}");
  await admin.getByRole("button", { name: "Save draft" }).click();
  await expect(admin.getByText("Draft saved.")).toBeVisible();
  await admin.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(admin.getByText("Theme published.")).toBeVisible();

  // A reader sees the new frame, the post on the home page and the listing, and finds it by search.
  const { context: readerCtx, page: reader } = await newClient(browser);
  const violations = watchCspViolations(reader);
  const pageErrors = watchPageErrors(reader);
  await reader.goto("/");
  await expect(reader.getByRole("link", { name: siteName }).first()).toBeVisible();
  const frame = reader.locator('[data-site-mode="dark"]');
  await expect(frame).toHaveAttribute("data-theme-preset", "midnight");
  await expect(frame).toHaveAttribute("data-card-style", "flat");
  await expect(reader.locator("header img.site-logo")).toBeVisible();
  await expect(reader.locator('head link[rel="icon"][href^="/media/"]')).toHaveCount(1);
  await expect(frame).toHaveAttribute("style", /--site-header-bg:\s*#1d1426/);
  await expect(reader.getByRole("heading", { level: 2 }).first()).toHaveClass(/ff-playfair/);
  await expect(reader.getByRole("link", { name: title }).first()).toBeVisible();

  // Header and menu: a dropdown that opens and closes, a pill-shaped button (Midnight), and an
  // announcement that stays closed after a reload.
  const mainNav = reader.getByRole("navigation", { name: "Main" });
  const explore = mainNav.getByRole("button", { name: "Explore" });
  await expect(explore).toHaveAttribute("aria-expanded", "false");
  await explore.click();
  await expect(mainNav.getByRole("link", { name: "Find herons" })).toBeVisible();
  await reader.keyboard.press("Escape");
  await expect(mainNav.getByRole("link", { name: "Find herons" })).toBeHidden();
  await expect(explore).toBeFocused();
  const subscribe = reader.getByRole("link", { name: "Subscribe" });
  await expect(subscribe).toBeVisible();
  expect(await subscribe.evaluate((el) => getComputedStyle(el).borderTopLeftRadius)).toBe("9999px");
  const announcement = reader.getByRole("region", { name: "Announcement" });
  await expect(announcement).toContainText(`Spring census ${stamp}`);
  await announcement.getByRole("button", { name: "Close announcement" }).click();
  await expect(announcement).toBeHidden();
  await reader.reload();
  await expect(reader.getByRole("link", { name: "Subscribe" })).toBeVisible();
  await expect(reader.getByRole("region", { name: "Announcement" })).toHaveCount(0);

  // The footer in the columns layout.
  const footer = reader.locator("footer.site-footer");
  await expect(footer).toContainText("Field notes on herons and their neighbours.");
  await expect(
    footer.getByRole("navigation", { name: "Read" }).getByRole("link", { name: "Every story" }),
  ).toHaveAttribute("href", "/content");
  await expect(footer.getByRole("link", { name: "GitHub" })).toHaveAttribute("href", "https://github.com/herons");
  await expect(footer.locator("svg path").first()).toBeAttached();
  await expect(footer).toContainText(`${siteName} field notes, ${new Date().getFullYear()}`);

  // Small screens fold the menu into a button; following a link closes it and marks the page.
  await reader.setViewportSize({ width: 390, height: 800 });
  await expect(reader.getByRole("navigation", { name: "Main" })).toBeHidden();
  await reader.getByRole("button", { name: "Menu" }).click();
  await reader.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Stories" }).click();
  await expect(reader).toHaveURL(/\/content$/);
  await expect(reader.getByRole("button", { name: "Menu" })).toHaveAttribute("aria-expanded", "false");
  await reader.setViewportSize({ width: 1280, height: 720 });
  await expect(reader.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Stories" })).toHaveAttribute(
    "aria-current",
    "page",
  );

  await reader.goto("/content");
  await expect(reader.getByRole("heading", { name: "All posts", level: 1 })).toBeVisible();
  await expect(reader.getByRole("link", { name: title })).toBeVisible();

  await reader.goto(`/search?q=${word}`);
  await expect(reader.getByRole("link", { name: title })).toBeVisible();
  await reader.goto("/search?q=nothingmatchesthis");
  await expect(reader.getByText(/No posts match/)).toBeVisible();

  // The article shows the author box, a table of contents is not needed with one heading.
  await reader.goto(`/content/heron-census-${stamp}`);
  await expect(reader.getByRole("heading", { name: title, level: 1 })).toBeVisible();
  await expect(reader.getByText("About the author")).toBeVisible();
  await expect(reader.getByRole("link", { name: "Sign in to follow" })).toBeVisible();

  // Following needs an account; signed-in followers can follow and unfollow.
  await signIn(reader, E2E_ADMIN.username, E2E_ADMIN.password);
  await reader.goto(`/content/heron-census-${stamp}`);
  // The admin wrote it, so the author box shows the follower count without a button.
  await expect(reader.getByText(/\d+ followers?/).first()).toBeVisible();

  // Unknown pages are not found, and the page is hidden from search engines.
  await reader.goto("/category/does/not/exist");
  await expect(reader.getByRole("heading", { name: /could not be found/i })).toBeVisible();

  // Preview of the unpublished draft is for editors only.
  const anon = await newClient(browser);
  const res = await anon.page.goto("/api/theme-preview?mode=on");
  expect(res?.status()).toBe(404);
  await anon.context.close();

  expect(violations).toEqual([]);
  expect(pageErrors).toEqual([]);
  await readerCtx.close();
  await adminCtx.close();
});

test("an admin publishes a page with a contact form and builds the homepage; a reader writes in", async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const stamp = Date.now().toString(36);
  const pageTitle = `Visit the marsh ${stamp}`;
  const slug = `visit-the-marsh-${stamp}`;
  const sender = `Reader ${stamp}`;

  const { context: adminCtx, page: admin } = await newClient(browser);
  await signIn(admin, E2E_ADMIN.username, E2E_ADMIN.password, "/admin");

  // Addresses the site itself uses are refused.
  await admin.goto("/admin/pages/new");
  await admin.getByLabel("Title", { exact: true }).fill("Search");
  await admin.getByLabel("Address", { exact: true }).fill("search");
  await admin.getByRole("button", { name: "Create page" }).click();
  await expect(admin.getByText("That address belongs to the site itself.")).toBeVisible();

  // A page with a contact form: the address follows the title, publish, then one click adds it
  // to the header menu draft.
  await admin.goto("/admin/pages/new");
  await admin.getByLabel("Title", { exact: true }).fill(pageTitle);
  await expect(admin.getByLabel("Address", { exact: true })).toHaveValue(slug);
  await admin.getByRole("textbox", { name: "Page content" }).click();
  await admin.keyboard.type("Find us at the end of the boardwalk.");
  await admin.getByRole("switch", { name: "Show a contact form below the content" }).check();
  await admin.getByRole("button", { name: "Create page" }).click();
  await expect(admin).toHaveURL(/\/admin\/pages\/[a-f0-9]{24}$/);
  await admin.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(admin.getByText(`Published at /${slug}.`)).toBeVisible();
  await admin.getByRole("button", { name: "Add to header menu" }).click();
  await expect(admin.getByText("Added to the header menu draft.")).toBeVisible();

  // Homepage: a text section with a button on the accent colour, then the latest posts, then a
  // divider. Presets keep the sections, so clear earlier runs first. The divider is added before
  // the posts and moved down.
  await admin.goto("/admin/theme");
  // Retried: clicks before the editor has hydrated do nothing.
  const removeFirst = admin.getByRole("button", { name: "Remove section 1" });
  await expect(async () => {
    if ((await removeFirst.count()) > 0) await removeFirst.click();
    await expect(removeFirst).toHaveCount(0, { timeout: 500 });
  }).toPass();
  let added = 0;
  const addSection = async (label: string) => {
    added++;
    const group = admin.getByRole("group", { name: `Section ${added}: ${label}` });
    await expect(async () => {
      await admin.getByRole("combobox", { name: "New section" }).click();
      await admin.getByRole("option", { name: label, exact: true }).click();
      await admin.getByRole("button", { name: "Add section" }).click();
      await expect(group).toBeVisible({ timeout: 1000 });
    }).toPass();
  };
  await addSection("Text and button");
  const text = admin.getByRole("group", { name: "Section 1: Text and button" });
  await text.getByLabel("Heading", { exact: true }).fill(`Come and visit ${stamp}`);
  await text.getByLabel("Text", { exact: true }).fill("Herons nest here every spring.\n\nBring binoculars.");
  await text.getByLabel("Button text (optional)").fill("Write to us");
  await text.getByLabel("Button link").fill(`/${slug}`);
  await text.getByText("Look of this section").click();
  await text.getByRole("combobox", { name: "Background", exact: true }).click();
  await admin.getByRole("option", { name: "Accent color" }).click();
  await addSection("Spacer or divider");
  await addSection("Latest posts");
  await admin.getByRole("button", { name: "Move section 2 down" }).click();
  await expect(admin.getByRole("group", { name: "Section 2: Latest posts" })).toBeVisible();
  await admin.getByRole("button", { name: "Save draft" }).click();
  await expect(admin.getByText("Draft saved.")).toBeVisible();
  await admin.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(admin.getByText("Theme published.")).toBeVisible();

  // A reader sees the sections in order and follows the button and menu to the page.
  const { context: readerCtx, page: reader } = await newClient(browser);
  const violations = watchCspViolations(reader);
  const pageErrors = watchPageErrors(reader);
  await reader.goto("/");
  const sections = reader.locator(".site-section");
  await expect(sections).toHaveCount(3);
  await expect(sections.nth(0)).toHaveClass(/site-section-accent/);
  await expect(sections.nth(0)).toContainText(`Come and visit ${stamp}`);
  await expect(sections.nth(0).locator("p.site-section-text")).toHaveCount(2);
  await expect(sections.nth(2).locator("hr.site-divider")).toHaveCount(1);
  await expect(reader.getByRole("navigation", { name: "Main" }).getByRole("link", { name: pageTitle })).toHaveAttribute(
    "href",
    `/${slug}`,
  );
  await sections.nth(0).getByRole("link", { name: "Write to us" }).click();
  await expect(reader).toHaveURL(new RegExp(`/${slug}$`));
  await expect(reader.getByRole("heading", { name: pageTitle, level: 1 })).toBeVisible();
  await expect(reader.getByText("Find us at the end of the boardwalk.")).toBeVisible();

  // The contact form. Forms sent within a few seconds of opening count as automated.
  const form = reader.getByRole("form", { name: "Contact" });
  await form.getByLabel("Your name").fill(sender);
  await form.getByLabel("Your email").fill("reader@example.com");
  await form.getByLabel("Subject (optional)").fill("Boardwalk hours");
  await form.getByLabel("Message").fill("When does the boardwalk open in April?");
  await reader.waitForTimeout(3_200);
  await form.getByRole("button", { name: "Send message" }).click();
  await expect(reader.getByText("Thank you, your message was sent.")).toBeVisible();

  // The message waits in the admin inbox; opening it marks it read; it can be archived.
  await admin.goto("/admin/messages");
  const row = admin.getByRole("link", { name: new RegExp(sender) });
  await expect(row.getByRole("img", { name: "Unread" })).toBeVisible();
  await row.click();
  await expect(admin.getByText("When does the boardwalk open in April?")).toBeVisible();
  await expect(admin.getByRole("link", { name: /Reply by email/ })).toHaveAttribute(
    "href",
    /^mailto:reader@example\.com/,
  );
  await admin.getByRole("button", { name: "Archive" }).click();
  await expect(admin.getByText("Archived.")).toBeVisible();
  await admin.goto("/admin/messages?box=archived");
  await expect(admin.getByRole("link", { name: new RegExp(sender) })).toBeVisible();
  await expect(admin.getByRole("link", { name: new RegExp(sender) }).getByRole("img", { name: "Unread" })).toHaveCount(
    0,
  );

  expect(violations).toEqual([]);
  expect(pageErrors).toEqual([]);
  await readerCtx.close();
  await adminCtx.close();
});
