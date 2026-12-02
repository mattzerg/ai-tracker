// Global header search input & keyboard shortcuts (/ and Cmd/Ctrl+K).
// Uses window.location.assign instead of <form> submission so navigation stays
// 100% compatible with the proxied `form-action 'none'` CSP sandbox.

function isEditableElement(el: Element | null): boolean {
  if (!el) return false;
  const tag = el.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  return (el as HTMLElement).isContentEditable === true;
}

export function initHeaderSearch(): void {
  const input = document.getElementById("global-search") as HTMLInputElement | null;
  const trigger = document.getElementById("global-search-go") as HTMLAnchorElement | null;
  const siteBase = document.documentElement.dataset.siteBase ?? "";

  function navigateToSearch(raw: string): void {
    const q = raw.trim();
    const target = q
      ? `${siteBase}/search?q=${encodeURIComponent(q)}`
      : `${siteBase}/search`;
    window.location.assign(target);
  }

  if (input) {
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        navigateToSearch(input.value);
      } else if (e.key === "Escape") {
        input.blur();
      }
    });
  }

  if (trigger && input) {
    trigger.addEventListener("click", (e) => {
      if (input.value.trim()) {
        e.preventDefault();
        navigateToSearch(input.value);
      }
    });
  }

  document.addEventListener("keydown", (e) => {
    const isCmdK = (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k";
    const isSlash = e.key === "/" && !e.metaKey && !e.ctrlKey && !e.altKey;
    if (!isCmdK && !isSlash) return;
    if (isSlash && isEditableElement(document.activeElement)) return;

    const pageSearch = document.getElementById("q") as HTMLInputElement | null;
    const target = pageSearch ?? input;
    if (!target) return;

    e.preventDefault();
    target.focus();
    target.select();
  });
}
