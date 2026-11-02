"""Capture full-page app screenshots for the presentation video."""
import asyncio, sys
from playwright.async_api import async_playwright

BASE = "http://localhost:3000"
PID = "69cfb036a19e1d1819e0f6fd"
ROUTES = [r for r in sys.argv[1:]] or [
    f"/procedures/{PID}", f"/procedures/album/{PID}", "/research", "/(tabs)/new-procedure", "/admin/audit-log", "/",
]


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2)
        page = await ctx.new_page()
        await page.goto(BASE)
        await page.wait_for_selector('[data-testid="login-email-input"]', timeout=90000)
        await page.fill('[data-testid="login-email-input"]', "Abhijit.patil")
        await page.fill('[data-testid="login-password-input"]', "Admin@123")
        await page.click('[data-testid="login-submit-btn"]')
        await page.wait_for_timeout(6000)
        for i, r in enumerate(ROUTES):
            name = r.strip("/").replace("/", "_").replace("(", "").replace(")", "") or "home"
            await page.goto(BASE + r)
            await page.wait_for_timeout(7000)
            for _ in range(3):
                sk = page.get_by_text("Skip", exact=True)
                if await sk.count():
                    await sk.first.click(); await page.wait_for_timeout(800)
            # expand the RN-web scroll container to full height for a full capture
            h = await page.evaluate("""() => { let m = 0; document.querySelectorAll('div').forEach(d => { if (d.scrollHeight > d.clientHeight + 50 && getComputedStyle(d).overflowY !== 'visible') m = Math.max(m, d.scrollHeight); }); return m; }""")
            h = min(max(h, 844) + 200, 16000)
            await page.set_viewport_size({"width": 390, "height": h})
            await page.wait_for_timeout(2500)
            await page.screenshot(path=f"/app/video/raw/{name}.png")
            await page.set_viewport_size({"width": 390, "height": 844})
            print(name, h)
        await b.close()

asyncio.run(main())
