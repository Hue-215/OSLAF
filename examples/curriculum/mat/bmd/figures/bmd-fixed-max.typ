#import "@preview/lilaq:0.6.0" as lq
#let xs = lq.linspace(0, 1, num: 50)
#let m(x) = 1 - x
#lq.diagram(
  width: 6cm,
  height: 3.5cm,
  xaxis: (ticks: ((0, [固定端]), (1, [自由端]))),
  yaxis: (ticks: none),
  ylim: (0, 1.1),
  lq.fill-between(xs, m, fill: black.transparentize(85%)),
  lq.plot(xs, m, mark: none, color: black),
)
