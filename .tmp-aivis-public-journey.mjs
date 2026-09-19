const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function state(page, ui, label) {
  await page
    .waitForFunction(() => (document.body?.innerText || "").trim().length > 0)
    .catch(() => {});
  const snap = await ui.snapshot({ full: false });
  const text = await page.evaluate(() => document.body?.innerText || "");
  return {
    label,
    url: page.url(),
    title: await page.title(),
    bodyChars: text.trim().length,
    heading: text.replace(/\s+/g, " ").trim().slice(0, 500),
    controls: snap.split("\n").slice(0, 80),
  };
}

function refFor(snap, pattern) {
  const match = snap.match(new RegExp(`@(e\\d+) .*${pattern}`, "i"));
  return match ? `@${match[1]}` : null;
}

export default async function run(page, ui) {
  const result = [];
  let snap = await ui.snapshot();

  const reject = refFor(snap, "Reject non-essential");
  if (reject) {
    await ui.click(reject);
    await wait(500);
    snap = await ui.snapshot();
  }

  result.push(await state(page, ui, "homepage"));

  let cta = refFor(snap, "Run Free Audit");
  if (cta) {
    await ui.click(cta);
    await wait(1000);
    snap = await ui.snapshot();
    result.push(await state(page, ui, "after Run Free Audit"));
  }

  await page.goto("https://aivis.biz/", {
    waitUntil: "domcontentloaded",
    timeout: 30000,
  });
  await wait(1000);
  snap = await ui.snapshot();
  const login = refFor(snap, "Log in");
  if (login) {
    await ui.click(login);
    await wait(1000);
    snap = await ui.snapshot();
    result.push(await state(page, ui, "after Log in"));
  }

  await page.goto("https://aivis.biz/pricing", {
    waitUntil: "domcontentloaded",
    timeout: 30000,
  });
  await wait(1200);
  snap = await ui.snapshot();
  result.push(await state(page, ui, "pricing"));

  const freePricing = refFor(
    snap,
    "Start Free|Start Free, No Card|Get Starter",
  );
  if (freePricing) {
    await ui.click(freePricing);
    await wait(1000);
    snap = await ui.snapshot();
    result.push(await state(page, ui, "after pricing free CTA"));
  }

  await page.goto("https://aivis.biz/", {
    waitUntil: "domcontentloaded",
    timeout: 30000,
  });
  await wait(1000);
  snap = await ui.snapshot();
  const urlInput = refFor(snap, "Your website URL");
  const scan = refFor(snap, "Scan Website");
  if (urlInput && scan) {
    await ui.fill(urlInput, "not-a-url");
    await ui.click(scan);
    await wait(1000);
    result.push(await state(page, ui, "invalid URL submission"));
  }

  return { result };
}
