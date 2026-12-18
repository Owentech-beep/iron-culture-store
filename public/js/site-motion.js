// Storefront motion.
// GSAP: hero entrance and the hero's scroll moment.
// Motion: hover and press feedback, and the CULTURE word in the footer.
// The two libraries never animate the same element.
(() => {
  clearTimeout(window.__motionFallback);

  const root = document.documentElement;
  const { gsap, ScrollTrigger, SplitText, Motion } = window;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)");

  function reveal(elements) {
    elements.forEach((element) => {
      if (!element) return;
      element.style.visibility = "visible";
      element.style.opacity = "1";
    });
  }

  function run(name, task, fallback) {
    try {
      task();
    } catch (error) {
      fallback?.();
      console.warn(`Motion: ${name} skipped.`, error);
    }
  }

  /* ---------- Hero (GSAP) ---------- */

  function heroEntrance() {
    const hero = document.querySelector("[data-hero]");
    if (!hero) return;

    const title = hero.querySelector("[data-hero-title]");
    const items = [...hero.querySelectorAll("[data-hero-item]")];
    const mediaFrame = hero.querySelector("[data-hero-media]");
    const media = mediaFrame?.querySelector("img");
    const shade = hero.querySelector("[data-hero-shade]");

    if (!gsap || reducedMotion.matches) {
      reveal([title, ...items]);
      return;
    }

    if (ScrollTrigger) gsap.registerPlugin(ScrollTrigger);
    if (SplitText) gsap.registerPlugin(SplitText);

    const timeline = gsap.timeline({ defaults: { ease: "expo.out" } });

    if (media) {
      timeline.fromTo(
        media,
        { scale: 1.14 },
        { scale: 1, duration: 2.4, ease: "power2.out" },
        0,
      );
    }

    if (title && SplitText) {
      const split = SplitText.create(title, {
        type: "lines",
        mask: "lines",
        linesClass: "hero-line",
      });

      timeline
        .set(title, { autoAlpha: 1 }, 0)
        .from(
          split.lines,
          { yPercent: 115, duration: 1.15, stagger: 0.1 },
          0.15,
        );
    } else if (title) {
      timeline.fromTo(
        title,
        { autoAlpha: 0, y: 24 },
        { autoAlpha: 1, y: 0, duration: 0.9 },
        0.15,
      );
    }

    timeline.fromTo(
      items,
      { autoAlpha: 0, y: 18 },
      { autoAlpha: 1, y: 0, duration: 0.9, stagger: 0.09 },
      0.5,
    );

    // The one scroll moment: the photograph sinks and darkens as the hero
    // leaves. Text never moves with the scroll.
    if (ScrollTrigger && mediaFrame) {
      gsap.to(mediaFrame, {
        yPercent: 16,
        ease: "none",
        scrollTrigger: {
          trigger: hero,
          start: "top top",
          end: "bottom top",
          scrub: true,
        },
      });

      if (shade) {
        gsap.to(shade, {
          opacity: 0.75,
          ease: "none",
          scrollTrigger: {
            trigger: hero,
            start: "top top",
            end: "bottom top",
            scrub: true,
          },
        });
      }
    }
  }

  /* ---------- Hover and press layer (Motion) ---------- */

  function interactionLayer() {
    if (!Motion || reducedMotion.matches) return;

    const { animate, hover, press } = Motion;
    const lift = { type: "spring", stiffness: 420, damping: 32 };
    const squeeze = { type: "spring", stiffness: 700, damping: 34 };
    const zoom = { duration: 0.55, ease: [0.22, 1, 0.36, 1] };

    const buttons =
      ".btn-brand, .btn-outline-brand, .home-slide-button, .header-search button";

    press(buttons, (element) => {
      animate(element, { scale: 0.96 }, squeeze);
      return () => animate(element, { scale: 1 }, squeeze);
    });

    if (!finePointer.matches) return;

    hover(".btn-brand, .btn-outline-brand", (element) => {
      animate(element, { y: -2 }, lift);
      return () => animate(element, { y: 0 }, lift);
    });

    hover(".product-card", (card) => {
      const image = card.querySelector(".product-image-wrap img");

      animate(card, { y: -2 }, lift);
      if (image) animate(image, { scale: 1.04 }, zoom);

      return () => {
        animate(card, { y: 0 }, lift);
        if (image) animate(image, { scale: 1 }, zoom);
      };
    });

    hover(".brand-marquee-item", (card) => {
      const logo = card.querySelector("img");

      animate(card, { y: -2 }, lift);
      if (logo) animate(logo, { scale: 1.03 }, zoom);

      return () => {
        animate(card, { y: 0 }, lift);
        if (logo) animate(logo, { scale: 1 }, zoom);
      };
    });

    hover(".home-category-link", (link) => {
      const arrow = link.querySelector(".home-category-arrow");
      if (!arrow) return;

      animate(arrow, { x: 6 }, lift);
      return () => animate(arrow, { x: 0 }, lift);
    });

    hover(".section-link", (link) => {
      const arrow = link.querySelector("[aria-hidden='true']");
      if (!arrow) return;

      animate(arrow, { x: 4 }, lift);
      return () => animate(arrow, { x: 0 }, lift);
    });
  }

  /* ---------- CULTURE footer word (Motion) ---------- */

  function footerWord() {
    const word = document.querySelector("[data-footer-word]");
    if (!word) return;

    const outline = word.querySelector(".is-outline");
    const fill = word.querySelector(".is-fill");
    if (!outline || !fill) return;

    // Size the word so it runs edge to edge of the footer container.
    function fit() {
      const available = word.clientWidth;
      if (!available) return;

      word.style.fontSize = "100px";
      const natural = outline.scrollWidth;
      if (!natural) return;

      // The layers start 0.06em left of the edge to cancel the italic's
      // side bearing, so that offset is part of the width to fill.
      word.style.fontSize = `${available / (natural / 100 - 0.06)}px`;
    }

    fit();
    document.fonts?.ready.then(fit);

    if ("ResizeObserver" in window) {
      let lastWidth = word.clientWidth;

      new ResizeObserver(() => {
        if (word.clientWidth === lastWidth) return;
        lastWidth = word.clientWidth;
        fit();
      }).observe(word);
    }

    if (!Motion || reducedMotion.matches) return;

    const { animate, inView, scroll, hover, stagger } = Motion;
    const outlineLetters = [...outline.children];
    const fillLetters = [...fill.children];
    const rise = {
      type: "spring",
      visualDuration: 0.9,
      bounce: 0.18,
      delay: stagger(0.06),
    };

    word.classList.add("is-animated");

    inView(
      word,
      () => {
        animate(outlineLetters, { y: ["110%", "0%"] }, rise);
        animate(fillLetters, { y: ["110%", "0%"] }, rise);

        // A short page cannot scroll the word through the viewport,
        // so fill it in once it has risen.
        const scrollRoom =
          document.documentElement.scrollHeight - window.innerHeight;

        if (scrollRoom < word.offsetHeight) {
          animate(
            fill,
            { clipPath: "inset(0% 0% 0% 0%)" },
            { duration: 1.2, delay: 0.5, ease: [0.65, 0, 0.35, 1] },
          );
        }
      },
      { amount: 0.35 },
    );

    // Red fills the outline from left to right as the footer comes up.
    scroll(
      animate(
        fill,
        { clipPath: ["inset(0% 100% 0% 0%)", "inset(0% 0% 0% 0%)"] },
        { ease: "linear" },
      ),
      { target: word, offset: ["start end", "end end"] },
    );

    if (!finePointer.matches) return;

    const nudge = { type: "spring", stiffness: 500, damping: 18 };

    [fillLetters, outlineLetters].forEach((letters) => {
      letters.forEach((letter, index) => {
        hover(letter, () => {
          const pair = [fillLetters[index], outlineLetters[index]];
          animate(pair, { y: "-8%" }, nudge);
          return () => animate(pair, { y: "0%" }, nudge);
        });
      });
    });
  }

  if (!gsap && !Motion) {
    root.classList.remove("js");
    return;
  }

  run("hero", heroEntrance, () =>
    reveal([...document.querySelectorAll("[data-hero-title], [data-hero-item]")]),
  );
  run("interaction layer", interactionLayer);
  run("footer word", footerWord);
})();
