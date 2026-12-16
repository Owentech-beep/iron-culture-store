// One submit per form: stops double sends and shows the request is under way.
(() => {
  document.addEventListener("submit", (event) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement) || !form.hasAttribute("data-submit-once")) return;

    if (form.dataset.submitted === "true") {
      event.preventDefault();
      return;
    }

    form.dataset.submitted = "true";
    const button = form.querySelector('button[type="submit"]');
    if (!button) return;

    button.setAttribute("aria-busy", "true");
    if (button.dataset.pendingLabel) {
      button.dataset.label = button.textContent;
      button.textContent = button.dataset.pendingLabel;
    }
  });

  // Coming back via the back button restores the page from cache: unlock it.
  window.addEventListener("pageshow", (event) => {
    if (!event.persisted) return;
    document.querySelectorAll("form[data-submit-once]").forEach((form) => {
      delete form.dataset.submitted;
      const button = form.querySelector('button[aria-busy="true"]');
      if (!button) return;
      button.removeAttribute("aria-busy");
      if (button.dataset.label) button.textContent = button.dataset.label;
    });
  });
})();

(() => {
  const menu = document.getElementById("mobileMenu");
  const toggle = document.getElementById("mobileMenuToggle");

  if (!menu || !toggle || !window.bootstrap?.Offcanvas) return;

  menu.addEventListener("show.bs.offcanvas", () => {
    toggle.setAttribute("aria-expanded", "true");
  });

  menu.addEventListener("hidden.bs.offcanvas", () => {
    toggle.setAttribute("aria-expanded", "false");
  });

  // Close the drawer for normal navigation, including homepage anchors.
  menu.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) return;
    if (event.button !== 0) return;
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;

    const link = event.target.closest("a[href]");
    if (!link) return;

    window.bootstrap.Offcanvas.getInstance(menu)?.hide();
  });

  // Release the backdrop and scroll lock when switching to desktop width.
  const desktop = window.matchMedia("(min-width: 992px)");

  desktop.addEventListener("change", (event) => {
    if (event.matches) {
      window.bootstrap.Offcanvas.getInstance(menu)?.hide();
    }
  });
})();
