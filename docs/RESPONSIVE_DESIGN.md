# Responsive design review

The audit covered 320×568, 360×800, 375×812, 390×844, 414×896, 480×854, 600×960, 768×1024, 820×1180, 1024×768, 1280×800, 1366×768, 1440×900 and 1920×1080. Representative routes also ran at 667×375 landscape and the 920×650 intermediate size. The route inventory records wider and narrower checks separately from the representative matrix.

Admin chart and dashboard grids now constrain intrinsic widths. Chart viewports hold the previous SVG size inside the chart while the resize observer updates. The Doctor appointment table scrolls inside its keyboard-focusable region. Shared single-column stacks and fields cap their track at the available width. The patient retains its four-tab bottom navigation and safe-area spacing. The public layout, Plus Jakarta Sans and the approved logo remain in place.

Firefox viewports are emulated with same-origin frames. Physical-device safe-area values and touch ergonomics require device testing.
