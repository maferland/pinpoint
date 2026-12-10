import { test, expect } from "./cli-fixture";

test.use({ comparisonPairs: 2 });

test("rail comments open their comparison and pin by mouse and keyboard", async ({ page, pinpointCli }) => {
  const comments = [
    { id: "second-after", imageIndex: 3, comment: "Second after" },
    { id: "first-before", imageIndex: 0, comment: "First before" },
    { id: "second-before", imageIndex: 2, comment: "Second before" },
  ];
  const saved = await page.request.put(`${pinpointCli.url.replace("/review/", "/api/review/")}/annotations`, {
    data: comments.map((ann, i) => ({ ...ann, number: i + 1, pin: { x: 50, y: 50 } })),
  });
  expect(saved.ok()).toBe(true);
  await page.goto(pinpointCli.url);
  const filename = (pair: number) => page.getByText(`pair-${pair}-before.png· before vs. after`, { exact: true });
  const card = (name: string) => page.getByRole("button", { name: new RegExp(name) });
  const editor = page.getByTestId("popover-textarea");
  await expect(filename(1)).toBeVisible();
  await page.getByRole("button", { name: "Switch", exact: true }).click();
  await card("Second after").click();
  await expect(filename(2)).toBeVisible();
  await expect(editor).toHaveValue("Second after");
  await card("Second after").click();
  await expect(editor).toHaveValue("Second after");
  await card("Second before").click();
  await expect(editor).toHaveValue("Second before");
  await expect(card("Second before")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Shift+Tab");
  await expect(card("First before")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(filename(1)).toBeVisible();
  await expect(editor).toHaveValue("First before");
  await expect(card("First before")).toHaveAttribute("aria-pressed", "true");
  await expect(card("Second before")).toHaveAttribute("aria-pressed", "false");
});
