// Runtime shim for PRIVATE_EXPOSURE_SCAN_PACKAGING
export const PRIVATE_EXPOSURE_SCAN_PACKAGING = Object.freeze({
  observer: {
    available: false,
    label: "Not available",
    maxTargetsPerScan: 0,
    description:
      "Upgrade to Starter or Alignment to access Private Exposure Scans.",
  },
  starter: {
    available: false,
    label: "Not available",
    maxTargetsPerScan: 0,
    description: "Upgrade to Alignment to access Private Exposure Scans.",
  },
  alignment: {
    available: true,
    label: "Standard",
    maxTargetsPerScan: 3,
    description: "Run private exposure scans on up to 3 targets per request.",
  },
  signal: {
    available: true,
    label: "Advanced",
    maxTargetsPerScan: 10,
    description:
      "Full private exposure scanning with up to 10 targets per request.",
  },
  scorefix: {
    available: true,
    label: "Premium",
    maxTargetsPerScan: 20,
    description: "Unlimited private exposure scanning logic.",
  },
  agency: {
    available: true,
    label: "Agency",
    maxTargetsPerScan: 50,
    description: "Full private exposure scanning for agency clients.",
  },
});

export default PRIVATE_EXPOSURE_SCAN_PACKAGING;
