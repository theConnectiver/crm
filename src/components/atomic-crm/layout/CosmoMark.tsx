// Cosmo avatar mark (static, no animation).
// Source: CosmoGo, ui/src/lib/avatar/CosmoAvatar.svelte and ui/src/assets/cosmo-logo.svg
// at commit 827ed787661c3399b948b67c86de637b707632bd (internal repository).
// The mark takes the text colour of its tile (currentColor).
export const CosmoMark = ({ className }: { className?: string }) => (
  <svg
    viewBox="-540 -385 1080 708"
    aria-hidden="true"
    focusable="false"
    fill="currentColor"
    className={className}
  >
    <path
      fillRule="evenodd"
      d="M-321 0a321 321 0 1 0 642 0a321 321 0 1 0-642 0ZM-220.15 2.6a76.5 111 0 1 0 153 0a76.5 111 0 1 0-153 0ZM67.15 2.6a76.5 111 0 1 0 153 0a76.5 111 0 1 0-153 0Z"
    />
    <path d="M514.3-382.9C520.6-301.5 517.9-215.4 505.3-137.9 415.9-51.6 371.5 55.7 328.3 162.1 345 59.8 352.9-46.2 383.3-142.9 408.6-230.5 452.9-310.3 514.3-382.9ZM538.3-27.9C524.5 34.3 512 97.1 478.3 151.1 426.4 207.3 359.3 250.7 315.3 313.1 330.8 246.7 360.8 186.2 396.3 128.1 432.7 71.7 481 12.7 538.3-27.9Z" />
    <path
      transform="scale(-1 1)"
      d="M514.3-382.9C520.6-301.5 517.9-215.4 505.3-137.9 415.9-51.6 371.5 55.7 328.3 162.1 345 59.8 352.9-46.2 383.3-142.9 408.6-230.5 452.9-310.3 514.3-382.9ZM538.3-27.9C524.5 34.3 512 97.1 478.3 151.1 426.4 207.3 359.3 250.7 315.3 313.1 330.8 246.7 360.8 186.2 396.3 128.1 432.7 71.7 481 12.7 538.3-27.9Z"
    />
  </svg>
);
