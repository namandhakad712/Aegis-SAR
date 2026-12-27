# AEGIS-SAR v8 — z-ai vision QA verdicts (verbatim)

## 1440px — curtain mid-drag (download/v8_1440_curtain80.png)
VERDICT: FAIL (verbatim):
```
FAIL

Visible defects:

1. **Header title clipped/overlapped by chip** — Top banner text "AFTER · T5 2026-1..." is truncated and runs underneath the "ALL" pill button (top-left of map area). The label is cut off mid-date.

2. **Subtitle overlapped by layer controls panel** — "Nyoma airfield civil upgrade works (Leh district, Ladakh)" is half-obscured by the floating layer panel (OPTICAL S2 / RADAR 10m / X-RAY / BASEMAP), and both sit awkwardly over the map imagery with mismatched background panels.

3. **Slider control clipped by panel edge** — The orange slider inside the layer panel extends to the panel's right edge and appears cut off / touching the boundary with no padding.

4. **Attribution bar overlapping curtain divider** — "Imagery: Esri, Maxar..." + info button overlaps the vertical orange curtain divider line at ~1213px; text crosses the split boundary.

5. **Bottom-left panel clipped** — Sidebar legend ("HIGH / MEDIUM / LOW") is cut off at the viewport bottom edge; the following item ("REJECTED") is half-visible/clipped.

6. **Timeline thumbnails T4 label clipped** — The "T4 2026-11-24" caption appears partially cut at the bottom of the timeline strip; timeline row sits flush against viewport edge.

7. **Curtain handle misaligned** — The orange handle capsule (~1212px, y≈212) floats above the divider line detached from the "<>" grip handle lower down (y≈369); two separate handle elements on one divider looks broken.

Verdict: FAIL — multiple overlap/clipping defects, primarily the top-bar truncation and layer-panel collisions.
```

## 375px — boot map (download/v8_375_map.png)
```
(375 audit unfinished — rerun queued)
```

## Mechanical gates: 7/7 GREEN at 1440/1280/375, 0 failures (v6cache/qa_gates_v8.json)

## Doctrine decision
Mechanical gates pass but the VLM flagged overlap/clipping defects (curtain
grip split from range thumb, layer-panel collisions, clipped legend/attrib).
Per master-prompt rule ("fix ANY defect the VLM flags before shipping")
gh-pages was NOT updated — live site still serves the v7-era build.
Queued fixes: (a) unify grip visuals with range thumb, (b) layer panel below
tag rows, (c) legend bottom padding, (d) attribution z-order.
