You are a senior motion designer (Iman Gadzhi-style YouTube explainers). Write the most impressive, premium motion-graphics overlay you can for a 45.35-second talking-head clip. Russian-language video about DigiCash eCash (1990s digital cash).

## How your code is used
Your HTML is rendered frame by frame with Playwright at 1920x1080 CSS px with a TRANSPARENT background and alpha-composited over the speaker's 4K footage. The speaker is a man sitting slightly RIGHT of centre for the whole clip (the camera is punched in 1.12x and shifted so he sits on the right). All graphics must live on the LEFT ~1100 px of the frame; never cover the right 760 px (his face). Over the left side use the dark panel `#pl` (fade its opacity to 1 at the start) so text stays readable.

Frames are captured by calling `window.seek(t)` (seconds) for each frame at 30 fps. Therefore:
- ALL animation must be on ONE paused GSAP timeline `tl` (already created as `const tl=gsap.timeline({paused:true})`). No CSS animations/transitions, no requestAnimationFrame, no setTimeout, no Math.random (use deterministic pseudo-random if needed), no video, no canvas that is not driven by the timeline (canvas is OK if redrawn inside an onUpdate driven by tl).
- No network: no external URLs, fonts, images or CDNs. Only inline SVG/CSS/HTML. GSAP 3.12.5 core is loaded (no plugins: no MorphSVG, no DrawSVG, no SplitText; animate strokeDashoffset manually for line drawing).
- End your script with exactly: `tl.to({}, {duration:.01}, 45.3); window.tl=tl; window.seek=t=>{tl.seek(t,false);return 1};`
- No sound.

## Already in the page (do not repeat)
`<head>` with Montserrat 600-900 and this CSS: `:root{--g:#0a0c11;--gold:#e8b04b;--red:#e5484d;--ink:#f5f5f5;--mut:rgba(245,245,245,.55)}` body 1920x1080 transparent, font Montserrat, color var(--ink). Classes: `.abs{position:absolute}`; `#pl` left dark gradient panel with dot grid (markup below, include it as given); `.h` = weight 900 uppercase tight; `.w{display:inline-block;opacity:0}`; `.plq` highlight plaque: `<span class="plq gold"><span class="bx"></span><span class="t">TEXT</span></span>` (also `red`); `.src` = 28px muted source line, opacity 0.
Helpers defined: `w(el,t)` blur-in an element at time t; `plq(el,t)` blur-in a plaque and wipe its box; `out(selOrArray,t)` blur-out; `$`, `$$` (querySelector / querySelectorAll as array); `IN` tween preset.
Panel markup to include first: `<div id="pl" class="panel"><div class="fill"></div><div class="dots"></div></div>`

## Style rules
Palette only: ground #0a0c11, gold #e8b04b, red #e5484d, white #f5f5f5, card #141821 with border #2a2f3b. Montserrat 800/900 caps for headlines. Minimum text size 28 px. Premium, classy, cinematic; glow allowed but tasteful. Visual change every 2-4 seconds, in sync with the words (timings below are word start times in seconds). Every number shown must be exactly what is spoken. Russian text on screen. One source line at the end: `Источник: Wikipedia, «Ecash»` (class src) when the 5000/300 numbers appear.

## What to show (storyboard from the editor, you may make it richer)
1. Bank account → a wallet program on an old 1990s computer screen (draw it in SVG/CSS).
2. «10 долларов» withdrawn turns into a scatter of digital coins on that computer.
3. The bank stamps each coin THROUGH AN ENVELOPE (blind signature): it signs without seeing the coin's serial number. Show the serial hidden, the stamp landing, envelope opening to reveal a signed coin.
4. Nobody can trace which coin you spend.
5. Flow: coin → online shop → bank → ordinary dollars (animated path).
6. «Продавец не видел ни твоей карты, ни твоего имени»: above the shop an empty form (card / name / data fields blank or crossed out).
7. Finale: «к 1998 году» — «почти 5 000 пользователей» and «300 магазинов» counters appear one after another.

## Transcript with word start times (s)
Устроено@0.00 это@0.76 было@0.90 так.@1.08 Ты@1.72 открывал@1.80 счёт@2.26 в@2.50 банке,@2.66 ставил@3.28 на@3.68 компьютер@3.82 программу@4.20 кошелёк.@4.68
Снимая@5.74 деньги@6.18 со@6.46 счёта,@6.74 например,@7.46 10@8.06 долларов,@8.30 эти@8.90 деньги@9.08 превращались@9.38 в@9.96 цифровые@10.08 монеты@10.46 прямо@10.94 на@11.36 твоём@11.58 компьютере.@11.82
Каждую@13.08 монету@13.50 банк@13.90 заверял@14.26 своей@14.62 подписью.@15.00 Но@16.18 так@16.36 хитро,@16.56 что@17.68 не@17.78 видел@17.94 её@18.20 номера@18.62 и@19.12 откуда@19.36 она@19.68 пришла.@19.82
Поэтому@20.76 никто@21.12 не@21.40 мог@21.62 отследить,@21.74 что@22.78 ты@23.22 именно@23.44 на@23.84 эту@24.18 монету@24.40 покупаешь.@24.78
Ты@25.38 платил@26.02 этими@26.52 монетами@26.94 в@27.50 интернет-магазине,@27.68 а@28.78 магазин@28.82 сдавал@29.38 эти@29.82 монеты@30.06 обратно@30.48 в@31.00 банк@31.10 и@31.50 получал@31.64 обычные@32.14 доллары.@32.70
Продавец@33.60 не@34.06 видел@34.22 ни@34.42 твоей@34.60 карты,@34.86 ни@35.42 твоего@35.46 имени,@35.82 никаких@36.28 личных@36.48 данных.@36.96
И@38.04 к@38.16 1998@38.24 году@38.90 у@40.02 E-Cash@40.16 было@40.78 почти@41.48 5000@41.80 пользователей@42.34 и@43.30 300@43.48 магазинов@43.78 мерчантов.@44.28

## Output format
Return ONLY two fenced code blocks and nothing else:
```html
(the body markup: panel + all your elements + any <style> you need; NO <html>, <head>, <body> or <script> tags)
```
```js
(the timeline code that uses tl, w, plq, out, $, $$, IN; NO <script> tags; ending with the exact line given above)
```
