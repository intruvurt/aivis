"""Check actual DOM content when page is at /app/scan URL after Cloudflare redirect"""
from playwright.sync_api import sync_playwright

with sync_playwright() as p:
    browser = p.chromium.launch()
    context = browser.new_context()
    page = context.new_page()

    # Go directly to /app/scan (Cloudflare will 308 to /)
    page.goto("https://aivis.biz/app/scan", timeout=15_000, wait_until="domcontentloaded")
    page.wait_for_timeout(3000)

    print("URL:", page.url)
    content = page.content()

    # Find body text
    import re
    body_match = re.search(r'<body[^>]*>(.*?)</body>', content, re.DOTALL)
    if body_match:
        body_text = re.sub(r'<[^>]+>', ' ', body_match.group(1))
        body_text = re.sub(r'\s+', ' ', body_text).strip()
        print("Body text (first 500):", body_text[:500])

    # Look for specific elements
    root = page.locator('#root')
    print("Root exists:", root.count())

    # List all visible text elements
    all_text = []
    try:
        page.locator('body').inner_text()
    except:
        pass

    # Check for specific markers
    print("Has login form:", 'login' in content.lower() or 'signin' in content.lower())
    print("Has public nav:", 'public-route' in content.lower() or 'landing' in content.lower())
    print("Has app nav:", 'app-layout' in content.lower() or 'sidebar' in content.lower())

    # Check for the input
    input_locator = page.locator('input[placeholder="paste url"]')
    print(f"Input count: {input_locator.count()}")

    # List all inputs
    inputs = page.locator('input').all()
    for i, inp in enumerate(inputs[:10]):
        try:
            ph = inp.get_attribute('placeholder') or ''
            tp = inp.get_attribute('type') or 'text'
            print(f"  Input {i}: type={tp}, placeholder={ph}")
        except:
            print(f"  Input {i}: error reading")

    browser.close()
    print("DONE")
