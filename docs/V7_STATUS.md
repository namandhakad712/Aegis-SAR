# AEGIS-SAR v7 — Interim Status (handoff)

## DONE (verified mechanically)
- Watchlist v7: 17 AOIs (14 strategic + 1 CIVIL-VALIDATION + 2 NC), all
  Nominatim-provenanced; demchok honestly dropped (geocode out of band).
  nc_thar_dunes supersede re-applied (byte-identical sha256 to thar_agri).
- Staging batch-3: 7 new corridors (darbuk_shyok, chushul_pangong,
  walong_kibithu, nathu_la, mana_pass, great_nicobar) staged at native 10 m
  (S1 RTC x3 epochs + S2 + WorldCover + GLO-30).
- Physics v2 over 17 AOIs: both NCs = 0 survivors. 56 candidates.
- Courtroom (prosecutor+skeptic): 5/33 verified = 2 STRATEGIC (nyoma f0025,
  zojila f0010) + 3 CIVIL (navi x3). The skeptic honestly killed all 7 new
  corridors' candidates (chushul/nathu_la seasonal snowpack; darbuk
  pre-existing point targets). Verdict quotes in data/real/v6/vision/.
- Evidence v7: annotated chips (polygon+scalebar+north+date), matched-stretch
  T1, transparent cyan/amber Δ drapes, exact [W,S,E,N] bounds, VOID pixel
  gates (96x96 downsample, std>10, <85% black) — the black-box bug class is
  now caught at build time (navi voided optical chips are excluded from feed).
- Feed v7: manifest w/ tier+epochs+drapes; telemetry partition sums EXACTLY
  to scanned (1,901,000,000 m2). Copy deduped (no "works works").
- Console v7: fixed 56px TopCommandBar, bottom tabs <900px, 2D/TERRAIN/GLOBE
  toggle, India boot [80.5,25.5] z4.2, Target Navigator rail, live
  Before/After curtain, sensor pills + opacity + real-epoch bar, Lightbox
  (zoom/pan/side-by-side/Esc), fixed hierarchical treemap (TOTAL header,
  100% partition, verified callout), tsc clean, vitest 13/13.
- QA gates v7 (scripts/v6/v7_qa_gates.mjs): GATE1 overlap 0, GATE2 pixel
  audit 0 bad chips, GATE3 India framing + toggles PASS, GATE5 lightbox PASS,
  console 0 errors, screenshots 1440+375 all views in download/v7_*.png.

## NOT DONE (2 gate failures block deploy — by design)
- GATE4-curtain drag fails INSIDE the automated gate at both viewports,
  although the same mouse path succeeds in manual runs (50->85). Hit-test
  isolated the two causes:
  1. 375px: SPAN.badge (tnav bottom-sheet) sits ON the curtain grip —
     the App.tsx `setNavOpen(false)` collapse fix helps but the gate's
     dispatchEvent('click') path still leaves the sheet mounted at drag time.
  2. 1440px: pointermove from page.mouse reaches elementFromPoint=svg grip
     (inDiv=true) yet pos stays 50 — nondeterministic; suspect React 19
     synthetic-event delivery vs document-level listeners ordering.
  NEXT: (a) render the mobile tnav sheet BELOW map HUD (z-index) or collapse
  via React state in the gate; (b) swap beginDrag to native
  el.addEventListener('pointerdown') with capture:true, or drive the gate
  via page.mouse with the divider given an explicit wide grab handle.
- Per doctrine the console was NOT deployed to gh-pages; live site still
  runs v6 (c5c6b2c). main holds v7 source; CI not yet re-run.

---
# v8 ADDENDUM (2026-12-27)
- 6-epoch multi-season stacks staged for 17 AOIs (91/102 S2 cloud-masked
  median composites; 6 epochs honestly absent at >60% cloud even at ±35d).
- Physics v8 (anti-snow): event = latest vs summer-2025 anchor; G7 now
  earlyChangeZ<3 (change must be ABSENT at the early anchor). 52 survivors.
- Courtroom with multi-season framing: 14/29 verified = 7 STRATEGIC
  (nyoma f0001, darbuk f0010, chushul f0047, mana f0018+f0025, nathu_la
  f0007, vadhavan f0005) + 7 CIVIL (navi). NCs 0 alarms. 0 court-errors.
- Console v8: CSS-Grid docked workspace, NATIVE range-backed curtain
  (fill/keyboard deterministic), bottom filmstrip with PLAY + PIN A/B,
  tier filter tabs, Swarm&Audit view (worker matrix, proof cards, audit
  table), Lightbox epoch stepping.
- 7 mechanical gates GREEN at 1440/1280/375 (0 failures).
- z-ai vision flagged curtain-view overlap defects (FAIL verdict,
  docs/V8_QA_VERDICTS.md) -> gh-pages NOT deployed by doctrine; fixes queued.
