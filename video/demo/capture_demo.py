"""Capture the demo case: live Phase 1 typing frames + full-page shots of the completed case."""
import asyncio, json, os
from playwright.async_api import async_playwright

BASE = "http://localhost:3000"
PID = json.load(open("/app/video/demo/state.json"))["pid"]
OUT = "/app/video/demo/frames"
os.makedirs(OUT + "/p1", exist_ok=True)
FULLH = """() => { let m = 0; document.querySelectorAll('div').forEach(d => { if (d.scrollHeight > d.clientHeight + 50 && getComputedStyle(d).overflowY !== 'visible') m = Math.max(m, d.scrollHeight); }); return m; }"""


async def login(page, user, pw):
    await page.goto(BASE)
    await page.wait_for_selector('[data-testid="login-email-input"]', timeout=90000)
    await page.fill('[data-testid="login-email-input"]', user)
    await page.fill('[data-testid="login-password-input"]', pw)
    await page.click('[data-testid="login-submit-btn"]')
    await page.wait_for_timeout(6000)


async def skip(page):
    for _ in range(3):
        sk = page.get_by_text("Skip", exact=True)
        if await sk.count():
            await sk.first.click(); await page.wait_for_timeout(600)


async def full(page, route, name):
    await page.goto(BASE + route)
    await page.wait_for_timeout(8000)
    await skip(page)
    h = await page.evaluate(FULLH)
    await page.set_viewport_size({"width": 390, "height": min(max(h, 844) + 200, 16000)})
    await page.wait_for_timeout(2500)
    await page.screenshot(path=f"{OUT}/{name}.png")
    await page.set_viewport_size({"width": 390, "height": 844})
    print(name, h, flush=True)


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        if os.environ.get('ONLY_CASE'):
            ctx = await b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2)
            page = await ctx.new_page()
            await login(page, 'Abhijit.patil@dental.edu', 'Admin@123')
            await full(page, f'/procedures/{PID}', 'case')
            await b.close(); return
        # --- Phase 1 live entry (student)
        ctx = await b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2)
        page = await ctx.new_page()
        await login(page, "Gaurav.pandey@student.dental.edu", "Student@123")
        await page.goto(BASE + "/(tabs)/new-procedure")
        await page.wait_for_timeout(8000)
        await skip(page)
        n = 0

        async def snap():
            nonlocal n
            await page.screenshot(path=f"{OUT}/p1/{n:04d}.png"); n += 1
        for _ in range(4):
            await snap()
        await page.click('[data-testid="patient-name-input"]')
        for ch in "Demo Patient":
            await page.keyboard.type(ch); await snap()
        await page.click('[data-testid="registration-number-input"]')
        for ch in "DEMO-2026-025":
            await page.keyboard.type(ch)
            if ch in "-05":
                await snap()
        await snap()
        for _ in range(26):  # scroll through the form
            await page.mouse.move(195, 500)
            await page.mouse.wheel(0, 220)
            await page.wait_for_timeout(250)
            await snap()
            t = page.get_by_text("Multiple Conventional Implants", exact=True)
            if await t.count() and await t.first.is_visible():
                try:
                    await t.first.click(timeout=2000); await page.wait_for_timeout(1200); await snap(); await snap()
                except Exception:
                    pass
        print("p1 frames", n, flush=True)
        await ctx.close()
        # --- Completed case (in-charge view)
        ctx = await b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2)
        page = await ctx.new_page()
        await login(page, "Abhijit.patil@dental.edu", "Admin@123")
        await full(page, f"/procedures/{PID}", "case")
        await full(page, f"/procedures/followup/{PID}?n=1", "followup")
        await b.close()

asyncio.run(main())
