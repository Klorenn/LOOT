"use client";

import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { setChest } from "@/lib/chest-hinge";

gsap.registerPlugin(ScrollTrigger);

/** Parte el texto en palabras (overflow:hidden) conservando los elementos anidados (acentos de color). */
function splitWords(el: Element) {
  const inners: HTMLElement[] = [];
  const walk = (src: Element, dst: Element) => {
    src.childNodes.forEach((n) => {
      if (n.nodeType === Node.ELEMENT_NODE) {
        const clone = (n as Element).cloneNode(false) as Element;
        dst.appendChild(clone);
        walk(n as Element, clone);
        return;
      }
      const text = n.textContent || "";
      for (const w of text.split(/(\s+)/).filter(Boolean)) {
        if (/^\s+$/.test(w)) {
          dst.appendChild(document.createTextNode(w));
          continue;
        }
        const outer = document.createElement("span");
        outer.style.display = "inline-block";
        outer.style.overflow = "hidden";
        outer.style.verticalAlign = "bottom";
        const inner = document.createElement("span");
        inner.style.display = "inline-block";
        inner.textContent = w;
        outer.appendChild(inner);
        dst.appendChild(outer);
        inners.push(inner);
      }
    });
  };
  const holder = el.cloneNode(false) as Element;
  walk(el, holder);
  el.replaceChildren(...Array.from(holder.childNodes));
  return inners;
}

/**
 * Motion is additive only. Never leave sections at opacity 0 waiting for scroll —
 * judges who scroll fast or screenshot mid-page must see content.
 */
export function initLandingMotion(root: HTMLElement) {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduced) return () => {};

  const ctx = gsap.context(() => {
    const h1 = root.querySelector("[data-reveal-h1]");
    if (h1) {
      gsap.from(splitWords(h1), {
        yPercent: 110,
        duration: 1,
        ease: "power4.out",
        stagger: 0.06,
        delay: 0.1,
      });
    }

    gsap.from(root.querySelectorAll("[data-hero-fade]"), {
      opacity: 0,
      y: 16,
      duration: 0.9,
      ease: "power3.out",
      stagger: 0.1,
      delay: 0.45,
    });

    gsap.from(root.querySelectorAll("[data-chest-wrap]"), {
      opacity: 0,
      y: 30,
      scale: 0.96,
      duration: 1.2,
      ease: "power3.out",
      delay: 0.3,
    });

    const hero = root.querySelector("[data-hero]");
    const chestSvg = root.querySelector<SVGSVGElement>(
      "svg[data-hero-chest], .hero svg.chest",
    );
    if (hero && chestSvg) {
      ScrollTrigger.create({
        trigger: hero,
        start: "top top",
        end: "+=120",
        scrub: true,
        onUpdate: (self) => {
          const t = self.progress;
          const eased = 1 - (1 - t) * (1 - t);
          setChest(chestSvg, 30 * eased);
        },
      });
      gsap
        .timeline({
          scrollTrigger: {
            trigger: hero,
            start: "top top",
            end: "bottom top",
            scrub: 0.2,
          },
        })
        .to(root.querySelectorAll("[data-chest-wrap]"), { y: 60, ease: "none" }, 0)
        .to(
          root.querySelectorAll("[data-hero-copy]"),
          { y: -60, opacity: 0.2, ease: "none" },
          0,
        );
    }

    // Soft lift only — content stays visible if the trigger never fires.
    gsap.utils
      .toArray<HTMLElement>(root.querySelectorAll("[data-fade]"))
      .forEach((e) => {
        gsap.from(e, {
          y: 12,
          duration: 0.5,
          ease: "power2.out",
          scrollTrigger: { trigger: e, start: "top 92%", once: true },
        });
      });

    const attack = root.querySelector("[data-attack]");
    const steps = root.querySelectorAll("[data-attack-step]");
    if (attack && steps.length) {
      gsap.from(steps, {
        y: 16,
        duration: 0.55,
        stagger: 0.12,
        ease: "power2.out",
        scrollTrigger: { trigger: attack, start: "top 80%", once: true },
      });
    }

    root.querySelectorAll<HTMLElement>("[data-count]").forEach((e) => {
      const target = Number(e.dataset.count || 0);
      const prefix = e.dataset.prefix || "";
      const suffix = e.dataset.suffix || "";
      const o = { v: 0 };
      gsap.to(o, {
        v: target,
        duration: 1.6,
        ease: "power2.out",
        scrollTrigger: { trigger: e, start: "top 90%", once: true },
        onUpdate: () => {
          e.textContent =
            prefix + Math.round(o.v).toLocaleString("en-US") + suffix;
        },
      });
    });

    const wm = root.querySelector("[data-wordmark]");
    const foot = root.querySelector("[data-footer]");
    if (wm && foot) {
      gsap.from(wm, {
        yPercent: 40,
        ease: "none",
        scrollTrigger: {
          trigger: foot,
          start: "top bottom",
          end: "bottom bottom",
          scrub: true,
        },
      });
    }
  }, root);

  return () => ctx.revert();
}
