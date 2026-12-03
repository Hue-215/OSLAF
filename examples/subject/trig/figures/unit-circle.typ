#import "@preview/cetz:0.5.3"
#cetz.canvas(length: 1.6cm, {
  import cetz.draw: *
  let p = (calc.cos(40deg), calc.sin(40deg))
  line((-1.3, 0), (1.4, 0), mark: (end: ">", fill: black))
  content((1.4, 0), $x$, anchor: "west", padding: 0.08)
  line((0, -1.3), (0, 1.4), mark: (end: ">", fill: black))
  content((0, 1.4), $y$, anchor: "south", padding: 0.08)
  circle((0, 0), radius: 1)
  line((0, 0), p)
  circle(p, radius: 0.03, fill: black)
  content(p, [点P], anchor: "south-west", padding: 0.08)
  arc((0.3, 0), start: 0deg, stop: 40deg, radius: 0.3)
  content((calc.cos(20deg) * 0.45, calc.sin(20deg) * 0.45), $theta$)
  line(p, (p.at(0), 0), stroke: (dash: "dashed"))
  content((0, 0), [原点], anchor: "north-east", padding: 0.08)
})
