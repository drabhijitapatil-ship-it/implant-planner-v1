import asyncio, json
from playwright.async_api import async_playwright
PID=json.load(open('state.json'))['pid']
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); page=await (await b.new_context(viewport={"width":390,"height":844})).new_page()
        errs=[]
        page.on("pageerror", lambda e: errs.append(str(e)+"\n"+(e.stack or "")[:1500]))
        await page.goto("http://localhost:3000")
        await page.wait_for_selector('[data-testid="login-email-input"]', timeout=90000)
        await page.fill('[data-testid="login-email-input"]',"Abhijit.patil@dental.edu"); await page.fill('[data-testid="login-password-input"]',"Admin@123")
        await page.click('[data-testid="login-submit-btn"]'); await page.wait_for_timeout(6000)
        await page.goto(f"http://localhost:3000/procedures/{PID}"); await page.wait_for_timeout(9000)
        for e in errs[:2]: print(e)
        await b.close()
asyncio.run(main())
