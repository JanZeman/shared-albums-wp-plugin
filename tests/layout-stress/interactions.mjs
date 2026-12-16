export async function movePointerToReveal(page, point) {
  await page.mouse.move(point.x, point.y);
}

export async function activateControlAtPoint(page, locator, touch) {
  if (touch) {
    const box = await locator.boundingBox();
    if (!box) return false;
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    return true;
  }
  await locator.click({ timeout: 10000 });
  return true;
}
