from playwright.sync_api import sync_playwright

with sync_playwright() as p:
    browser = p.chromium.launch()
    context = browser.new_context()
    page = context.new_page()
    
    # Go to the page
    page.goto('https://aivis.biz/app/scan', timeout=15_000, wait_until='domcontentloaded')
    page.wait_for_timeout(2000)
    print('URL after 2s:', page.url)
    
    # Try locator.is_visible with 500ms timeout
    locator = page.locator('input[placeholder="paste url"]')
    try:
        result = locator.is_visible(timeout=500)
        print('is_visible result:', result)
    except Exception as e:
        print('is_visible error:', type(e).__name__, str(e)[:100])
    
    browser.close()
