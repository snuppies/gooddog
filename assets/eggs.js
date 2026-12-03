// Little secrets. Shh.
(function () {
  "use strict";
  try { console.log("%cwoof. if you're reading this, you're being a good dog. keep digging.", "font: 600 14px monospace; color: #F6C445"); } catch (e) {}
  const reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;

  const css = document.createElement("style");
  css.textContent = `
  .egg-tip { position: relative; display: inline-block; }
  .egg-tip::after { content: attr(data-tip); position: absolute; left: 50%; top: 100%; transform: translate(-50%, -4px); opacity: 0; pointer-events: none;
    background: var(--bg, #0B1F3B); color: var(--mark, #F6C445); border: 1px solid var(--line, #2F5F8F); border-radius: 9px; padding: 6px 10px; font: 600 13px Inter, system-ui, sans-serif;
    white-space: nowrap; transition: opacity .15s, transform .15s; z-index: 5; }
  .egg-tip.show::after { opacity: 1; transform: translate(-50%, 2px); }
  @keyframes egg-wag { 0%,100% { transform: rotate(0) } 20% { transform: rotate(-6deg) } 40% { transform: rotate(5deg) } 60% { transform: rotate(-4deg) } 80% { transform: rotate(3deg) } }
  .egg-wag { animation: egg-wag .7s ease-in-out 2; transform-origin: 30% 70%; }
  @keyframes egg-float { from { transform: translate(-50%, 0); opacity: 1 } to { transform: translate(-50%, -70px); opacity: 0 } }
  .egg-pop { position: absolute; left: 25%; top: 30%; font: 700 18px "Fredoka", "Inter", sans-serif; color: var(--mark, #F6C445); pointer-events: none; white-space: nowrap;
    animation: egg-float 1.6s ease-out forwards; z-index: 6; }
  @keyframes egg-fall { to { transform: translateY(110vh) rotate(var(--rot)); } }
  .egg-paw { position: fixed; top: -40px; font-size: 26px; pointer-events: none; z-index: 100; animation: egg-fall var(--dur) linear forwards; }
  @media (prefers-reduced-motion: reduce) { .egg-wag, .egg-pop, .egg-paw { animation-duration: .01s; } }`;
  document.head.append(css);

  // 1 + 2: home page logo. Hover says what CC means; five pats make it wag.
  const logo = document.querySelector(".hero-logo");
  if (logo) {
    const pic = logo.closest("picture") || logo;
    const wrap = document.createElement("span");
    wrap.className = "egg-tip"; wrap.dataset.tip = "the CC stands for Crash Course (in Dogology)";
    pic.replaceWith(wrap); wrap.append(pic);
    let pats = 0, timer = 0, tipT = 0;
    // Rare: about 1 in 10 hovers (or taps) shows the secret, for a few seconds.
    const maybeTip = () => {
      if (wrap.classList.contains("show") || Math.random() >= 0.1) return;
      wrap.classList.add("show"); clearTimeout(tipT);
      tipT = setTimeout(() => wrap.classList.remove("show"), 3000);
    };
    logo.addEventListener("mouseenter", maybeTip);
    logo.addEventListener("touchstart", maybeTip, { passive: true });
    logo.style.cursor = "pointer";
    logo.addEventListener("click", () => {
      clearTimeout(timer);
      timer = setTimeout(() => { pats = 0; }, 1500);
      if (++pats < 5) return;
      pats = 0;
      logo.classList.remove("egg-wag"); void logo.offsetWidth; logo.classList.add("egg-wag");
      const pop = document.createElement("span"); pop.className = "egg-pop"; pop.textContent = "good dog 🐾";
      wrap.append(pop); setTimeout(() => pop.remove(), 1700);
    });
  }

  // 7: Konami code rains paw prints.
  const CODE = ["ArrowUp", "ArrowUp", "ArrowDown", "ArrowDown", "ArrowLeft", "ArrowRight", "ArrowLeft", "ArrowRight", "b", "a"];
  let at = 0;
  document.addEventListener("keydown", (ev) => {
    const k = ev.key.length === 1 ? ev.key.toLowerCase() : ev.key;
    at = k === CODE[at] ? at + 1 : (k === CODE[0] ? 1 : 0);
    if (at < CODE.length) return;
    at = 0;
    const count = reduce ? 0 : 40;
    for (let i = 0; i < count; i++) {
      const p = document.createElement("span"); p.className = "egg-paw"; p.textContent = "🐾";
      p.style.left = Math.random() * 100 + "vw";
      p.style.setProperty("--dur", 2 + Math.random() * 2.5 + "s");
      p.style.setProperty("--rot", (Math.random() * 360 - 180) + "deg");
      p.style.animationDelay = Math.random() * 2 + "s";
      document.body.append(p);
      setTimeout(() => p.remove(), 7000);
    }
  });
})();
