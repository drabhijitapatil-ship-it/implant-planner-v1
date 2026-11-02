"""Capture AI screens: full case page (diagnosis + AI summary) and the per-case AI chat."""
import asyncio
from playwright.async_api import async_playwright

BASE = "http://localhost:3000"
PID = "69cfb036a19e1d1819e0f6fd"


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
        await page.goto(f"{BASE}/procedures/{PID}")
        await page.wait_for_timeout(8000)
        # full page for diagnosis + AI summary
        h = await page.evaluate("""() => { let m = 0; document.querySelectorAll('div').forEach(d => { if (d.scrollHeight > d.clientHeight + 50 && getComputedStyle(d).overflowY !== 'visible') m = Math.max(m, d.scrollHeight); }); return m; }""")
        await page.set_viewport_size({"width": 390, "height": min(h + 200, 16000)})
        await page.wait_for_timeout(2500)
        pass
        await page.set_viewport_size({"width": 390, "height": 844})
        await page.wait_for_timeout(1500)
        # AI chat
        await page.goto(f"{BASE}/procedures/{PID}")
        await page.wait_for_timeout(8000)
        await page.locator('[data-testid="ai-chat-fab"]').first.click(force=True)
        await page.wait_for_timeout(2000)
        await page.screenshot(path="/app/video/raw/ai_chat_open.png")
        await page.get_by_placeholder("Ask about this case...").fill("Is this case suitable for immediate loading? Summarise the key risks.")
        await page.wait_for_timeout(500)
        r = await page.evaluate('''() => { const els=[...document.querySelectorAll('div')].filter(d=>{const c=getComputedStyle(d); return c.backgroundColor==='rgb(13, 71, 161)' && Math.round(d.getBoundingClientRect().width)===42;}); if(!els.length) return 0; const b=els[els.length-1].getBoundingClientRect(); return [b.x+b.width/2,b.y+b.height/2]; }''')
        print('send at', r)
        await page.mouse.click(r[0], r[1])
        await page.wait_for_timeout(1500)
        await page.screenshot(path="/app/video/raw/ai_chat_q.png")
        for _ in range(60):
            await page.wait_for_timeout(2000)
            n = await page.get_by_text("Sorry, I encountered").count()
            busy = await page.evaluate("() => !!document.querySelector('[role=progressbar]')")
            if n or not busy:
                break
        await page.wait_for_timeout(1500)
        await page.screenshot(path="/app/video/raw/ai_chat.png")
        print("ok")
        await b.close()

asyncio.run(main())
