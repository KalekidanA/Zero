# Bugs

One line each: what you did / what you expected / what happened. Mark fixed with `[x]`.

- [x] Tapped any text field on iPhone / expected the page to stay put / Safari zoomed in because inputs were 14px (<16px). Fixed (phase 6): inputs are 16px.
- [x] New profile with "Start empty" / expected a "get started" prompt / Today showed spendable −$1,500.00 in red ("short of your buffer") before any account existed. Fixed (phase 6): Today shows a setup card until an account exists.
- [x] Today on a 320–375px phone / expected tidy action buttons / "+ Transaction" wrapped onto two lines. Fixed (phase 6).
- [x] Debt → Payoff strategy on a phone / expected readable comparison / three 90px columns wrapped every word. Fixed (phase 6): stacks on narrow screens.
- [x] Added to iPhone Home Screen / expected the Zero icon / iOS ignores SVG apple-touch-icons, so it showed a page screenshot. Fixed (phase 6): PNG icons 180/192/512 + maskable.
- [x] A render error in any tab / expected a message / whole app went blank. Fixed (phase 6): error boundary per tab and at the root (no reporting; nothing leaves the device).
- [x] Opened the header menu / expected a tap outside to close it / it stayed open. Fixed (phase 6).
- [x] Switched tabs after scrolling / expected the new tab at the top / it opened mid-page. Fixed (phase 6).
