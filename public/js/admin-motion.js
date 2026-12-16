// Admin motion.
// GSAP: dashboard entrance and number count-up.
// Motion: sidebar marker and button feedback.
(() => {
  clearTimeout(window.__motionFallback);

  const { gsap, Motion } = window;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)");
  const revealItems = [...document.querySelectorAll("[data-admin-reveal]")];

  function showAll() {
    revealItems.forEach((item) => {
      item.style.visibility = "visible";
      item.style.opacity = "1";
    });
  }

  function run(name, task, fallback) {
    try {
      task();
    } catch (error) {
      fallback?.();
      console.warn(`Admin motion: ${name} skipped.`, error);
    }
  }

  const money = new Intl.NumberFormat("en-ZA", {
    style: "currency",
    currency: "ZAR",
  });

  /* ---------- Dashboard (GSAP) ---------- */

  function dashboard() {
    if (document.body.dataset.adminPage !== "dashboard") return;

    if (!gsap || reducedMotion.matches) {
      showAll();
      return;
    }

    gsap.fromTo(
      revealItems,
      { autoAlpha: 0, y: 14 },
      {
        autoAlpha: 1,
        y: 0,
        duration: 0.5,
        ease: "power3.out",
        stagger: { each: 0.035, from: "start" },
        clearProps: "transform",
      },
    );

    document.querySelectorAll("[data-count]").forEach((element) => {
      const target = Number(element.dataset.count);
      if (!Number.isFinite(target) || target === 0) return;

      const counter = { value: 0 };
      element.textContent = "0";

      gsap.to(counter, {
        value: target,
        duration: 0.9,
        delay: 0.15,
        ease: "power2.out",
        onUpdate: () => {
          element.textContent = String(Math.round(counter.value));
        },
      });
    });

    document.querySelectorAll("[data-count-money]").forEach((element) => {
      const cents = Number(element.dataset.countMoney);
      if (!Number.isFinite(cents) || cents === 0) return;

      const finalText = element.textContent.trim();
      const counter = { value: 0 };
      element.textContent = money.format(0);

      gsap.to(counter, {
        value: cents,
        duration: 1.1,
        delay: 0.15,
        ease: "power2.out",
        onUpdate: () => {
          element.textContent = money.format(Math.round(counter.value) / 100);
        },
        // Finish on the server's own formatting.
        onComplete: () => {
          element.textContent = finalText;
        },
      });
    });
  }

  /* ---------- Sidebar marker (Motion) ---------- */

  function sidebarMarker() {
    if (!Motion || reducedMotion.matches || !finePointer.matches) return;

    const nav = document.getElementById("adminNavigation");
    if (!nav) return;

    const { animate } = Motion;
    const links = [...nav.querySelectorAll(".admin-nav-link")];
    const active = nav.querySelector(".admin-nav-link.active");
    const marker = document.createElement("span");
    const spring = { type: "spring", stiffness: 520, damping: 38 };

    marker.className = "admin-nav-indicator";
    marker.setAttribute("aria-hidden", "true");
    nav.prepend(marker);

    function moveTo(link, instant) {
      if (!link || !link.offsetParent) return;

      const y = link.offsetTop;
      const height = link.offsetHeight;
      marker.style.height = `${height}px`;

      animate(
        marker,
        { y, opacity: 1 },
        instant ? { duration: 0 } : spring,
      );
    }

    function rest() {
      if (active) moveTo(active);
      else animate(marker, { opacity: 0 }, { duration: 0.2 });
    }

    if (active) moveTo(active, true);

    links.forEach((link) => {
      link.addEventListener("pointerenter", () => moveTo(link));
      link.addEventListener("focus", () => moveTo(link));
    });

    nav.addEventListener("pointerleave", rest);
    nav.addEventListener("focusout", (event) => {
      if (!nav.contains(event.relatedTarget)) rest();
    });
  }

  /* ---------- Buttons (Motion) ---------- */

  function buttons() {
    if (!Motion || reducedMotion.matches) return;

    const { animate, press } = Motion;
    const squeeze = { type: "spring", stiffness: 700, damping: 34 };

    // Cards are entered by GSAP, so Motion only touches the buttons.
    press(".admin-main .btn, .admin-header .btn", (element) => {
      animate(element, { scale: 0.97 }, squeeze);
      return () => animate(element, { scale: 1 }, squeeze);
    });
  }

  if (!gsap && !Motion) {
    document.documentElement.classList.remove("js");
    return;
  }

  run("dashboard", dashboard, showAll);
  run("sidebar marker", sidebarMarker);
  run("buttons", buttons);
})();
