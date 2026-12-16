// Runs after every deferred script, so GSAP is ready when it exists.
document.addEventListener("DOMContentLoaded", () => {
  document
    .querySelectorAll("[data-home-slideshow]")
    .forEach(initialiseSlideshow);
});

function initialiseSlideshow(gallery) {
  const slides = [...gallery.querySelectorAll("[data-home-slide]")];
  const frame = gallery.querySelector("[data-slide-frame]");
  const controls = gallery.querySelector("[data-slide-controls]");
  const segmentBar = gallery.querySelector("[data-slide-segments]");
  const toggle = gallery.querySelector("[data-slide-toggle]");
  const previous = gallery.querySelector("[data-slide-prev]");
  const next = gallery.querySelector("[data-slide-next]");
  const current = gallery.querySelector("[data-slide-current]");
  const segments = [...gallery.querySelectorAll("[data-slide-dot]")];

  if (slides.length < 2 || !frame || !controls || !toggle) return;

  const gsap = window.gsap;
  const reducedMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)",
  );
  const SLIDE_SECONDS = 6;

  let currentIndex = 0;
  let paused = reducedMotion.matches;
  let pointerInside = false;
  let keyboardFocusInside = false;
  let progress = null;
  let transition = null;
  let fallbackTimer = null;

  gallery.classList.add("is-enhanced");
  controls.hidden = false;
  if (segmentBar) segmentBar.hidden = false;

  slides.forEach((slide, index) => {
    setSlideState(slide, index === 0);
    if (gsap) gsap.set(slide, { autoAlpha: index === 0 ? 1 : 0 });
  });

  function setSlideState(slide, active) {
    slide.classList.toggle("is-active", active);
    slide.toggleAttribute("inert", !active);
    slide.setAttribute("aria-hidden", String(!active));
  }

  function fillFor(index) {
    return segments[index]?.querySelector(".home-slide-segment-fill");
  }

  function videoIsPlaying() {
    const video = slides[currentIndex].querySelector("video");
    return Boolean(video && !video.paused && !video.ended);
  }

  function isHeld() {
    return (
      paused ||
      pointerInside ||
      keyboardFocusInside ||
      document.hidden ||
      videoIsPlaying()
    );
  }

  function startProgress() {
    progress?.kill();
    clearTimeout(fallbackTimer);

    segments.forEach((segment, index) => {
      const fill = fillFor(index);
      if (!fill) return;
      const value = index < currentIndex ? 1 : 0;
      if (gsap) gsap.set(fill, { scaleX: value });
      else fill.style.transform = `scaleX(${value})`;
    });

    if (!gsap) {
      if (!isHeld()) {
        fallbackTimer = setTimeout(
          () => goTo(currentIndex + 1, 1),
          SLIDE_SECONDS * 1000,
        );
      }
      return;
    }

    progress = gsap.fromTo(
      fillFor(currentIndex),
      { scaleX: 0 },
      {
        scaleX: 1,
        duration: SLIDE_SECONDS,
        ease: "none",
        paused: true,
        onComplete: () => goTo(currentIndex + 1, 1),
      },
    );

    syncPlayback();
  }

  function syncPlayback() {
    if (!gsap) {
      clearTimeout(fallbackTimer);
      if (!isHeld()) {
        fallbackTimer = setTimeout(
          () => goTo(currentIndex + 1, 1),
          SLIDE_SECONDS * 1000,
        );
      }
      return;
    }

    if (!progress) return;
    if (isHeld()) progress.pause();
    else progress.play();
  }

  function updateIndicators() {
    if (current) {
      current.textContent = String(currentIndex + 1).padStart(2, "0");
    }

    segments.forEach((segment, index) => {
      if (index === currentIndex) segment.setAttribute("aria-current", "true");
      else segment.removeAttribute("aria-current");
    });
  }

  function animateChange(from, to, direction) {
    transition?.progress(1);

    if (!gsap) return;

    if (reducedMotion.matches) {
      gsap.set(from, { autoAlpha: 0 });
      gsap.set(to, { autoAlpha: 1 });
      return;
    }

    const media = to.querySelector(".home-slide-image, video");
    const caption = to.querySelectorAll(".home-slide-caption > *");
    const clipStart =
      direction > 0 ? "inset(0% 0% 0% 100%)" : "inset(0% 100% 0% 0%)";

    transition = gsap
      .timeline({ defaults: { ease: "expo.inOut" } })
      .set(from, { zIndex: 1 })
      .set(to, { autoAlpha: 1, zIndex: 2, clipPath: clipStart })
      .to(to, { clipPath: "inset(0% 0% 0% 0%)", duration: 0.95 }, 0)
      .to(from, { xPercent: direction > 0 ? -10 : 10, duration: 0.95 }, 0)
      .fromTo(
        media,
        { scale: 1.1 },
        { scale: 1, duration: 1.5, ease: "power3.out" },
        0,
      )
      .fromTo(
        caption,
        { y: 18, autoAlpha: 0 },
        {
          y: 0,
          autoAlpha: 1,
          duration: 0.6,
          stagger: 0.07,
          ease: "power3.out",
        },
        0.5,
      )
      .set(from, { autoAlpha: 0, xPercent: 0, zIndex: "auto" }, 0.95)
      .set(to, { clearProps: "clipPath,zIndex" });
  }

  function goTo(index, direction) {
    const nextIndex = (index + slides.length) % slides.length;
    if (nextIndex === currentIndex) return;

    const from = slides[currentIndex];
    const to = slides[nextIndex];

    from.querySelectorAll("video").forEach((video) => video.pause());

    currentIndex = nextIndex;
    setSlideState(from, false);
    setSlideState(to, true);
    updateIndicators();
    animateChange(from, to, direction);
    startProgress();
  }

  function updateToggle() {
    toggle.setAttribute(
      "aria-label",
      paused ? "Play slideshow" : "Pause slideshow",
    );
    toggle.classList.toggle("is-paused", paused);
  }

  toggle.addEventListener("click", () => {
    paused = !paused;
    updateToggle();
    syncPlayback();
  });

  previous?.addEventListener("click", () => goTo(currentIndex - 1, -1));
  next?.addEventListener("click", () => goTo(currentIndex + 1, 1));

  segments.forEach((segment) => {
    segment.addEventListener("click", () => {
      const target = Number(segment.dataset.slideDot);
      goTo(target, target >= currentIndex ? 1 : -1);
    });
  });

  gallery.addEventListener("keydown", (event) => {
    if (event.target instanceof HTMLVideoElement) return;
    if (event.key === "ArrowRight") goTo(currentIndex + 1, 1);
    if (event.key === "ArrowLeft") goTo(currentIndex - 1, -1);
  });

  frame.addEventListener("pointerenter", (event) => {
    if (event.pointerType !== "mouse") return;
    pointerInside = true;
    syncPlayback();
  });

  frame.addEventListener("pointerleave", () => {
    pointerInside = false;
    syncPlayback();
  });

  // Hold the slideshow while a keyboard user is inside it, not after a click.
  gallery.addEventListener("focusin", (event) => {
    keyboardFocusInside =
      event.target instanceof Element && event.target.matches(":focus-visible");
    syncPlayback();
  });

  gallery.addEventListener("focusout", (event) => {
    if (!gallery.contains(event.relatedTarget)) {
      keyboardFocusInside = false;
      syncPlayback();
    }
  });

  gallery.querySelectorAll("video").forEach((video) => {
    video.addEventListener("play", syncPlayback);
    video.addEventListener("pause", syncPlayback);
    video.addEventListener("ended", syncPlayback);
  });

  document.addEventListener("visibilitychange", syncPlayback);

  reducedMotion.addEventListener("change", (event) => {
    if (!event.matches) return;
    paused = true;
    updateToggle();
    syncPlayback();
  });

  let touchStart = null;

  frame.addEventListener(
    "touchstart",
    (event) => {
      if (event.touches.length !== 1 || event.target.tagName !== "IMG") {
        touchStart = null;
        return;
      }

      touchStart = {
        x: event.touches[0].clientX,
        y: event.touches[0].clientY,
      };
    },
    { passive: true },
  );

  frame.addEventListener(
    "touchend",
    (event) => {
      if (!touchStart || !event.changedTouches.length) return;

      const dx = event.changedTouches[0].clientX - touchStart.x;
      const dy = event.changedTouches[0].clientY - touchStart.y;
      touchStart = null;

      if (Math.abs(dx) >= 50 && Math.abs(dx) > Math.abs(dy)) {
        goTo(currentIndex + (dx < 0 ? 1 : -1), dx < 0 ? 1 : -1);
      }
    },
    { passive: true },
  );

  frame.addEventListener(
    "touchcancel",
    () => {
      touchStart = null;
    },
    { passive: true },
  );

  updateToggle();
  updateIndicators();
  startProgress();
}
