#import "@preview/cetz:0.5.3"
#let hatch = tiling(size: (5pt, 5pt), line(start: (0pt, 5pt), end: (5pt, 0pt), stroke: 0.5pt))
#cetz.canvas(length: 1.2cm, {
  import cetz.draw: *
  rect((-0.3, -0.6), (0, 0.6), fill: hatch, stroke: none)
  line((0, -0.6), (0, 0.6), stroke: 1.2pt)
  rect((0, -0.1), (4, 0.1), fill: white)
  line((4, 0.9), (4, 0.15), stroke: 1.2pt, mark: (end: ">", fill: black))
  content((4, 0.9), $P$, anchor: "west", padding: 0.1)
  line((0, -0.9), (4, -0.9), mark: (start: ">", end: ">", fill: black))
  line((0, -0.8), (0, -1.0))
  line((4, -0.8), (4, -1.0))
  content((2, -0.9), $L$, anchor: "north", padding: 0.1)
  content((0, -0.1), [固定端], anchor: "north-west", padding: 0.08)
  content((4, -0.1), [自由端], anchor: "north-east", padding: 0.08)
})
