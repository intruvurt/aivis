const DEFAULT_TARGETS = [
  {
    url: "https://aivis.biz/",
    requiredHeaders: [
      {
        name: "content-security-policy",
        test: (value) => value.toLowerCase().includes("default-src"),
        message: "must include default-src",
      },
      {
        name: "strict-transport-security",
        test: (value) => /max-age=\d+/i.test(value),
        message: "must include max-age",
      },
      {
        name: "x-content-type-options",
        test: (value) => value.toLowerCase() === "nosniff",
        message: "must be nosniff",
      },
      {
        name: "x-frame-options",
        test: (value) => /^(sameorigin|deny)$/i.test(value),
        message: "must be SAMEORIGIN or DENY",
      },
      {
        name: "referrer-policy",
        test: (value) =>
          /^(same-origin|strict-origin-when-cross-origin)$/i.test(value),
        message: "must be same-origin or strict-origin-when-cross-origin",
      },
    ],
  },
  {
    url: "https://api.aivis.biz/api/health",
    requiredHeaders: [
      {
        name: "x-robots-tag",
        test: (value) => value.toLowerCase().includes("noindex"),
        message: "must include noindex",
      },
      {
        name: "content-security-policy",
        test: (value) => value.toLowerCase().includes("strict-dynamic"),
        message: "must include strict-dynamic",
      },
      {
        name: "strict-transport-security",
        test: (value) => /max-age=\d+/i.test(value),
        message: "must include max-age",
      },
    ],
  },
];

function getHeader(headers, name) {
  return headers.get(name) || "";
}

async function verifyTarget(target) {
  const response = await fetch(target.url, {
    method: "HEAD",
    redirect: "follow",
  });

  if (!response.ok) {
    throw new Error(`${target.url} returned ${response.status}`);
  }

  const errors = [];

  for (const rule of target.requiredHeaders) {
    const value = getHeader(response.headers, rule.name).trim();
    if (!value) {
      errors.push(`${target.url} missing header: ${rule.name}`);
      continue;
    }
    if (!rule.test(value)) {
      errors.push(
        `${target.url} invalid ${rule.name}: ${rule.message} (got: ${value})`,
      );
    }
  }

  return errors;
}

async function main() {
  const allErrors = [];
  for (const target of DEFAULT_TARGETS) {
    const errors = await verifyTarget(target);
    allErrors.push(...errors);
  }

  if (allErrors.length > 0) {
    for (const error of allErrors) {
      console.error(`[header-contract] ${error}`);
    }
    process.exit(1);
  }

  console.log(
    "[header-contract] ok: required headers verified on app + api hosts",
  );
}

main().catch((error) => {
  console.error(`[header-contract] failed: ${error.message}`);
  process.exit(1);
});
